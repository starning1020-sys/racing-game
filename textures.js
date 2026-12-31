/* 程序化貼圖產生器：全部在載入時算好一次，動畫迴圈中只調整 uniform。 */
import * as THREE from 'three';

const clamp = (v, a, b) => v < a ? a : v > b ? b : v, smooth = (a, b, v) => { v = clamp((v - a) / (b - a), 0, 1); return v * v * (3 - 2 * v); };
const rng = s => () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

/* 可無縫拼接的 value noise：格點數就是週期 */
function noise(N, cells, seed){
  const r = rng(seed), g = Float32Array.from({ length: cells * cells }, r), out = new Float32Array(N * N), k = cells / N;
  for(let y = 0; y < N; y++){ const fy = y * k, y0 = fy | 0, v = fy - y0, sv = v * v * (3 - 2 * v), a = (y0 % cells) * cells, b = ((y0 + 1) % cells) * cells;
    for(let x = 0; x < N; x++){ const fx = x * k, x0 = fx | 0, u = fx - x0, su = u * u * (3 - 2 * u), p = x0 % cells, q = (x0 + 1) % cells;
      const t = g[a + p] + (g[a + q] - g[a + p]) * su, w = g[b + p] + (g[b + q] - g[b + p]) * su; out[y * N + x] = t + (w - t) * sv; } }
  return out;
}
/* 無縫 Worley：回傳到最近骨料中心的距離與該顆骨料的亂數色調 */
function pebbles(N, cells, seed){
  const r = rng(seed), P = Float32Array.from({ length: cells * cells * 3 }, r), d = new Float32Array(N * N), tone = new Float32Array(N * N), k = cells / N;
  for(let y = 0; y < N; y++) for(let x = 0; x < N; x++){ const fx = x * k, fy = y * k, cx = fx | 0, cy = fy | 0; let m = 9, mt = 0;
    for(let j = -1; j < 2; j++) for(let i = -1; i < 2; i++){ const q = (((cy + j + cells) % cells) * cells + (cx + i + cells) % cells) * 3, dx = cx + i + P[q] - fx, dy = cy + j + P[q + 1] - fy, e = dx * dx + dy * dy; if(e < m){ m = e; mt = P[q + 2]; } }
    d[y * N + x] = Math.sqrt(m); tone[y * N + x] = mt; }
  return { d, tone };
}

