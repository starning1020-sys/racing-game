/* 渲染管線：WebGLRenderer、跟車陰影、EffectComposer 後製、天空與環境貼圖。 */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { SkyDome, EnvironmentBaker } from './sky.js';
import { createMaterials } from './materials.js';
import { Atmosphere } from './atmosphere.js';
import { LampSystem } from './lamps.js';
import { RainField, WheelSpray, WheelSplash, FloorSparks } from './weatherfx.js';
import { RoadReflection } from './reflection.js';

const RAD = Math.PI / 180;

/* 主平行光（太陽／月亮）。陰影相機跟著焦點走，並對齊陰影貼圖的像素格 */
export class SunRig {
  constructor(cfg){
    const s = this.cfg = cfg.shadow, l = this.light = new THREE.DirectionalLight('#fff', 1);
    l.castShadow = true; l.shadow.mapSize.set(s.mapSize, s.mapSize); l.shadow.bias = s.bias;
    this.dir = new THREE.Vector3(0, 1, 0); this.right = new THREE.Vector3(1, 0, 0); this.up = new THREE.Vector3(0, 0, 1);
    this.half = 0; this.setHalfSize(55);
  }
  setHalfSize(h){
    if(Math.abs(h - this.half) < 0.5) return; this.half = h;
    const s = this.cfg, c = this.light.shadow.camera;
    c.left = c.bottom = -h; c.right = c.top = h; c.near = s.near; c.far = s.far; c.updateProjectionMatrix();
    this.texel = 2 * h / s.mapSize;
    this.light.shadow.normalBias = s.normalBias * h / 55; // 單一像素涵蓋越大，偏移要跟著放大
  }
  setDirection(elevation, azimuth){
    const e = elevation * RAD, a = azimuth * RAD, k = Math.cos(e);
    this.dir.set(Math.sin(a) * k, Math.sin(e), Math.cos(a) * k);
    // 與 shadow.camera.lookAt 相同的座標軸
    this.right.set(0, 1, 0).cross(this.dir).normalize(); this.up.crossVectors(this.dir, this.right);
  }
  /* 只移動整數個陰影像素，車子前進時影子邊緣才不會閃爍 */
  follow(x, y, z){
    const { right: r, up: u, dir: d, texel: t } = this, l = this.light;
    const a = Math.round((x * r.x + y * r.y + z * r.z) / t) * t, b = Math.round((x * u.x + y * u.y + z * u.z) / t) * t, c = x * d.x + y * d.y + z * d.z;
    l.target.position.set(0, 0, 0).addScaledVector(r, a).addScaledVector(u, b).addScaledVector(d, c);
    l.position.copy(l.target.position).addScaledVector(d, this.cfg.distance);
    l.target.updateMatrixWorld();
  }
}

