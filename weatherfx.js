/* 雨絲與輪胎水霧。位置全在 GPU 上算，CPU 每幀只更新 uniform 與新生的水霧粒子。 */
import * as THREE from 'three';

const quad = () => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); return g; };

/* ── 雨絲：以攝影機為中心的盒子，落出去就從另一側循環回來 ── */
const RAIN_V = /* glsl */`
attribute vec3 aSeed; uniform vec3 uOffset, uCam, uDir; uniform float uBox, uLen, uWidth; varying float vA; varying vec2 vQ;
void main(){
  vec3 c = mod(aSeed * uBox + uOffset - uCam, uBox) - uBox * 0.5; // 相對攝影機
  vec3 side = normalize(cross(uDir, c + vec3(1e-3)));
  float d = length(c); vec3 p = c + uDir * (position.y - 0.5) * uLen * (0.7 + 0.6 * aSeed.x) + side * position.x * uWidth * (1.0 + d * 0.035);
  vQ = position.xy; vA = smoothstep(0.7, 2.6, d) * smoothstep(0.5, 0.36, d / uBox) * (0.55 + 0.45 * aSeed.z);
  gl_Position = projectionMatrix * viewMatrix * vec4(p + uCam, 1.0);
}`;
const RAIN_F = /* glsl */`
uniform vec3 uColor; uniform float uOpacity; varying float vA; varying vec2 vQ;
void main(){ gl_FragColor = vec4(uColor, uOpacity * vA * (1.0 - vQ.x * vQ.x) * smoothstep(0.0, 0.25, vQ.y) * smoothstep(1.0, 0.75, vQ.y)); }`;

export class RainField {
  constructor(cfg, touch){
    const c = this.cfg = cfg.rain; this.group = new THREE.Group(); this.vel = new THREE.Vector3(); this.last = new THREE.Vector3(); this.move = new THREE.Vector3(); this.dir = new THREE.Vector3(0, -1, 0); this.fresh = true;
    this.layers = [c.near, c.far].map(l => { const n = Math.round(l.count * (touch ? c.touchScale : 1)), s = new Float32Array(n * 3); for(let i = 0; i < s.length; i++) s[i] = Math.random();
      const g = quad(); g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(s, 3)); g.instanceCount = 0;
      const u = { uOffset: { value: new THREE.Vector3() }, uCam: { value: new THREE.Vector3() }, uDir: { value: this.dir }, uBox: { value: l.box }, uLen: { value: l.length }, uWidth: { value: l.width }, uColor: { value: new THREE.Color() }, uOpacity: { value: l.opacity } };
      const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: RAIN_V, fragmentShader: RAIN_F, uniforms: u, transparent: true, depthWrite: false, side: THREE.DoubleSide })); m.frustumCulled = false; m.renderOrder = 5; m.visible = false; this.group.add(m); return { m, g, u, n, box: l.box, speed: 1 }; });
    this.layers[1].speed = 1.15;
  }
  update(dt, camera, near, far, ambient){
    const c = this.cfg, C = camera.position;
    /* 攝影機速度決定雨絲往後傾斜多少；切換鏡頭造成的瞬移不算 */
    if(dt > 0){ this.move.subVectors(C, this.last).divideScalar(dt); if(this.fresh || this.move.lengthSq() > 22500) this.move.copy(this.vel); this.vel.lerp(this.move, Math.min(1, dt * 5)); this.fresh = false; } this.last.copy(C);
    this.dir.copy(this.vel).multiplyScalar(-c.carTilt); if(this.dir.length() > c.maxTilt) this.dir.setLength(c.maxTilt); this.dir.x += c.wind[0]; this.dir.z += c.wind[1]; this.dir.y -= c.fall; this.dir.normalize();
    for(let i = 0; i < 2; i++){ const l = this.layers[i], a = i ? far : near, u = l.u; l.g.instanceCount = Math.round(l.n * a); l.m.visible = a > 0.01; const o = u.uOffset.value, s = l.speed * dt;
      o.x = (o.x + c.wind[0] * s) % l.box; o.y = (o.y - c.fall * s) % l.box; o.z = (o.z + c.wind[1] * s) % l.box; u.uCam.value.copy(C); u.uColor.value.copy(ambient).multiplyScalar(1.7); }
  }
}

