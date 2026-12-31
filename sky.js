/* 天空穹頂：Rayleigh + Mie 近似漸層、太陽／月亮圓盤、地平線輝光、程序雲層與星空。
   同一份材質也用來產生 PMREM 環境貼圖，天空和車身反射永遠一致。 */
import * as THREE from 'three';

const VERT = /* glsl */`
varying vec3 vDir;
void main(){
  vDir = position;
  // 只取相機旋轉，天空永遠以相機為中心；z = w 讓深度固定在最遠處
  vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0);
  gl_Position = p.xyww;
}`;

const FRAG = /* glsl */`
precision highp float;
varying vec3 vDir;
uniform vec3 uSunDir, uZenith, uHorizon, uGround, uGlowColor, uDiskColor, uCloudLit, uCloudDark;
uniform float uRayleigh, uMie, uMieG, uGlow, uGlowFalloff, uDiskSize, uDiskIntensity,
  uMoon, uStars, uCloudCover, uCloudScale, uMaxRadiance, uTime, uBake;
uniform vec2 uCloudWind;

float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float hash3(vec3 p){ p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1,0)), f.x), mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), f.x), f.y);
}
float fbm(vec2 p){
  float a = 0.5, s = 0.0;
  for(int i = 0; i < 5; i++){ s += a * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= 0.5; }
  return s;
}

void main(){
  vec3 d = normalize(vDir);
  float h = d.y, up = max(h, 0.0), mu = dot(d, uSunDir);

  // Rayleigh：光程越長（越靠地平線）越接近地平線色
  vec3 col = mix(uHorizon, uZenith, 1.0 - exp(-up * uRayleigh));
  col *= mix(1.0, 0.75 * (1.0 + mu * mu), 0.22);

  // 地平線輝光，靠近太陽的那一側更亮
  float side = pow(clamp(mu * 0.5 + 0.5, 0.0, 1.0), 3.0);
  col += uGlowColor * uGlow * exp(-abs(h) * uGlowFalloff) * (0.25 + 0.75 * side);

  // Mie：Henyey-Greenstein 前向散射，形成太陽周圍的光暈
  float g2 = uMieG * uMieG;
  col += uDiskColor * uMie * (1.0 - g2) / pow(max(1.0 + g2 - 2.0 * uMieG * mu, 1e-3), 1.5);

  // 星空：方向量化成格子，一格最多一顆
  if(uStars > 0.01 && h > 0.0 && uBake < 0.5){
    vec3 q = d * 190.0, c = floor(q); float r = hash3(c);
    float s = smoothstep(0.985, 1.0, r) * smoothstep(0.55, 0.05, length(fract(q) - 0.5));
    col += vec3(0.85, 0.9, 1.0) * s * uStars * smoothstep(0.02, 0.3, h) * (0.75 + 0.25 * sin(uTime * 2.0 + r * 900.0));
  }

  // 太陽／月亮圓盤；烘焙環境貼圖時關閉，避免和主平行光重複計算
  float ang = acos(clamp(mu, -1.0, 1.0)), R = radians(uDiskSize) * 1.6;
  float disk = (uDiskSize > 0.01 ? smoothstep(R, R * 0.86, ang) : 0.0) * (1.0 - uBake);
  float crater = mix(1.0, 0.72 + 0.28 * noise(d.xz * 70.0 + d.y * 40.0), uMoon);
  col = mix(col, max(uDiskColor * uDiskIntensity * crater, col * uDiskIntensity * (1.0 - uMoon)), disk);

  // 雲層：投影到高空平面，往太陽方向多取一次樣當作受光
  if(h > 0.0 && uCloudCover > 0.01){
    vec2 p = d.xz / (h + 0.16) * uCloudScale + uCloudWind * uTime;
    float n = fbm(p), lo = mix(0.74, 0.22, uCloudCover), a = smoothstep(lo, lo + 0.24, n);
    float lit = clamp(0.62 + (n - fbm(p + uSunDir.xz * 0.22)) * 2.6, 0.0, 1.0);
    vec3 cc = mix(uCloudDark, uCloudLit, lit) + uDiskColor * uMie * 1.6 * pow(max(mu, 0.0), 10.0);
    col = mix(col, cc, a * smoothstep(0.02, 0.22, h) * 0.94);
  }

  col = mix(col, uGround, smoothstep(0.0, -0.10, h));
  // 等比例壓到上限以下：保留色相，也保證天空不會觸發 Bloom
  // diskIntensity 超過 2 的時段例外：太陽圓盤可以更亮，看起來才會是一顆發光的圓
  col *= min(1.0, uMaxRadiance / max(max(col.r, max(col.g, col.b)), 1e-4));
  if(uDiskIntensity > 2.0) col = mix(col, uDiskColor * uDiskIntensity, disk * smoothstep(-0.01, 0.0, h));
  col += (hash(gl_FragCoord.xy) - 0.5) / 255.0; // 抖色，消除漸層色帶
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}`;