export class RenderPipeline {
  constructor(canvas, cfg, { touch = false } = {}){
    this.cfg = cfg; const r = cfg.renderer;
    const ren = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: r.antialias, powerPreference: r.powerPreference });
    ren.outputColorSpace = THREE.SRGBColorSpace;
    ren.toneMapping = THREE.ACESFilmicToneMapping;
    ren.shadowMap.enabled = true; ren.shadowMap.type = THREE.PCFSoftShadowMap;
    this.pixelRatio = this.maxRatio = Math.min(window.devicePixelRatio || 1, r.maxPixelRatio); this.minRatio = Math.min(this.maxRatio, touch ? r.minPixelRatio.touch : r.minPixelRatio.desktop); ren.setPixelRatio(this.pixelRatio);
    this.width = 1; this.height = 1;

    this.sun = new SunRig(cfg);
    this.hemi = new THREE.HemisphereLight('#fff', '#888', 1);
    this.fog = new THREE.FogExp2('#fff', 0.0004);
    this.sky = new SkyDome(cfg);
    this.env = new EnvironmentBaker(ren, this.sky, cfg);
    this.scene = null; this.linked = [];
    this.materials = createMaterials(ren, cfg);
    this.lamps = new LampSystem(cfg, touch); this.rain = new RainField(cfg, touch); this.spray = new WheelSpray(cfg, touch); this.splash = new WheelSplash(cfg, touch, this.materials.puddleAt); this.floorSparks = new FloorSparks(cfg, touch); this.reflection = new RoadReflection(ren, cfg, this.materials, touch);
    this.baseReflection = this.reflection.scale; this.atmosphere = new Atmosphere(this, cfg);

    // 後製需要半浮點緩衝，HDR 亮度才能保留到 Bloom；不支援的裝置直接輸出到畫面
    this.hdr = cfg.post.enabled && (ren.extensions.has('EXT_color_buffer_float') || ren.extensions.has('EXT_color_buffer_half_float'));
    if(this.hdr){
      const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: Math.min(touch ? r.msaa.touch : r.msaa.desktop, ren.capabilities.maxSamples) });
      const b = cfg.post.bloom, comp = this.composer = new EffectComposer(ren, rt);
      comp.addPass(this.renderPass = new RenderPass(new THREE.Scene(), new THREE.Camera()));
      comp.addPass(this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), b.strength, b.radius, b.threshold));
      comp.addPass(this.output = new OutputPass());
    }
  }
  /* 把天空、霧與燈光掛進比賽場景 */
  attach(scene){
    this.scene = scene; scene.fog = this.fog;
    scene.add(this.sky.mesh, this.sun.light, this.sun.light.target, this.hemi, this.lamps.group, this.rain.group, this.spray.mesh, this.splash.mesh, this.floorSparks.mesh);
    this.spray.clear(); this.splash.clear(); this.floorSparks.clear(); scene.traverse(o => { if(o.isLight) o.layers.enable(1); }); // 倒影要用同一組燈光，著色器才能共用
    scene.environment = this.env.texture;
  }
  /* 讓其他場景（例如車庫）共用同一張環境貼圖 */
  linkEnvironment(scene){ if(!this.linked.includes(scene)) this.linked.push(scene); scene.environment = this.env.texture; }
  shareEnvironment(){ const t = this.env.texture; if(this.scene) this.scene.environment = t; for(let i = 0; i < this.linked.length; i++) this.linked[i].environment = t; }
  /* 直接套用一組完整的大氣狀態（Atmosphere 的插值也走這裡） */
  applyAtmosphere(s, force = false){
    const { sun, hemi, fog } = this;
    sun.setDirection(s.sunElevation, s.sunAzimuth); sun.setHalfSize(s.shadowHalfSize);
    sun.light.color.set(s.lightColor); sun.light.intensity = s.lightIntensity; sun.light.shadow.intensity = s.shadow ?? 1;
    hemi.color.set(s.hemiSky); hemi.groundColor.set(s.hemiGround); hemi.intensity = s.hemiIntensity;
    fog.color.set(s.fogColor); fog.density = s.fogDensity;
    this.renderer.toneMappingExposure = s.exposure;
    this.sky.apply(s, sun.dir);
    if(this.scene) this.scene.environmentIntensity = s.envIntensity;
    if(force){ this.env.update(0, true); this.shareEnvironment(); }
  }
  setTimeOfDay(preset, blendDuration = 0){ this.atmosphere.setTimeOfDay(preset, blendDuration); }
  setWeather(preset, blendDuration = 0){ this.atmosphere.setWeather(preset, blendDuration); }
  /* 每幀呼叫：x,y,z 為玩家賽車，heading 為車頭方向，camera 供雨絲定位 */
  update(dt, x, y, z, heading, camera){
    const k = this.cfg.shadow.lookAhead, sx = Math.sin(heading), cz = Math.cos(heading), A = this.atmosphere;
    A.update(dt);
    this.sun.follow(x + sx * k, y, z + cz * k);
    this.sky.update(dt); this.materials.update(dt); this.materials.wetness = A.wetness; this.materials.setNight(A.out.lamps);
    const l = this.cfg.lamps.lead; this.lamps.update(x + sx * l, z + cz * l, A.out.lamps);
    if(camera) this.rain.update(dt, camera, A.fx.rain, A.fx.rainFar, A.ambient);
    this.spray.update(dt, A.ambient); this.splash.update(dt, A.ambient); this.floorSparks.update(dt);
    if(this.env.update(dt)) this.shareEnvironment();
  }
  setSize(w, h){
    this.width = w; this.height = h; this.renderer.setSize(w, h, false);
    if(this.hdr) this.composer.setSize(w, h);
  }
  /* 幀率護欄：先降看不太出來的（倒影解析度、真實燈光數），最後才小幅降解析度，且不低於下限 */
  lowerQuality(){
    if(this.reflection.scale > 0.31 && this.materials.wetness > 0.04){ this.reflection.scale = 0.3; return true; }
    if(this.atmosphere.out.lamps > 0.01 && this.lamps.lowerTier()) return true;
    if(this.pixelRatio <= this.minRatio) return false;
    this.setRatio(Math.max(this.minRatio, this.pixelRatio - 0.25)); return true;
  }
  /* 每場比賽開始時回到最高畫質，上一場的卡頓不會一直留著 */
  resetQuality(){ this.reflection.scale = this.baseReflection; this.lamps.tier = 0; this.lamps.level = -1; if(this.pixelRatio !== this.maxRatio) this.setRatio(this.maxRatio); }
  setRatio(v){ this.pixelRatio = v; this.renderer.setPixelRatio(v); if(this.hdr) this.composer.setPixelRatio(v); }
  render(scene, camera){
    if(scene === this.scene) this.reflection.render(scene, camera, this.materials.wetness); else this.materials.uniforms.uReflOn.value = 0;
    if(!this.hdr){ this.renderer.render(scene, camera); return; }
    this.renderPass.scene = scene; this.renderPass.camera = camera; this.composer.render();
  }
}