/* ── 輪胎水霧：固定大小的環狀粒子池，每顆只在出生時寫入一次 ── */
const SPRAY_V = /* glsl */`
attribute vec4 aPos, aVel; attribute vec2 aInfo; uniform float uTime, uLife; uniform vec2 uSize; varying float vA; varying vec2 vQ;
void main(){
  float t = (uTime - aPos.w) / (uLife * aInfo.x); if(t < 0.0 || t > 1.0){ gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
  float s = t * uLife * aInfo.x, drag = (1.0 - exp(-2.6 * s)) / 2.6;
  vec3 p = aPos.xyz + aVel.xyz * drag + vec3(0.0, -0.9 * s * s, 0.0);
  float r = mix(uSize.x, uSize.y, sqrt(t)) * (0.7 + 0.6 * fract(aInfo.x * 7.31)); p.y = max(p.y, aPos.y - 0.2 + r * 0.82); // 隨體積抬高，不會被路面切出硬邊
  vec4 v = viewMatrix * vec4(p, 1.0); float a = aInfo.x * 40.0;
  vec2 q = vec2(position.x, position.y * 2.0 - 1.0); vQ = mat2(cos(a), sin(a), -sin(a), cos(a)) * q; v.xy += q * r;
  vA = aInfo.y * smoothstep(0.0, 0.07, t) * (1.0 - t) * (1.0 - t * 0.4) * smoothstep(1.2, 6.5, -v.z);
  gl_Position = projectionMatrix * v;
}`;
const SPRAY_F = /* glsl */`
uniform vec3 uColor; uniform float uOpacity; varying float vA; varying vec2 vQ;
void main(){ float d = dot(vQ, vQ); if(d > 1.0 || vA < 0.004) discard; float n = 0.8 + 0.2 * sin(vQ.x * 5.0 + 1.3) * sin(vQ.y * 4.0 + 0.4); gl_FragColor = vec4(uColor, uOpacity * vA * (1.0 - d) * (1.0 - d) * n); }`;

export class WheelSpray {
  constructor(cfg, touch){
    const c = this.cfg = cfg.spray, n = this.n = touch ? c.pool.touch : c.pool.desktop, g = quad(); this.k = 0; this.time = 0; this.dt = 0; this.spawned = 0;
    const attr = (name, s) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(n * s).fill(-1e3), s); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(name, a); return a; };
    this.pos = attr('aPos', 4); this.vel = attr('aVel', 4); this.info = attr('aInfo', 2); g.instanceCount = n;
    this.u = { uTime: { value: 0 }, uLife: { value: c.life }, uSize: { value: new THREE.Vector2(c.size[0], c.size[1]) }, uColor: { value: new THREE.Color() }, uOpacity: { value: c.opacity } };
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: SPRAY_V, fragmentShader: SPRAY_F, uniforms: this.u, transparent: true, depthWrite: false })); this.mesh.frustumCulled = false; this.mesh.renderOrder = 4;
  }
  clear(){ this.pos.array.fill(-1e3); this.pos.needsUpdate = true; this.time = 0; }
  /* 每台車每幀呼叫一次。G 為車輛群組，vx/vz 為世界速度，amount 為天氣水霧量，own 為玩家自己的車 */
  emit(G, dt, vx, vz, speed, heading, amount, own, distance, pud = 0){
    const c = this.cfg; if(amount < 0.02 || speed < c.minSpeed || distance > c.range || !G.visual) return;
    const v = Math.min(1, (speed - c.minSpeed) / (c.fullSpeed - c.minSpeed)), S = G.visual, W = G.wheels, s = Math.sin(heading), k = Math.cos(heading);
    S.sprayDebt = Math.min(6, (S.sprayDebt || 0) + dt * c.rate * amount * (1 + 1.3 * pud) * (0.2 + 0.8 * v) * (distance > 70 ? 0.5 : 1)); let hit = false;
    while(S.sprayDebt >= 1){ S.sprayDebt--; S.sprayWheel = ((S.sprayWheel || 0) + 1) % W.length; const w = W[S.sprayWheel]; if(!w.visible) continue; const i = this.k = (this.k + 1) % this.n, lx = w.position.x + (Math.random() - 0.5) * 0.3, lz = w.position.z - w.r * 0.9, rear = w.position.z < 0 ? 1 : 0.55, side = Math.sign(w.position.x);
      const out = side * (0.6 + Math.random() * 1.4), carry = 0.42 + Math.random() * 0.2;
      this.pos.setXYZW(i, G.position.x + k * lx + s * lz, G.position.y + 0.22, G.position.z - s * lx + k * lz, this.time - Math.random() * dt);
      this.vel.setXYZW(i, vx * carry + k * out, (1.6 + Math.random() * 2.6) * (0.5 + 0.8 * v), vz * carry - s * out, 0); this.info.setXY(i, 0.7 + Math.random() * 0.6, (0.35 + 0.65 * v) * rear * (own ? c.ownOpacity : 1) * (0.5 + 0.5 * amount)); hit = true; this.spawned++; }
    if(hit) this.touched = true;
  }
  update(dt, ambient){
    this.time += dt; this.u.uTime.value = this.time; this.u.uColor.value.copy(ambient).multiplyScalar(1.45);
    if(this.touched){ this.touched = false; this.pos.needsUpdate = this.vel.needsUpdate = this.info.needsUpdate = true; }
  }
}

