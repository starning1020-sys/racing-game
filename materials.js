/* PBR 材質庫。所有材質共用同一組 uniform，濕度只要改一個數字，全場同步。 */
import * as THREE from 'three';
import { createTextures } from './textures.js';

const v2 = a => new THREE.Vector2(a[0], a[1]);

export function createMaterials(renderer, cfg){
  const M = cfg.material, T = createTextures(renderer, cfg), A = M.asphalt;
  const U = { uWet: { value: 0 }, uTime: { value: 0 }, uMaxHi: { value: cfg.post.maxHighlight.day },
    uFlip: { value: 0 }, uGndP: { value: new THREE.Vector4() }, uGndC: { value: new THREE.Vector3() }, uRefl: { value: null }, uReflOn: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) } };
  /* 倒影：uFlip = 1 時把頂點對路面上下翻轉。路面高度用車前後的二次曲線近似，上下坡也貼得住。
     畫面同時左右相反，三角形正反面才不會顛倒；取樣時再翻回來 */
  const FLIP_HEAD = 'uniform float uFlip; uniform vec4 uGndP; uniform vec3 uGndC;\n', FLIP = `#include <project_vertex>
      if(uFlip > 0.5){ vec4 fw = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          fw = instanceMatrix * fw;
        #endif
        fw = modelMatrix * fw; float fd = clamp(dot(fw.xz - uGndP.xz, uGndC.xy), -45.0, 110.0);
        fw.y = 2.0 * (uGndP.y + fd * (uGndP.w + fd * uGndC.z)) - fw.y; gl_Position = projectionMatrix * viewMatrix * fw; gl_Position.x = -gl_Position.x; }`;
  const RF = cfg.reflection, REFL_HEAD = 'uniform sampler2D uRefl; uniform float uReflOn; uniform vec2 uRes;\n';
  /* pud：積水 0..1；gain：這種表面的反射比例 */
  const reflect = (pud, gain, wave = 'vec2(0.0)') => `if(uReflOn > 0.5){
        float rp = ${pud}, rv = clamp(dot(normalize(vViewPosition), nonPerturbedNormal), 0.0, 1.0), up = smoothstep(0.75, 0.95, abs(dot(nonPerturbedNormal, (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz)));
        vec2 rn = ${wave}, ruv = gl_FragCoord.xy / uRes; ruv = vec2(1.0 - ruv.x - rn.x * ${RF.distort[0].toFixed(2)}, ruv.y + rn.y * ${RF.distort[1].toFixed(2)});
        vec4 rc = textureLod(uRefl, ruv, mix(${RF.blur[1].toFixed(2)}, ${RF.blur[0].toFixed(2)}, rp));
        float rk = ${gain} * ${RF.strength.toFixed(2)} * up * smoothstep(0.0, 0.55, uWet) * mix(0.55, 1.0, rp) * (0.68 + 0.32 * pow(1.0 - rv, 1.5));
        outgoingLight = outgoingLight * (1.0 - rc.a * rk) + rc.rgb * rk; }
      #include <opaque_fragment>`;
  /* 不需要改外觀的材質，只加上倒影用的翻轉 */
  const flippable = (mat, key) => { mat.onBeforeCompile = sh => { Object.assign(sh.uniforms, U); sh.vertexShader = FLIP_HEAD + sh.vertexShader.replace('#include <project_vertex>', FLIP); }; mat.customProgramCacheKey = () => 'gale-flip-' + key; return mat; };
  /* 改寫內建 shader：保留 three 的光照、陰影、霧與環境反射，只插入需要的部分 */
  const patch = (mat, key, uniforms, vert, frag) => {
    mat.onBeforeCompile = sh => { Object.assign(sh.uniforms, U, uniforms);
      sh.vertexShader = FLIP_HEAD + vert.head + sh.vertexShader.replace('#include <project_vertex>', FLIP).replace('#include <begin_vertex>', '#include <begin_vertex>\n' + vert.body);
      let f = sh.fragmentShader; for(const [k, v] of Object.entries(frag)) if(k !== 'head'){ if(!f.includes(k)) throw new Error('shader 片段不存在：' + k); f = f.replace(k, v); }
      /* 反光亮度封頂：平面車殼正對太陽時會算出上百倍的亮度，不封頂就會整片泛光 */
      f = f.replace('#include <opaque_fragment>', 'outgoingLight *= min(1.0, uMaxHi / max(dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722)), 1e-4));\n#include <opaque_fragment>');
      sh.fragmentShader = 'uniform float uWet, uTime, uMaxHi;\n' + REFL_HEAD + (frag.head || '') + f; };
    mat.customProgramCacheKey = () => 'gale-' + key; return mat; };
  const plain = { head: '', body: '' };

  /* ── 柏油 ── */
  const asphalt = patch(new THREE.MeshStandardMaterial({ map: T.asphaltMap, normalMap: T.asphaltNormal, roughnessMap: T.asphaltRough, roughness: 1, metalness: 0, side: THREE.DoubleSide, normalScale: new THREE.Vector2(A.normalScale, A.normalScale) }), 'asphalt', {
    uPuddle: { value: T.puddle }, uRipple: { value: T.ripple }, uRubber: { value: new THREE.Vector4(A.rubberRoughness[0], A.rubberRoughness[1], A.rubberDarken, A.rubberWidth) }, uWetRough: { value: v2(A.wetRoughness) }, uWetDarken: { value: A.wetDarken },
    uRip: { value: new THREE.Vector3(A.ripple.scaleA, A.ripple.scaleB, A.ripple.strength) }, uSpdA: { value: v2(A.ripple.speedA) }, uSpdB: { value: v2(A.ripple.speedB) } },
  { head: 'attribute vec2 aLane;\nvarying vec2 vLane, vWorldXZ;\n', body: 'vLane = aLane; vWorldXZ = (modelMatrix * vec4(position, 1.0)).xz;' }, {
    head: `uniform sampler2D uPuddle, uRipple; uniform vec4 uRubber; uniform vec2 uWetRough, uSpdA, uSpdB; uniform vec3 uRip; uniform float uWetDarken; varying vec2 vLane, vWorldXZ;\n`,
    '#include <map_fragment>': `#include <map_fragment>
      vec2 lowUv = vWorldXZ * 0.017; float lowN = texture2D(uPuddle, lowUv).r, midN = texture2D(uPuddle, vWorldXZ * 0.071).r;
      // vLane.x 為橫向位置、vLane.y 為該處最佳路線；左右輪各壓出一道較深的膠痕
      float off = vLane.x - vLane.y, w2 = uRubber.w;
      float rubber = 0.62 * exp(-off * off / (w2 * w2)) + 0.38 * (exp(-pow((abs(off) - 0.78) / 0.32, 2.0)));
      rubber = clamp(rubber * (0.72 + 0.56 * midN), 0.0, 1.0);
      float puddle = smoothstep(0.60 - 0.19 * uWet, 0.72 - 0.13 * uWet, lowN * 0.75 + midN * 0.25) * smoothstep(0.15, 0.75, uWet);
      diffuseColor.rgb *= mix(1.0, uRubber.z, rubber) * mix(1.0, uWetDarken, uWet) * mix(1.0, 0.72, puddle);`,
    '#include <roughnessmap_fragment>': `#include <roughnessmap_fragment>
      roughnessFactor = mix(roughnessFactor, mix(uRubber.x, uRubber.y, midN), rubber);
      roughnessFactor = mix(roughnessFactor, mix(uWetRough.y, uWetRough.x, puddle), smoothstep(0.0, 0.6, uWet));`,
    '#include <normal_fragment_maps>': `
      vec3 mapN = texture2D(normalMap, vNormalMapUv).xyz * 2.0 - 1.0;
      mapN.xy *= normalScale * (1.0 - 0.45 * rubber) * mix(1.0, 0.30, uWet) * (1.0 - 0.92 * puddle); // 水膜填平骨料
      vec2 rip = texture2D(uRipple, vWorldXZ * uRip.x + uTime * uSpdA).xy + texture2D(uRipple, vWorldXZ * uRip.y + uTime * uSpdB).xy - 1.0;
      mapN.xy += rip * uRip.z * (0.25 + 0.75 * puddle) * uWet;
      normal = normalize(tbn * mapN);`,
    '#include <opaque_fragment>': reflect('puddle', '1.0', 'rip * uRip.z * (0.4 + 0.6 * puddle)') });

  /* ── 路肩與護欄 ── */
  const wetRough = (dry, wet) => `#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, ${wet.toFixed(3)}, uWet);`;
  const kerb = patch(new THREE.MeshStandardMaterial({ vertexColors: true, map: T.kerbMap, normalMap: T.kerbNormal, normalScale: new THREE.Vector2(M.kerb.normalScale, M.kerb.normalScale), roughness: M.kerb.roughness, side: THREE.DoubleSide }), 'kerb', {}, plain, { '#include <map_fragment>': '#include <map_fragment>\ndiffuseColor.rgb *= mix(1.0, 0.66, uWet);', '#include <roughnessmap_fragment>': wetRough(0, M.kerb.wetRoughness), '#include <opaque_fragment>': reflect('0.35', '0.55') });
  const barrier = patch(new THREE.MeshStandardMaterial({ vertexColors: true, map: T.barrierMap, normalMap: T.barrierNormal, normalScale: new THREE.Vector2(M.barrier.normalScale, M.barrier.normalScale), metalness: M.barrier.metalness, roughness: M.barrier.roughness, side: THREE.DoubleSide }), 'barrier', {}, plain, { '#include <roughnessmap_fragment>': wetRough(0, M.barrier.roughness * 0.95) });
  /* 線漆、維修道等一般濕表面 */
  const ground = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, side: THREE.DoubleSide }), 'ground', {}, plain, { '#include <map_fragment>': '#include <map_fragment>\ndiffuseColor.rgb *= mix(1.0, 0.62, uWet);', '#include <roughnessmap_fragment>': wetRough(0, 0.42), '#include <opaque_fragment>': reflect('0.0', '0.2') });

  /* ── 車殼：aTag.x = 0 烤漆、1 碳纖維，同一個材質一次畫完 ── */
  const tagVert = { head: 'attribute vec2 aTag;\nvarying vec2 vTag; varying vec3 vOP, vON;\n', body: 'vTag = aTag; vOP = position; vON = normal;' };
  const P = M.paint, K = M.carbon;
  const paintDef = { vertexColors: true, metalness: P.metalness, roughness: P.roughness, clearcoat: P.clearcoat, clearcoatRoughness: P.clearcoatRoughness };
  const paint = (key, detail) => patch(new THREE.MeshPhysicalMaterial(paintDef), key, { uCarbon: { value: T.carbon }, uPanel: { value: T.panel } }, tagVert, {
    head: 'uniform sampler2D uCarbon, uPanel; varying vec2 vTag; varying vec3 vOP, vON;\n',
    '#include <color_fragment>': `#include <color_fragment>
      vec3 aN = abs(normalize(vON)); float carbon = step(0.5, vTag.x), seam = 1.0;
      vec2 cuv = (aN.x > aN.y && aN.x > aN.z ? vOP.zy : aN.y > aN.z ? vOP.zx : vOP.xy) / ${K.tile.toFixed(3)};
      ${detail ? `vec2 puv = aN.y > 0.72 ? vec2((vOP.z + 3.0) / 6.0, 0.5 - clamp(abs(vOP.x) / 1.1, 0.0, 1.0) * 0.5) : vec2((vOP.z + 3.0) / 6.0, 0.5 + clamp(vOP.y / 1.4, 0.0, 1.0) * 0.5);
      seam = aN.z > 0.8 ? 1.0 : mix(${(1 - P.seamDarken).toFixed(2)}, 1.0, texture2D(uPanel, puv).r);` : ''}
      diffuseColor.rgb = mix(diffuseColor.rgb * seam, texture2D(uCarbon, cuv).rgb * 1.6, carbon);`,
    '#include <roughnessmap_fragment>': `#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor + (1.0 - seam) * 0.5, ${K.roughness.toFixed(2)}, carbon);`,
    '#include <metalnessmap_fragment>': `#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor * seam, ${K.metalness.toFixed(2)}, carbon);`,
    '#include <lights_physical_fragment>': `#include <lights_physical_fragment>\nmaterial.clearcoat = mix(material.clearcoat * seam, ${K.clearcoat.toFixed(2)}, carbon);` });
  const body = paint('body', true), panelPaint = paint('plainpaint', false);

  /* ── 輪胎與輪框：aTag = (種類, 半徑)；0 橡膠、1 金屬、2 胎壁色環、3 雨胎胎面 ── */
  const Y = M.tyre, wheel = patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: Y.roughness, metalness: 0 }), 'wheel', { uText: { value: T.tyreText } }, tagVert, {
    head: 'uniform sampler2D uText; varying vec2 vTag; varying vec3 vOP, vON;\n',
    '#include <color_fragment>': `#include <color_fragment>
      float kind = floor(vTag.x + 0.5), isRim = step(0.5, kind) * step(kind, 1.5), isRain = step(2.5, kind), rr = length(vOP.yz) / max(vTag.y, 0.01), side = step(0.8, abs(normalize(vON).x));
      float ang = atan(vOP.z * sign(vOP.x), vOP.y) / 6.2831853, groove = 0.0;
      if(kind < 0.5 && side > 0.5){ // 接縫處角度跳號，用較平滑的一組導數取樣
        float a2 = fract(ang + 0.5) - 0.5; vec2 g1 = vec2(fwidth(ang), fwidth(a2)); float dx = g1.x < g1.y ? 1.0 : 0.0; vec2 tuv = vec2((dx > 0.5 ? ang : a2) * 2.0, (rr - 0.645) / 0.105);
        float ink = textureGrad(uText, tuv, vec2(min(g1.x, g1.y) * 2.0, 0.0), vec2(0.0, fwidth(rr) / 0.105)).a * step(0.0, tuv.y) * step(tuv.y, 1.0);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62), ink * ${Y.lettering.toFixed(2)}); }
      if(isRain > 0.5){ float q = abs(fract(ang * 26.0 + abs(vOP.x) * 3.2) - 0.5), c = abs(fract(abs(vOP.x) * 9.0) - 0.5); groove = max(smoothstep(0.17, 0.10, q), smoothstep(0.12, 0.06, c)); diffuseColor.rgb *= 1.0 - 0.75 * groove; }
      diffuseColor.rgb *= mix(1.0, 0.7, uWet * (1.0 - isRim));`,
    '#include <roughnessmap_fragment>': `#include <roughnessmap_fragment>\nroughnessFactor = mix(mix(${Y.roughness.toFixed(2)}, ${Y.wetRoughness.toFixed(2)}, uWet), ${M.rim.roughness.toFixed(2)}, isRim);`,
    '#include <metalnessmap_fragment>': `#include <metalnessmap_fragment>\nmetalnessFactor = isRim * ${M.rim.metalness.toFixed(2)};` });

  const cloth = flippable(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78 }), 'std');
  const matte = flippable(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), 'std');
  const sticker = map => patch(new THREE.MeshPhysicalMaterial({ map, roughness: 0.3, clearcoat: 1, clearcoatRoughness: P.clearcoatRoughness, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }), 'sticker', {}, plain, {});

  /* 換賽道時設定柏油底色 */
  const hsl = {};
  function setRoadColor(hex){ const c = asphalt.color.set(hex); c.getHSL(hsl); c.setHSL(hsl.h, hsl.s * A.tint, hsl.l * A.brightness); }

  /* 賽道專用幾何：公尺制 uv（無縫）＋每個頂點的橫向位置與最佳路線 */
  function tagRoad(geo, track, lateral){
    const p = geo.attributes.position, m = lateral.length, uv = new Float32Array(p.count * 2), lane = new Float32Array(p.count * 2);
    for(let i = 0; i < p.count; i++){ const q = (i / m | 0) % track.n; uv[i * 2] = p.getX(i) / A.tile; uv[i * 2 + 1] = p.getZ(i) / A.tile; lane[i * 2] = lateral[i % m]; lane[i * 2 + 1] = track.o[q]; }
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); geo.setAttribute('aLane', new THREE.BufferAttribute(lane, 2)); return geo;
  }

  /* 每台車附加：煞車碟盤（隨煞車發紅）與接地陰影 */
  const contactGeo = new THREE.PlaneGeometry(M.contact.width, M.contact.length); contactGeo.rotateX(-Math.PI / 2);
  const lampGeo = new THREE.BoxGeometry(0.13, 0.24, 0.05);
  const hot = new THREE.Color(M.disc.hot);
  function dressCar(G){
    const pos = [], nor = [], tmp = new THREE.Matrix4();
    for(const w of G.wheels){ const g = new THREE.CylinderGeometry(w.r * 0.5, w.r * 0.5, 0.07, 24).toNonIndexed(); g.applyMatrix4(tmp.makeRotationZ(Math.PI / 2).setPosition(w.position.x + Math.sign(w.position.x) * 0.02, w.position.y, w.position.z)); pos.push(...g.attributes.position.array); nor.push(...g.attributes.normal.array); }
    const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); dg.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    const dm = flippable(new THREE.MeshStandardMaterial({ color: M.disc.color, metalness: 0.85, roughness: 0.4, emissive: hot, emissiveIntensity: 0 }), 'std'), disc = new THREE.Mesh(dg, dm);
    const cm = new THREE.MeshBasicMaterial({ map: T.contact, transparent: true, depthWrite: false, opacity: M.contact.opacity, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), contact = new THREE.Mesh(contactGeo, cm);
    contact.position.y = 0.012; contact.renderOrder = 1;     /* 車尾中央紅燈：煞車時亮、暴雨時 4 Hz 閃爍。亮度超過泛光門檻才會發光 */
    const lm = flippable(new THREE.MeshBasicMaterial({ color: '#400' }), 'basic'), lamp = new THREE.Mesh(lampGeo, lm); let zr = 0; for(const w of G.wheels) zr = Math.min(zr, w.position.z);
    lamp.position.set(0, 0.56, zr - 1.02);
    G.add(disc, contact, lamp); mirror(G); G.visual = { heat: 0, disc: dm, contact, lamp: lm }; return G;
  }
  /* 標記要出現在倒影裡的物件（圖層 1）；只有加了翻轉的材質才算數 */
  function mirror(root){ root.traverse(o => { if(o.isMesh && !o.isInstancedMesh && !Array.isArray(o.material) && /^gale-(?!asphalt|kerb|ground)/.test(o.material.customProgramCacheKey?.() || '')) o.layers.enable(1); }); return root; }
  /* 和柏油 shader 同一個算式，讓水花炸開的位置就是看得到的水窪 */
  const pd = T.puddle.image, wrapI = (v, n) => { v = Math.floor((v - Math.floor(v)) * n); return v >= n ? n - 1 : v; }, tex = (u, v) => pd.data[(wrapI(v, pd.height) * pd.width + wrapI(u, pd.width)) * 4] / 255, ss = (a, b, v) => { v = Math.min(1, Math.max(0, (v - a) / (b - a))); return v * v * (3 - 2 * v); };
  function puddleAt(x, z){ const w = U.uWet.value; if(w < 0.15) return 0; return ss(0.60 - 0.19 * w, 0.72 - 0.13 * w, tex(x * 0.017, z * 0.017) * 0.75 + tex(x * 0.071, z * 0.071) * 0.25) * ss(0.15, 0.75, w); }
  /* brake 0..1、speed m/s、roll 弧度、lift 車身離地高度（公尺） */
  function updateCar(G, dt, brake, speed, roll, lift, rainLight = 0){
    const v = G.visual; if(!v) return; const D = M.disc, t = brake * Math.min(1, speed / 45);
    v.heat += (t > v.heat ? (t - v.heat) * Math.min(1, dt * D.heatUp) : -v.heat * Math.min(1, dt * D.coolDown));
    v.disc.emissiveIntensity = v.heat * v.heat * D.maxEmissive;
    const L = cfg.rainLight, on = (U.uTime.value * L.hz) % 1 < 0.5;
    const k = Math.max(L.idle, brake > 0.12 ? L.brakeRadiance * (0.85 + 0.15 * brake) : 0, rainLight > 0.5 ? (on ? L.radiance : 0.08) : 0); v.lamp.color.setRGB(k, k * 0.022, k * 0.012);
    const c = v.contact; c.material.opacity = M.contact.opacity * Math.max(0, 1 - Math.abs(roll) * 2.2) / (1 + Math.max(0, lift) * 6);
    c.rotation.z = -roll; c.position.x = -roll * 0.6; c.position.y = 0.012 - Math.max(0, lift); // 抵銷側傾與離地，陰影留在路面上
  }
  return { textures: T, uniforms: U, asphalt, kerb, barrier, ground, body, panelPaint, wheel, cloth, matte, sticker, tagRoad, setRoadColor, dressCar, updateCar, mirror, flippable, puddleAt,
    get wetness(){ return U.uWet.value; }, set wetness(v){ U.uWet.value = v; }, setNight(k){ const h = cfg.post.maxHighlight; U.uMaxHi.value = h.day + (h.night - h.day) * k; }, update(dt){ U.uTime.value += dt; } };
}
