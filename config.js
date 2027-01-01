/* RENDER_CONFIG：所有光影、天候、材質與效能參數集中在這裡。
   顏色一律寫 sRGB 十六進位，THREE.Color 會自動轉成線性。角度單位為度，距離單位為公尺。 */
export const RENDER_CONFIG = {
  renderer: {
    antialias: true,
    powerPreference: 'high-performance',
    maxPixelRatio: 2,
    minPixelRatio: { desktop: 1, touch: 1.5 }, // 清晰度下限：再慢也不會低於這個值
    slowFrame: 0.036,             // 每幀超過幾秒才算太慢（約 28 FPS）；省電模式鎖 30 FPS 不算
    msaa: { desktop: 4, touch: 2 } // 後製走離屏緩衝，抗鋸齒由這個值決定
  },

  shadow: {
    mapSize: 2048,
    distance: 240,                // 光源離焦點多遠
    near: 1,
    far: 620,
    lookAhead: 24,                // 焦點放在賽車前方，畫面內的陰影比較多
    bias: -0.00025,
    normalBias: 0.045
  },

  post: {
    enabled: true,
    bloom: { threshold: 1.35, strength: 0.36, radius: 0.35 },
    maxHighlight: { day: 1.3, night: 2.6 }  // 車身、路面、護欄反光的亮度上限：白天低於泛光門檻，夜間才允許泛光
  },

  environment: {
    blur: 0.03,
    updateThreshold: 0.06,        // 天空參數累計變化超過此值才重建 PMREM
    minInterval: 0.35             // 兩次重建至少相隔幾秒
  },

  sky: {
    maxRadiance: 1.12,            // 必須低於 bloom.threshold，天空與太陽才不會讓整片畫面泛光
    cloudScale: 1.15,
    cloudWind: [0.006, 0.0025]
  },

  material: {
    textureSize: 512, maxAnisotropy: 8,
    asphalt: {
      tint: 0.25,                   // 保留多少賽道原本的路面色相，其餘為中性灰
      brightness: 1.15,
      tile: 2.4,                    // 一張貼圖涵蓋幾公尺
      normalScale: 0.42,
      dryRoughness: [0.78, 0.90],   // 寫進 roughnessMap
      rubberRoughness: [0.48, 0.60], rubberDarken: 0.38, rubberWidth: 1.55,
      wetRoughness: [0.05, 0.20],   // 積水處取低值、一般濕路面取高值
      wetDarken: 0.42,
      ripple: { scaleA: 0.42, scaleB: 0.23, speedA: [0.055, 0.031], speedB: [-0.027, 0.043], strength: 0.11 }
    },
    kerb: { roughness: 0.62, wetRoughness: 0.2, normalScale: 0.9 },
    barrier: { metalness: 0.85, roughness: 0.32, normalScale: 0.8 },
    paint: { metalness: 0.32, roughness: 0.26, clearcoat: 1.0, clearcoatRoughness: 0.06, seamDarken: 0.62 },
    carbon: { metalness: 0.30, roughness: 0.38, clearcoat: 0.4, tile: 0.11 },
    tyre: { roughness: 0.88, wetRoughness: 0.38, lettering: 0.55 },
    rim: { metalness: 0.9, roughness: 0.22 },
    disc: { color: '#6f7278', hot: '#ff1c04', maxEmissive: 0.62, heatUp: 2.6, coolDown: 0.55 },
    contact: { opacity: 0.72, width: 2.5, length: 6.1 }
  },

  /* 時段。exposure 套用在 ACES 色調映射之前 */
  time: {
    day: {
      sunElevation: 52, sunAzimuth: 38, moon: 0, stars: 0,
      lightColor: '#fff6e5', lightIntensity: 2.8,
      zenith: '#2b6cb0', horizon: '#cfe3f5', ground: '#4c4e4b',
      glowColor: '#ffffff', glow: 0.10, glowFalloff: 9,
      rayleigh: 3.4, mie: 0.035, mieG: 0.78,
      diskColor: '#fff6e5', diskSize: 0.62, diskIntensity: 1.1,
      cloudLit: '#ffffff', cloudDark: '#a9b8c9', cloudCover: 0.34,
      hemiSky: '#cfe3f5', hemiGround: '#8b8672', hemiIntensity: 0.85, envIntensity: 0.9,
      fogColor: '#cfe3f5', fogDensity: 0.00042,
      exposure: 1.0, shadowHalfSize: 55, lamps: 0
    },
    sunset: {
      sunElevation: 9, sunAzimuth: -62, moon: 0, stars: 0.05,
      lightColor: '#ff9a52', lightIntensity: 2.4,
      zenith: '#334173', horizon: '#ff944d', ground: '#54404a',
      glowColor: '#ffb066', glow: 0.55, glowFalloff: 5.5,
      rayleigh: 2.7, mie: 0.045, mieG: 0.80,
      diskColor: '#ffc88a', diskSize: 0.95, diskIntensity: 1.5,
      cloudLit: '#ffb27a', cloudDark: '#5c4a6e', cloudCover: 0.42,
      hemiSky: '#8a7fa8', hemiGround: '#7a5a4a', hemiIntensity: 2.0, envIntensity: 0.85,
      fogColor: '#d98a62', fogDensity: 0.00058,
      exposure: 1.08, shadowHalfSize: 80, lamps: 0   // 影子變長，陰影範圍跟著放大
    },
    /* 紅霞：太陽又大又低，天空由橘黃燒到火紅，燈塔剛亮起 */
    dusk: {
      sunElevation: 7.5, sunAzimuth: 80, moon: 0, stars: 0,
      lightColor: '#ff8a3c', lightIntensity: 2.7,
      zenith: '#e2932c', horizon: '#d63f18', ground: '#2c1c1a',
      glowColor: '#ff7a24', glow: 0.35, glowFalloff: 6,
      rayleigh: 4.2, mie: 0.022, mieG: 0.78,
      diskColor: '#fff0c4', diskSize: 1.9, diskIntensity: 3.6,
      cloudLit: '#ffc070', cloudDark: '#c85a2c', cloudCover: 0.06,
      hemiSky: '#d08a58', hemiGround: '#4a332a', hemiIntensity: 1.25, envIntensity: 0.62,
      fogColor: '#c2542a', fogDensity: 0.00052,
      exposure: 1.0, shadowHalfSize: 85, lamps: 0.35
    },
    /* 金陽：整片天空發亮，逆光的樹和觀眾變成剪影 */
    gold: {
      sunElevation: 9.5, sunAzimuth: -84, moon: 0, stars: 0,
      lightColor: '#ffb45c', lightIntensity: 3.0,
      zenith: '#e79a2e', horizon: '#f7ab3c', ground: '#33251a',
      glowColor: '#ffb84a', glow: 0.22, glowFalloff: 5,
      rayleigh: 2.4, mie: 0.034, mieG: 0.80,
      diskColor: '#fff4d2', diskSize: 1.9, diskIntensity: 4.2,
      cloudLit: '#ffe6a8', cloudDark: '#d99a4e', cloudCover: 0.14,
      hemiSky: '#dcae70', hemiGround: '#5a4430', hemiIntensity: 1.35, envIntensity: 0.65,
      fogColor: '#e0a04e', fogDensity: 0.00046,
      exposure: 1.02, shadowHalfSize: 85, lamps: 0.25
    },
    night: {
      sunElevation: 38, sunAzimuth: 140, moon: 1, stars: 1,
      lightColor: '#7fa4d8', lightIntensity: 0.45,
      zenith: '#050814', horizon: '#18223d', ground: '#070912',
      glowColor: '#3a4468', glow: 0.35, glowFalloff: 7,
      rayleigh: 3.0, mie: 0.006, mieG: 0.84,
      diskColor: '#dfe8ff', diskSize: 1.05, diskIntensity: 0.95,
      cloudLit: '#2a3450', cloudDark: '#0b1020', cloudCover: 0.30,
      hemiSky: '#34466f', hemiGround: '#262b3c', hemiIntensity: 2.3, envIntensity: 0.7,
      fogColor: '#121a30', fogDensity: 0.00062,
      exposure: 1.15, shadowHalfSize: 55, lamps: 1
    }
  },
  /* 賽道主題預設的時段，沒列到的一律白天 */
  themeTime: { night: 'night', sunset: 'sunset', dusk: 'dusk', gold: 'gold', lava: 'sunset' },

  /* 天氣是疊在時段之上的修正量，所以三個時段 × 四種天氣都能自由組合。
     light 主光倍率、shadow 陰影濃度、hemi 半球光倍率、grey 天空轉灰的比例、greyLevel 灰色亮度、
     fog 加到 FogExp2 的濃度、rain 雨絲量、spray 水霧量、rainLight 雨燈是否強制閃爍 */
  weather: {
    clear:     { wetness: 0,    light: 1,    shadow: 1,    hemi: 1,    env: 1,    cover: 0,    grey: 0,    greyLevel: 1,    glow: 1,    fog: 0,      rain: 0,    rainFar: 0, spray: 0,    rainLight: 0 },
    overcast:  { wetness: 0.05, light: 0.45, shadow: 0.62, hemi: 1.45, env: 1.05, cover: 0.86, grey: 0.72, greyLevel: 0.80, glow: 0.45, fog: 0.0004, rain: 0,    rainFar: 0, spray: 0,    rainLight: 0 },
    lightRain: { wetness: 0.55, light: 0.32, shadow: 0.42, hemi: 1.40, env: 1.0,  cover: 0.95, grey: 0.84, greyLevel: 0.66, glow: 0.25, fog: 0.0011, rain: 0.45, rainFar: 0, spray: 0.5,  rainLight: 0 },
    heavyRain: { wetness: 1.0,  light: 0.20, shadow: 0.20, hemi: 1.30, env: 0.95, cover: 1.0,  grey: 0.94, greyLevel: 0.50, glow: 0.12, fog: 0.0030, rain: 1,    rainFar: 1, spray: 1,    rainLight: 1 }
  },
  /* 自動跟隨比賽天氣：依比賽的濕度（0–1）決定顯示哪一種 */
  follow: { heavyAt: 0.72, lightAt: 0.10, dryAt: 0.40, blend: 4 },

  lamps: {
    spacing: 38, height: 10.5, arm: 3.2,
    tiers: { desktop: [6, 4], touch: [4] },   // 真實光源數；幀率不足時往後降一級
    color: '#ffeacb', intensity: 760, distance: 64, angle: 1.02, penumbra: 0.85,
    fade: 16,                                 // 換燈時用幾公尺淡入淡出，避免突然亮起
    reach: 4.5,                               // 光源離照射點的最大水平距離，緩衝區再寬也照得到路面
    lead: 20,                                 // 以賽車前方幾公尺為中心挑最近的燈
    bulbRadiance: 6.5, haloSize: 25, haloOpacity: 0.30
  },

  rain: {
    near: { count: 2600, box: 26, length: 0.62, width: 0.0075, opacity: 0.34 },
    far:  { count: 3000, box: 64, length: 1.5,  width: 0.020,  opacity: 0.20 },
    touchScale: 0.5, fall: 13, wind: [1.6, 0.7], carTilt: 0.2, maxTilt: 14
  },
  spray: {
    pool: { desktop: 1500, touch: 640 },
    minSpeed: 10, fullSpeed: 62, rate: 74,    // rate：全速、暴雨時每台車每秒幾顆
    life: 0.95, size: [0.4, 2.5], opacity: 0.20, ownOpacity: 0.6, range: 130
  },
  /* 輪胎濺起的水花：有重量的水珠，拋物線落回路面；壓過水窪時加倍 */
  /* 過彎時底板刮地的火花。minLoad：方向盤用到多少側向抓地力才開始刮 */
  floorSparks: {
    pool: { desktop: 2600, touch: 1100 }, rate: 900, touchRate: 0.5, minSpeed: 16, fullSpeed: 52, minLoad: 0.28, wetScale: 0.35,
    range: 110, life: 0.75, width: 0.011, stretch: 0.02, intensity: 5.5
  },
  splash: {
    pool: { desktop: 7000, touch: 2200 }, minSpeed: 3, fullSpeed: 45, rate: 620, touchRate: 0.35,
    puddleBoost: 2.4, range: 60, life: 0.75, width: 0.006, stretch: 0.0055, opacity: 0.6
  },
  /* 濕路面的鏡面倒影：scale 為反射圖相對畫面的解析度 */
  reflection: { enabled: true, scale: { desktop: 0.6, touch: 0.4 }, minWet: 0.04, far: 220, strength: 0.95, blur: [0.3, 2.8], distort: [0.17, 0.42] },
  rainLight: { hz: 4, radiance: 13, brakeRadiance: 10, idle: 0.25 }
};