/* ── 水花：從輪胎接地處往外、往後甩出的水珠，沿拋物線落回路面。軌跡全在 GPU 上算 ── */
const SPL_V = /* glsl */`
attribute vec4 aPos, aVel; uniform float uTime, uWidth, uStretch; varying float vA, vS; varying vec2 vQ;
void main(){
  float t = uTime - aPos.w, L = abs(aVel.w); if(t < 0.0 || t > L){ gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
  float drag = (1.0 - exp(-1.1 * t)) / 1.1; vec3 v = vec3(aVel.x * exp(-1.1 * t), aVel.y - 9.8 * t, aVel.z * exp(-1.1 * t));
  vec3 p = aPos.xyz + vec3(aVel.x * drag, aVel.y * t - 4.9 * t * t, aVel.z * drag);
  vec3 toCam = normalize(cameraPosition - p), rel = v * uStretch; float len = length(rel), big = 0.55 + 1.5 * fract(L * 91.7) * fract(L * 91.7);
  vec3 dir = len > 1e-4 ? rel / len : vec3(0.0, 1.0, 0.0), side = normalize(cross(dir, toCam)); vS = step(0.66, fract(L * 371.3)); // 三分之一是半透明的水幕，其餘是細水珠
  float w = mix(uWidth * big, 0.08 + 0.75 * t, vS);
  p += dir * (position.y - 0.5) * (min(len, 0.3) + w * 2.0) + side * position.x * w; vQ = vec2(position.x, position.y * 2.0 - 1.0);
  vec4 mv = viewMatrix * vec4(p, 1.0); vA = smoothstep(0.0, 0.03, t) * smoothstep(L, L * 0.7, t) * smoothstep(0.5, 1.6, -mv.z) * mix(0.45 + 0.55 * fract(L * 53.1), 0.075, vS) * smoothstep(-0.05, 0.02, p.y - aPos.y + 0.05); gl_Position = projectionMatrix * mv;
}`;
const SPL_F = /* glsl */`
uniform vec3 uColor; uniform float uOpacity; varying float vA, vS; varying vec2 vQ;
void main(){ float e = max(0.0, 1.0 - dot(vQ, vQ)); if(vS < 0.5) e = (1.0 - vQ.x * vQ.x) * (1.0 - vQ.y * vQ.y); if(e * vA < 0.004) discard; gl_FragColor = vec4(uColor * (0.8 + 0.35 * smoothstep(0.55, 1.0, e)), uOpacity * vA * mix(smoothstep(0.0, 0.5, e), e * e, vS)); }`;