export function createTextures(renderer, cfg){
  const M = cfg.material, aniso = Math.min(M.maxAnisotropy, renderer.capabilities.getMaxAnisotropy()), N = M.textureSize;
  const finish = (t, srgb) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; if(srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t; };
  const canvas = (w, h, draw, srgb = true) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); return finish(new THREE.CanvasTexture(c), srgb); };
  const data = (w, h, fn) => { const a = new Uint8Array(w * h * 4); for(let i = 0, n = w * h; i < n; i++){ fn(i, a, i * 4); a[i * 4 + 3] = 255; } return finish(new THREE.DataTexture(a, w, h, THREE.RGBAFormat), false); };
  /* 高度圖轉法線（取樣時環繞邊界，維持無縫） */
  const normal = (h, w, ht, k) => data(w, ht, (i, a, o) => { const x = i % w, y = i / w | 0, R = y * w, dx = (h[R + (x + 1) % w] - h[R + (x + w - 1) % w]) * k, dy = (h[((y + 1) % ht) * w + x] - h[((y + ht - 1) % ht) * w + x]) * k, l = 127.5 / Math.sqrt(dx * dx + dy * dy + 1); a[o] = 127.5 - dx * l; a[o + 1] = 127.5 - dy * l; a[o + 2] = 127.5 + l; });
  const T = {};

  /* 柏油：骨料 + 細砂 + 低頻斑駁 + 稀疏裂縫 */
  {
    const { d, tone } = pebbles(N, 118, 11), fine = noise(N, N / 2, 5), mid = noise(N, 24, 7), low = noise(N, 5, 9), c1 = noise(N, 4, 21), c2 = noise(N, 19, 22), cm = noise(N, 3, 23), H = new Float32Array(N * N), alb = new Float32Array(N * N), rgh = new Float32Array(N * N), [r0, r1] = M.asphalt.dryRoughness;
    for(let i = 0; i < N * N; i++){
      const stone = 1 - smooth(0.18, 0.62, d[i]), ridge = Math.abs(c1[i] * 0.8 + c2[i] * 0.2 - 0.5), crack = (1 - smooth(0.0015, 0.007, ridge)) * smooth(0.56, 0.68, cm[i]);
      H[i] = stone * (0.55 + 0.45 * tone[i]) + fine[i] * 0.28 - crack * 1.3;
      alb[i] = clamp(0.70 + (tone[i] - 0.5) * 0.30 * stone + (fine[i] - 0.5) * 0.20 + (low[i] - 0.5) * 0.10 + (mid[i] - 0.5) * 0.07 - crack * 0.34, 0, 1);
      rgh[i] = clamp(r1 - (r1 - r0) * (0.65 * stone * tone[i] + 0.35 * mid[i]), r0, r1);
    }
    T.asphaltMap = canvas(N, N, g => { const im = g.createImageData(N, N); for(let i = 0; i < N * N; i++){ const v = alb[i] * 255; im.data[i * 4] = v; im.data[i * 4 + 1] = v; im.data[i * 4 + 2] = v * 1.01; im.data[i * 4 + 3] = 255; } g.putImageData(im, 0, 0); });
    T.asphaltNormal = normal(H, N, N, 1.15);
    T.asphaltRough = data(N, N, (i, a, o) => { a[o] = a[o + 2] = 0; a[o + 1] = rgh[i] * 255; });
  }
  /* 積水遮罩與波紋法線：低頻，兩層用不同速度捲動 */
  {
    const n = 256, a = noise(n, 4, 31), b = noise(n, 9, 32), c = noise(n, 21, 33);
    T.puddle = data(n, n, (i, p, o) => { p[o] = p[o + 1] = p[o + 2] = clamp(a[i] * 0.58 + b[i] * 0.3 + c[i] * 0.12, 0, 1) * 255; });
    const e = noise(n, 10, 41), f = noise(n, 23, 42), h = new Float32Array(n * n); for(let i = 0; i < h.length; i++) h[i] = e[i] * 0.65 + f[i] * 0.35; T.ripple = normal(h, n, n, 9);
  }
  /* 路肩：u 沿賽道、v 橫向。斜齒凹槽 + 橡膠擦痕 */
  {
    const n = 256, h = new Float32Array(n * n); for(let y = 0; y < n; y++) for(let x = 0; x < n; x++){ const t = (x / n * 5 + y / n) % 1; h[y * n + x] = t < 0.8 ? t / 0.8 : (1 - t) / 0.2; }
    T.kerbNormal = normal(h, n, n, 3.2); const r = rng(51);
    T.kerbMap = canvas(n, n, (g, w) => { g.fillStyle = '#fff'; g.fillRect(0, 0, w, w); for(let x = 0; x < 5; x++) for(let y = 0; y < w; y++){ g.fillStyle = 'rgba(0,0,0,.34)'; g.fillRect(((x + 0.86 - y / w + 5) % 5) / 5 * w, y, w * 0.022, 1); }
      for(let i = 0; i < 46; i++){ const y = r() ** 1.6 * w, l = w * (0.2 + r() * 0.8), x = r() * w; g.fillStyle = `rgba(14,14,16,${0.05 + r() * 0.2})`; g.fillRect(x, y, l, 1 + r() * 7); g.fillRect(x - w, y, l, 1 + r() * 7); } });
  }
  /* 金屬護欄：u 沿賽道（3 公尺一段）、v 由下到上。三條水平波浪壓紋、接縫與螺栓 */
  {
    const w = 256, n = 128, h = new Float32Array(w * n), grime = noise(256, 12, 61); for(let y = 0; y < n; y++) for(let x = 0; x < w; x++){ let v = 0.5 - 0.5 * Math.cos(y / n * Math.PI * 6); if(x < 3) v -= 0.5; const by = (y % (n / 3)) - n / 6, bx = x - 14; if(bx * bx + by * by < 10) v += 0.35; h[y * w + x] = v; }
    T.barrierNormal = normal(h, w, n, 5); const r = rng(62);
    T.barrierMap = canvas(w, n, (g) => { g.fillStyle = '#fff'; g.fillRect(0, 0, w, n); for(let i = 0; i < 700; i++){ const x = r() * w | 0, y = r() * n | 0; g.fillStyle = `rgba(40,34,30,${grime[(y * 2) * 256 + x] * 0.12 * (0.3 + y / n)})`; g.fillRect(x, y, 6 + r() * 30, 1 + r() * 3); } g.fillStyle = 'rgba(0,0,0,.45)'; g.fillRect(0, 0, 2, n); for(let i = 0; i < 9; i++){ g.fillStyle = `rgba(20,20,22,${0.1 + r() * 0.25})`; g.fillRect(r() * w, r() * n, 40 + r() * 90, 1.5); } });
  }
  /* 2x2 斜紋碳纖維：每條紗束依經緯方向有不同明暗，中央較亮 */
  T.carbon = canvas(128, 128, (g, n) => { const im = g.createImageData(n, n), c = 8, s = n / c; for(let y = 0; y < n; y++) for(let x = 0; x < n; x++){ const cx = x / s | 0, cy = y / s | 0, warp = ((cx - cy) % 4 + 4) % 4 < 2, u = (warp ? x : y) % s / s - 0.5, v = (warp ? 46 : 27) * (1 - 1.5 * u * u) + ((warp ? y : x) % 2) * 4, o = (y * n + x) * 4; im.data[o] = v; im.data[o + 1] = v * 1.02; im.data[o + 2] = v * 1.08; im.data[o + 3] = 255; } g.putImageData(im, 0, 0); });
  /* 車殼細節圖：上半為側面投影 (z,y)，下半為俯視投影 (z,|x|)。白 = 無變化，黑 = 縫隙 */
  T.panel = canvas(1024, 512, (g, w, h) => {
    const X = z => (z + 3) / 6 * w, S = y => (1 - y / 1.4) * h / 2, Tq = x => h / 2 + x / 1.1 * h / 2; g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.lineCap = 'round';
    const line = (a, b, c, d, lw = 1.6, k = 0.75) => { g.strokeStyle = `rgba(0,0,0,${k})`; g.lineWidth = lw; g.beginPath(); g.moveTo(a, b); g.lineTo(c, d); g.stroke(); };
    for(const z of [2.05, 1.25, 0.62, -0.95, -1.72]){ line(X(z), S(0), X(z - 0.06), S(1.4)); line(X(z), Tq(0), X(z - 0.04), Tq(1.1)); }
    line(X(1.25), S(0.5), X(-2.2), S(0.44)); line(X(0.62), S(0.66), X(-0.95), S(0.7)); line(X(1.9), Tq(0.13), X(-2.3), Tq(0.2));
    for(let i = 0; i < 8; i++) line(X(-0.98 - i * 0.075), S(0.6), X(-1.05 - i * 0.075), S(0.5), 4, 0.95);      // 側面散熱百葉窗
    for(let i = 0; i < 6; i++) line(X(-0.45 - i * 0.1), Tq(0.42), X(-0.5 - i * 0.1), Tq(0.62), 4, 0.95);          // 頂面百葉窗
    g.fillStyle = 'rgba(0,0,0,.55)'; for(const z of [1.98, 1.32, 0.56, -1.0, -1.66]) for(let y = 0.2; y < 1.1; y += 0.16){ g.beginPath(); g.arc(X(z) - 4, S(y), 1.5, 0, 7); g.fill(); }
  }, false);
  /* 胎壁字樣（繞一圈重複兩次） */
  T.tyreText = canvas(1024, 64, (g, w, h) => { g.clearRect(0, 0, w, h); g.fillStyle = '#fff'; g.font = '800 50px "Saira Condensed",sans-serif'; g.textBaseline = 'middle'; g.textAlign = 'center'; g.fillText('GALE  GP', w * 0.27, h / 2 + 3); g.font = '600 34px "Saira Condensed",sans-serif'; g.fillText('RACING  305/720-18', w * 0.75, h / 2 + 3); });
  /* 車底接地陰影：車身一塊柔影，四輪接觸點更深 */
  T.contact = canvas(128, 256, (g, w, h) => { g.clearRect(0, 0, w, h); const blob = (x, y, rx, ry, a) => { g.save(); g.translate(x * w, y * h); g.scale(rx * w, ry * h); const q = g.createRadialGradient(0, 0, 0, 0, 0, 1); q.addColorStop(0, `rgba(0,0,0,${a})`); q.addColorStop(0.55, `rgba(0,0,0,${a * 0.55})`); q.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = q; g.fillRect(-1, -1, 2, 2); g.restore(); };
    blob(0.5, 0.5, 0.42, 0.5, 0.8); for(const x of [0.18, 0.82]) for(const y of [0.21, 0.79]) blob(x, y, 0.17, 0.1, 0.85); });
  return T;
}