const COLORS = [['uZenith','zenith'],['uHorizon','horizon'],['uGround','ground'],['uGlowColor','glowColor'],['uDiskColor','diskColor'],['uCloudLit','cloudLit'],['uCloudDark','cloudDark']];
const FLOATS = [['uRayleigh','rayleigh'],['uMie','mie'],['uMieG','mieG'],['uGlow','glow'],['uGlowFalloff','glowFalloff'],['uDiskSize','diskSize'],['uDiskIntensity','diskIntensity'],['uMoon','moon'],['uStars','stars'],['uCloudCover','cloudCover']];

export class SkyDome {
  constructor(cfg){
    const u = this.uniforms = { uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uTime: { value: 0 }, uBake: { value: 0 },
      uMaxRadiance: { value: cfg.sky.maxRadiance }, uCloudScale: { value: cfg.sky.cloudScale }, uCloudWind: { value: new THREE.Vector2(...cfg.sky.cloudWind) } };
    for(const [k] of COLORS) u[k] = { value: new THREE.Color() };
    for(const [k] of FLOATS) u[k] = { value: 0 };
    const geo = new THREE.SphereGeometry(1, 48, 24);
    this.material = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: u, side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = -1000;
    this.bakeScene = new THREE.Scene();
    const b = new THREE.Mesh(geo, this.material); b.frustumCulled = false; this.bakeScene.add(b);
  }
  /* state 的顏色可以是字串或 THREE.Color（Atmosphere 插值時傳 Color，不會配置新物件） */
  apply(state, sunDir){
    const u = this.uniforms;
    for(let i = 0; i < COLORS.length; i++) u[COLORS[i][0]].value.set(state[COLORS[i][1]]);
    for(let i = 0; i < FLOATS.length; i++) u[FLOATS[i][0]].value = state[FLOATS[i][1]];
    u.uSunDir.value.copy(sunDir);
  }
  update(dt){ this.uniforms.uTime.value += dt; }
}

/* PMREM 環境貼圖：只有天空參數累計變化超過門檻才重建 */
const SIG = 3 + COLORS.length * 3 + 4;
export class EnvironmentBaker {
  constructor(renderer, sky, cfg){
    this.sky = sky; this.cfg = cfg.environment; this.pmrem = new THREE.PMREMGenerator(renderer);
    this.target = null; this.last = new Float32Array(SIG).fill(1e3); this.now = new Float32Array(SIG); this.wait = 0; this.count = 0;
  }
  get texture(){ return this.target ? this.target.texture : null; }
  signature(){
    const u = this.sky.uniforms, a = this.now; let i = 0;
    const s = u.uSunDir.value; a[i++] = s.x; a[i++] = s.y; a[i++] = s.z;
    for(let j = 0; j < COLORS.length; j++){ const c = u[COLORS[j][0]].value; a[i++] = c.r; a[i++] = c.g; a[i++] = c.b; }
    a[i++] = u.uCloudCover.value; a[i++] = u.uGlow.value; a[i++] = u.uMie.value * 4; a[i++] = u.uRayleigh.value * 0.1;
    let d = 0; for(let j = 0; j < i; j++) d += Math.abs(a[j] - this.last[j]); return d;
  }
  /* 回傳 true 代表環境貼圖換新了 */
  update(dt, force = false){
    this.wait -= dt;
    if(!force && (this.wait > 0 || this.signature() < this.cfg.updateThreshold)) return false;
    if(force) this.signature();
    this.last.set(this.now); this.wait = this.cfg.minInterval;
    const u = this.sky.uniforms, old = this.target;
    u.uBake.value = 1; this.target = this.pmrem.fromScene(this.sky.bakeScene, this.cfg.blur); u.uBake.value = 0;
    if(old) old.dispose(); this.count++;
    return true;
  }
}