/* 底板刮地火花：貼著地面往後噴、會彈一次，由白黃轉橘紅熄滅 */
const FSP_V = /* glsl */`
attribute vec4 aPos, aVel; uniform float uTime, uWidth, uStretch; varying float vA, vT; varying vec2 vQ;
void main(){
  float t = uTime - aPos.w, L = aVel.w; if(t < 0.0 || t > L){ gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
  float e = exp(-1.6 * t), drag = (1.0 - e) / 1.6, t1 = aVel.y / 4.9, b = step(t1, t), tb = t - t1 * b, vy = aVel.y * mix(1.0, 0.45, b);
  vec3 v = vec3(aVel.x * e, vy - 9.8 * tb, aVel.z * e), p = aPos.xyz + vec3(aVel.x * drag, max(0.0, vy * tb - 4.9 * tb * tb), aVel.z * drag);
  vec3 toCam = normalize(cameraPosition - p), rel = v * uStretch; float len = length(rel); vec3 dir = len > 1e-4 ? rel / len : vec3(0.0, 1.0, 0.0), side = normalize(cross(dir, toCam));
  float w = max(uWidth * (0.6 + 0.9 * fract(L * 91.7)), 0.0011 * distance(cameraPosition, p));
  p += dir * (position.y - 0.5) * (min(len, 0.7) + w * 2.0) + side * position.x * w; vQ = vec2(position.x, position.y * 2.0 - 1.0); vT = t / L;
  vec4 mv = viewMatrix * vec4(p, 1.0); vA = smoothstep(1.0, 0.55, vT) * smoothstep(0.5, 1.6, -mv.z); gl_Position = projectionMatrix * mv;
}`;
const FSP_F = /* glsl */`
uniform float uGain; varying float vA, vT; varying vec2 vQ;
void main(){ float e = (1.0 - vQ.x * vQ.x) * (1.0 - vQ.y * vQ.y); vec3 c = mix(mix(vec3(1.0, 0.80, 0.42), vec3(1.0, 0.42, 0.08), smoothstep(0.05, 0.45, vT)), vec3(0.85, 0.12, 0.02), smoothstep(0.45, 1.0, vT)); gl_FragColor = vec4(c * uGain * (1.0 - 0.7 * vT), e * vA); }`;
export class FloorSparks {
  constructor(cfg, touch){
    const c = this.cfg = cfg.floorSparks, n = this.n = touch ? c.pool.touch : c.pool.desktop, g = quad(); this.k = 0; this.time = 0; this.spawned = 0; this.last = -9; this.rate = c.rate * (touch ? c.touchRate : 1);
    const attr = name => { const a = new THREE.InstancedBufferAttribute(new Float32Array(n * 4).fill(-1e3), 4); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(name, a); return a; };
    this.pos = attr('aPos'); this.vel = attr('aVel'); g.instanceCount = n; this.u = { uTime: { value: 0 }, uWidth: { value: c.width }, uStretch: { value: c.stretch }, uGain: { value: c.intensity } };
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: FSP_V, fragmentShader: FSP_F, uniforms: this.u, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending })); this.mesh.frustumCulled = false; this.mesh.renderOrder = 5; this.mesh.visible = false;
  }
  clear(){ this.pos.array.fill(-1e3); this.pos.needsUpdate = true; this.time = 0; this.last = -9; }
  /* steer：-1..1，正值往左彎；重心壓向外側，所以從外側底板噴出 */
  emit(G, dt, vx, vz, speed, heading, steer, wet, distance, seed){
    const c = this.cfg, S = G.visual, load = (Math.abs(steer) - c.minLoad) / (1 - c.minLoad); if(load <= 0 || speed < c.minSpeed || distance > c.range || !S || dt <= 0) return;
    const T = this.time + seed * 7.3, bump = Math.max(0.12, 0.5 + 0.45 * Math.sin(T * 8.7) + 0.35 * Math.sin(T * 21.3)), v = Math.min(1, (speed - c.minSpeed) / (c.fullSpeed - c.minSpeed));
    S.sparkDebt = Math.min(40, (S.sparkDebt || 0) + dt * this.rate * Math.min(1, load * 1.6) * (0.35 + 0.65 * v) * bump * (1 - (1 - c.wetScale) * wet) * (distance > 40 ? 0.35 : 1));
    const s = Math.sin(heading), k = Math.cos(heading), out = -Math.sign(steer);
    while(S.sparkDebt >= 1){ S.sparkDebt--; const i = this.k = (this.k + 1) % this.n, lx = out * (0.62 - 0.55 * Math.random() ** 2), lz = -1.75 - Math.random() * 0.55, a = Math.random() * dt, carry = 0.3 + Math.random() * 0.5, sx = out * (Math.random() * 2.2 - 0.6), up = 0.3 + Math.random() ** 2 * 3.2;
      this.pos.setXYZW(i, G.position.x + k * lx + s * lz - vx * a, G.position.y + 0.04, G.position.z - s * lx + k * lz - vz * a, this.time - a);
      this.vel.setXYZW(i, vx * carry + k * sx, up, vz * carry - s * sx, c.life * (0.35 + 0.65 * Math.random())); this.spawned++; this.touched = true; }
  }
  update(dt){
    this.time += dt; this.u.uTime.value = this.time; if(this.touched){ this.touched = false; this.last = this.time; this.pos.needsUpdate = this.vel.needsUpdate = true; } this.mesh.visible = this.time - this.last < 1;
  }
}

