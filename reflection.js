/* 濕路面倒影：用主攝影機的視角，把標記過的物件對路面上下翻轉後畫進一張小圖，路面 shader 再用螢幕座標取樣。
   不需要第二台攝影機，賽車在上下坡時倒影也會貼著輪胎。乾路面時整個步驟跳過，不花效能。 */
import * as THREE from 'three';

export class RoadReflection {
  constructor(ren, cfg, materials, touch){
    this.ren = ren; this.cfg = cfg.reflection; this.U = materials.uniforms; this.ok = this.cfg.enabled; this.scale = touch ? this.cfg.scale.touch : this.cfg.scale.desktop;
    this.rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
    this.U.uRefl.value = this.rt.texture; this.cam = new THREE.PerspectiveCamera(); this.cam.matrixAutoUpdate = false; this.cam.layers.set(1); this.size = new THREE.Vector2(); this.clear = new THREE.Color(); this.passes = 0;
  }
  /* 車子所在路面：位置、行進方向、坡度 a 與曲率 b，高度 = y + a·d + b·d² */
  ground(x, y, z, fx, fz, a, b){ this.U.uGndP.value.set(x, y, z, a); this.U.uGndC.value.set(fx, fz, b); }
  render(scene, camera, wet){
    const U = this.U, r = this.ren; if(!this.ok || !scene || wet < this.cfg.minWet){ U.uReflOn.value = 0; return; }
    r.getDrawingBufferSize(this.size); U.uRes.value.copy(this.size); const w = Math.max(4, Math.round(this.size.x * this.scale)), h = Math.max(4, Math.round(this.size.y * this.scale)); if(this.rt.width !== w || this.rt.height !== h) this.rt.setSize(w, h);
    const c = this.cam; c.fov = camera.fov; c.aspect = camera.aspect; c.near = camera.near; c.far = this.cfg.far; c.updateProjectionMatrix(); camera.updateMatrixWorld(); c.matrix.copy(camera.matrixWorld); c.matrix.decompose(c.position, c.quaternion, c.scale); c.matrixWorldNeedsUpdate = true;
    const bg = scene.background, auto = r.shadowMap.autoUpdate, a = r.getClearAlpha(); r.getClearColor(this.clear);
    scene.background = null; r.shadowMap.autoUpdate = false; U.uFlip.value = 1; U.uReflOn.value = 0; r.setRenderTarget(this.rt); r.setClearColor(0, 0); r.clear(); r.render(scene, c);
    r.setRenderTarget(null); r.setClearColor(this.clear, a); U.uFlip.value = 0; U.uReflOn.value = 1; r.shadowMap.autoUpdate = auto; scene.background = bg; this.passes++;
  }
}
