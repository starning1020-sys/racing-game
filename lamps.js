/* 夜間燈塔：全部的燈桿、燈泡與地面光暈各用一次 draw call；只有最近幾盞是真正的 SpotLight。
   真實燈光的「數量」固定不變，只搬位置與改強度，所以不會觸發 shader 重新編譯。 */
import * as THREE from 'three';

function haloTexture(){
  const N = 64, a = new Uint8Array(N * N * 4);
  for(let y = 0; y < N; y++) for(let x = 0; x < N; x++){ const d = Math.min(1, Math.hypot(x - 31.5, y - 31.5) / 31.5), v = (1 - d) * (1 - d) * (1 + 2 * d) * 255, o = (y * N + x) * 4; a[o] = a[o + 1] = a[o + 2] = v; a[o + 3] = 255; }
  const t = new THREE.DataTexture(a, N, N); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
}

export class LampSystem {
  constructor(cfg, touch){
    const c = this.cfg = cfg.lamps; this.group = new THREE.Group(); this.tiers = touch ? c.tiers.touch : c.tiers.desktop; this.tier = 0; this.level = 0; this.n = 0;
    this.lights = []; for(let i = 0; i < this.tiers[0]; i++){ const l = new THREE.SpotLight(c.color, 0, c.distance, c.angle, c.penumbra, 2); l.visible = false; this.lights.push(l); this.group.add(l, l.target); }
    const K = this.tiers[0] + 1; this.near = new Int32Array(K); this.dist = new Float32Array(K); this.used = new Int32Array(K).fill(-1);
    this.pole = new THREE.MeshStandardMaterial({ color: '#70757f', metalness: 0.6, roughness: 0.5 });
    this.bulb = new THREE.MeshBasicMaterial({ color: '#888' });
    this.halo = new THREE.MeshBasicMaterial({ map: haloTexture(), color: c.color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -40 });
    const post = new THREE.CylinderGeometry(0.09, 0.15, c.height, 8); post.translate(0, c.height / 2, 0);
    const arm = new THREE.BoxGeometry(0.12, 0.12, c.arm); arm.translate(0, c.height, c.arm / 2);
    const head = new THREE.BoxGeometry(0.62, 0.16, 1.3); head.translate(0, c.height, c.arm);
    this.geoPole = [post, arm, head]; this.geoBulb = new THREE.BoxGeometry(0.5, 0.05, 1.12); this.geoBulb.translate(0, c.height - 0.1, c.arm);
    this.geoHalo = new THREE.PlaneGeometry(c.haloSize, c.haloSize); this.geoHalo.rotateX(-Math.PI / 2); this.meshes = []; this.tint = new THREE.Color(c.color);
  }
  /* list：{ x, y, z 燈腳, rx, ry, rz 照射的路面點, heading, pitch 該處路面方向 } */
  build(list){
    for(const m of this.meshes){ this.group.remove(m); m.dispose(); } this.meshes.length = 0;
    const n = this.n = list.length, c = this.cfg, o = new THREE.Object3D(); if(!n) return;
    this.pos = new Float32Array(n * 6); this.weight = new Float32Array(n); this.used.fill(-1);
    const inst = (g, m, fn, shadow) => { const q = new THREE.InstancedMesh(g, m, n); for(let i = 0; i < n; i++){ fn(o, list[i], i); o.updateMatrix(); q.setMatrixAt(i, o.matrix); } q.frustumCulled = false; q.castShadow = shadow; this.group.add(q); this.meshes.push(q); return q; };
    const stand = (o, p) => { o.position.set(p.x, p.y, p.z); o.rotation.set(0, Math.atan2(p.rx - p.x, p.rz - p.z), 0); };
    for(const g of this.geoPole) inst(g, this.pole, stand, true);
    inst(this.geoBulb, this.bulb, stand, false); o.rotation.order = 'YXZ';
    this.haloMesh = inst(this.geoHalo, this.halo, (o, p, i) => { o.position.set(p.rx, p.ry + 0.05, p.rz); o.rotation.set(-Math.atan(p.pitch || 0), p.heading || 0, 0);
      const d = Math.hypot(p.rx - p.x, p.rz - p.z) || 1, P = this.pos, j = i * 6, a = Math.max(c.arm, d - c.reach); P[j] = p.x + (p.rx - p.x) / d * a; P[j + 1] = p.ry + c.height - 0.2; P[j + 2] = p.z + (p.rz - p.z) / d * a; P[j + 3] = p.rx; P[j + 4] = p.ry; P[j + 5] = p.rz; }, false);
    this.haloMesh.renderOrder = 1; this.haloMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3); this.level = -1;
  }
  get count(){ return this.tiers[this.tier]; }
  lowerTier(){ if(this.tier >= this.tiers.length - 1) return false; this.tier++; this.level = -1; return true; }
  update(x, z, level){
    if(!this.n) return; const c = this.cfg, L = this.lights, K = this.count;
    if(Math.abs(level - this.level) > 1e-4){
      this.level = level; const b = 0.35 + level * c.bulbRadiance; this.bulb.color.copy(this.tint).multiplyScalar(b); this.halo.opacity = c.haloOpacity * level; this.haloMesh.visible = level > 0.01;
      for(let i = 0; i < L.length; i++) L[i].visible = level > 0.01 && i < K;
    }
    if(level <= 0.01) return;
    /* 找最近的 K+1 盞：插入排序到固定陣列，第 K+1 盞的距離當作淡出邊界 */
    const N = this.near, D = this.dist, P = this.pos, H = this.haloMesh.instanceColor; let m = 0;
    for(let i = 0; i < this.n; i++){ const dx = P[i * 6 + 3] - x, dz = P[i * 6 + 5] - z, d = dx * dx + dz * dz; if(m === K + 1 && d >= D[K]) continue; let j = m < K + 1 ? m++ : K; while(j > 0 && D[j - 1] > d){ D[j] = D[j - 1]; N[j] = N[j - 1]; j--; } D[j] = d; N[j] = i; }
    const edge = m > K ? Math.sqrt(D[K]) : 1e9;
    for(let i = 0; i < L.length; i++){ const u = this.used[i]; if(u >= 0) H.setXYZ(u, 1, 1, 1); }
    /* 同一盞燈盡量留在同一個 SpotLight；光源是可互換的，所以直接依名次指派即可 */
    for(let i = 0; i < K; i++){ const l = L[i]; if(i >= m){ l.intensity = 0; this.used[i] = -1; continue; }
      const q = N[i], j = q * 6, w = Math.min(1, Math.max(0, (edge - Math.sqrt(D[i])) / c.fade)); this.used[i] = q;
      l.position.set(P[j], P[j + 1], P[j + 2]); l.target.position.set(P[j + 3], P[j + 4], P[j + 5]); l.target.updateMatrixWorld(); l.intensity = c.intensity * level * w; const h = 1 - 0.75 * w; H.setXYZ(q, h, h, h); }
    H.needsUpdate = true;
  }
}