export class WheelSplash {
  constructor(cfg, touch, puddleAt){
    const c = this.cfg = cfg.splash, n = this.n = touch ? c.pool.touch : c.pool.desktop, g = quad(); this.k = 0; this.time = 0; this.spawned = 0; this.rate = c.rate * (touch ? c.touchRate : 1); this.puddleAt = puddleAt;
    const attr = name => { const a = new THREE.InstancedBufferAttribute(new Float32Array(n * 4).fill(-1e3), 4); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(name, a); return a; };
    this.pos = attr('aPos'); this.vel = attr('aVel'); g.instanceCount = n;
    this.u = { uTime: { value: 0 }, uWidth: { value: c.width }, uStretch: { value: c.stretch }, uColor: { value: new THREE.Color() }, uOpacity: { value: c.opacity } };
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: SPL_V, fragmentShader: SPL_F, uniforms: this.u, transparent: true, depthWrite: false, side: THREE.DoubleSide })); this.mesh.frustumCulled = false; this.mesh.renderOrder = 4; this.mesh.visible = false;
  }
  clear(){ this.pos.array.fill(-1e3); this.pos.needsUpdate = true; this.time = 0; this.last = -9; }
  /* wet：路面濕度。每個輪子各自看壓到的地方有沒有積水。回傳玩家壓到水窪的程度 */
  emit(G, dt, vx, vz, speed, heading, wet, distance){
    const c = this.cfg, S = G.visual; if(wet < 0.12 || speed < c.minSpeed || distance > c.range || !S || dt <= 0) return 0;
    const v = Math.min(1, speed / c.fullSpeed), W = G.wheels, s = Math.sin(heading), k = Math.cos(heading), far = distance > 30 ? 0.22 : distance > 14 ? 0.5 : 1, D = S.splashDebt || (S.splashDebt = new Float32Array(W.length)); let top = 0;
    for(let j = 0; j < W.length; j++){ const w = W[j]; if(!w.visible) continue; const px = w.position.x, pz = w.position.z, x = G.position.x + k * px + s * pz, z = G.position.z - s * px + k * pz, pud = this.puddleAt(x, z); if(pud > top) top = pud;
      D[j] = Math.min(26, D[j] + dt * this.rate * wet * (0.15 + 0.85 * v) * (1 + c.puddleBoost * pud) * far); const side = Math.sign(px), hw = 0.17;
      while(D[j] >= 1){ D[j]--; const i = this.k = (this.k + 1) % this.n, r = Math.random(), sheet = r < 0.62, inner = r > 0.9;
        /* sheet：胎面兩側壓出的水片，低而寬；其餘是胎紋往後上方甩出的水珠 */
        const out = sheet ? side * (1.6 + Math.random() * 3.6) * (0.5 + 0.7 * v) * (1 + 0.55 * pud) : (Math.random() - 0.5) * 1.6, up = sheet ? (0.9 + Math.random() * 2.3) * (0.55 + 0.6 * v) * (1 + 0.45 * pud) : (2.0 + Math.random() * 3.4) * (0.35 + 0.75 * v), carry = sheet ? 0.72 + Math.random() * 0.24 : 0.5 + Math.random() * 0.3;
        const lx = px + (sheet ? side * hw : (Math.random() - 0.5) * 0.28), lz = pz + (sheet ? 0.12 - Math.random() * 0.3 : -w.r * 0.8), o = inner ? -out : out;
        this.pos.setXYZW(i, G.position.x + k * lx + s * lz, G.position.y + 0.03 + (sheet ? 0 : 0.14 * Math.random()), G.position.z - s * lx + k * lz, this.time - Math.random() * dt);
        this.vel.setXYZW(i, vx * carry + k * o, up, vz * carry - s * o, Math.min(c.life, 0.12 + up / 4.9 * (0.9 + Math.random() * 0.2))); this.spawned++; this.touched = true; } }
    return top;
  }
  update(dt, ambient){
    this.time += dt; this.u.uTime.value = this.time; this.u.uColor.value.copy(ambient).multiplyScalar(1.7);
    if(this.touched){ this.touched = false; this.last = this.time; this.pos.needsUpdate = this.vel.needsUpdate = true; } this.mesh.visible = this.time - (this.last ?? -9) < 1.2;
  }
}
