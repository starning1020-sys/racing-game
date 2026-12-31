/* 時段與天氣狀態機。時段給出完整的大氣狀態，天氣在上面疊修正量；兩者各自獨立插值，
   可以在黃昏轉夜晚的途中同時開始下雨。所有物件都預先配置，每幀只改數值。 */
import * as THREE from 'three';

const COLORS = ['lightColor', 'zenith', 'horizon', 'ground', 'glowColor', 'diskColor', 'cloudLit', 'cloudDark', 'hemiSky', 'hemiGround', 'fogColor'];
const GREY = ['zenith', 'horizon', 'glowColor', 'cloudLit', 'cloudDark', 'hemiSky', 'fogColor'];   // 會被陰雨染灰的顏色
const lerp = (a, b, k) => a + (b - a) * k, ease = k => k * k * (3 - 2 * k);
const lum = c => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;

export class Atmosphere {
  constructor(pipe, cfg){
    this.pipe = pipe; this.cfg = cfg;
    this.numbers = Object.keys(cfg.time.day).filter(k => !COLORS.includes(k)); this.mods = Object.keys(cfg.weather.clear);
    const state = src => { const o = {}; for(const k of COLORS) o[k] = new THREE.Color(src[k]); for(const k of this.numbers) o[k] = src[k]; return o; };
    this.times = {}; for(const k in cfg.time) this.times[k] = state(cfg.time[k]);
    const d = cfg.time.day; this.tFrom = state(d); this.tNow = state(d); this.out = state(d); this.out.shadow = 1;
    this.wFrom = { ...cfg.weather.clear }; this.fx = { ...cfg.weather.clear };
    this.time = 'day'; this.weather = 'clear'; this.tk = this.wk = 1; this.td = this.wd = 0; this.dirty = true;
    this.auto = false; this.raceWet = 0; this.ambient = new THREE.Color();
  }
  setTimeOfDay(preset, blendDuration = 0){
    if(!this.times[preset]) throw new Error('未知的時段：' + preset);
    if(preset === this.time && blendDuration > 0) return;
    this.copyTime(this.tNow, this.tFrom); this.time = preset; this.td = blendDuration; this.tk = blendDuration > 0 ? 0 : 1; this.dirty = true; if(blendDuration <= 0) this.commit(true);
  }
  setWeather(preset, blendDuration = 0){
    if(!this.cfg.weather[preset]) throw new Error('未知的天氣：' + preset);
    if(preset === this.weather && blendDuration > 0) return;
    for(let i = 0; i < this.mods.length; i++) this.wFrom[this.mods[i]] = this.fx[this.mods[i]];
    this.weather = preset; this.wd = blendDuration; this.wk = blendDuration > 0 ? 0 : 1; this.dirty = true; if(blendDuration <= 0) this.commit(true);
  }
  /* 綁定比賽天氣：wet 為比賽目前的濕度（抓地力用的同一個數字），raining 為是否正在下，soon 為烏雲將至 */
  followRace(wet, raining, soon, instant = false){
    const f = this.cfg.follow; this.auto = true; this.raceWet = wet;
    const w = raining ? (wet >= f.heavyAt ? 'heavyRain' : 'lightRain') : wet > f.dryAt ? 'lightRain' : wet > f.lightAt || soon ? 'overcast' : 'clear';
    if(w !== this.weather || instant) this.setWeather(w, instant ? 0 : f.blend);
  }
  release(){ this.auto = false; }
  /* 自動模式下路面濕度直接等於比賽濕度，畫面看到的濕滑程度和實際抓地力一致 */
  get wetness(){ return this.auto ? this.raceWet : this.fx.wetness; }

  copyTime(a, b){ for(let i = 0; i < COLORS.length; i++) b[COLORS[i]].copy(a[COLORS[i]]); for(let i = 0; i < this.numbers.length; i++) b[this.numbers[i]] = a[this.numbers[i]]; }
  update(dt){
    if(this.tk < 1){ this.tk = Math.min(1, this.tk + dt / this.td); this.dirty = true; }
    if(this.wk < 1){ this.wk = Math.min(1, this.wk + dt / this.wd); this.dirty = true; }
    if(this.dirty) this.commit(false);
  }
  commit(force){
    this.dirty = false; const A = this.tFrom, B = this.times[this.time], T = this.tNow, W = this.fx, w0 = this.wFrom, w1 = this.cfg.weather[this.weather], O = this.out, k = ease(this.tk), q = ease(this.wk);
    for(let i = 0; i < COLORS.length; i++) T[COLORS[i]].lerpColors(A[COLORS[i]], B[COLORS[i]], k);
    for(let i = 0; i < this.numbers.length; i++){ const n = this.numbers[i]; T[n] = lerp(A[n], B[n], k); }
    /* 日夜交替：太陽先沉到地平線、光線歸零，中點換成月亮再升起，影子不會橫掃整條賽道 */
    if(A.moon !== B.moon && k < 1){
      const s = k < 0.5 ? A : B, u = Math.abs(1 - 2 * k); T.moon = s.moon; T.sunAzimuth = s.sunAzimuth; T.sunElevation = lerp(1.5, s.sunElevation, u); T.lightIntensity = s.lightIntensity * u;
      T.lightColor.copy(s.lightColor); T.diskColor.copy(s.diskColor); T.diskSize = s.diskSize; T.mie = s.mie * u; T.mieG = s.mieG; T.diskIntensity = s.diskIntensity * u; T.shadowHalfSize = s.shadowHalfSize;
    }
    for(let i = 0; i < this.mods.length; i++){ const n = this.mods[i]; W[n] = lerp(w0[n], w1[n], q); }
    this.copyTime(T, O);
    for(let i = 0; i < GREY.length; i++){ const c = O[GREY[i]], l = lum(c) * W.greyLevel, g = W.grey; c.setRGB(lerp(c.r, l * 0.95, g), lerp(c.g, l, g), lerp(c.b, l * 1.07, g)); }
    /* 雨霧越濃，天空越接近霧的顏色，遠山才會自然消失在天空裡 */
    const m = Math.min(1, W.fog / 0.003); O.horizon.lerp(O.fogColor, m); O.zenith.lerp(O.fogColor, m * 0.6);
    O.lightIntensity *= W.light; O.shadow = W.shadow; O.hemiIntensity *= W.hemi; O.envIntensity *= W.env; O.glow *= W.glow; O.fogDensity += W.fog;
    O.cloudCover = Math.max(O.cloudCover, lerp(O.cloudCover, 1, W.cover)); O.mie *= 1 - W.grey; O.stars *= 1 - W.cover; O.diskIntensity *= 1 - W.cover;
    if(W.cover > 0.75) O.diskSize = 0;
    /* 雨絲與水霧是不受光的粒子，用環境亮度當顏色，夜裡才不會發白；燈塔亮著時補一點暖光 */
    this.ambient.copy(O.fogColor).multiplyScalar(0.55 + 0.35 * O.hemiIntensity); const L = O.lamps * 0.16; this.ambient.r += L; this.ambient.g += L * 0.9; this.ambient.b += L * 0.74;
    this.pipe.applyAtmosphere(O, force);
  }
}
