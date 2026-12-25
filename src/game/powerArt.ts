import * as THREE from 'three';

/** Lightning: a crooked bright ribbon that flickers for a moment. */
export class Bolts {
  private pool: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; life: number; seed: number; a: THREE.Vector3; b: THREE.Vector3 }[] = [];
  private static POINTS = 11;

  constructor(scene: THREE.Scene) {
    for (let i = 0; i < 14; i++) {
      const g = new THREE.BufferGeometry(), n = Bolts.POINTS, index: number[] = [];
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 4 * 3), 3));
      const col = new Float32Array(n * 4 * 3);
      for (let k = 0; k < n * 4; k++) { const core = k >= n * 2; col.set(core ? [1, 1, 1] : [0.16, 0.34, 0.85], k * 3); }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      for (const base of [0, n * 2]) for (let k = 0; k < n - 1; k++) { const o = base + k * 2; index.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); }
      g.setIndex(index);
      const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false });
      const mesh = new THREE.Mesh(g, mat);
      mesh.frustumCulled = mesh.visible = false;
      mesh.renderOrder = 10;
      scene.add(mesh);
      this.pool.push({ mesh, mat, life: 0, seed: 0, a: new THREE.Vector3(), b: new THREE.Vector3() });
    }
  }

  strike(a: THREE.Vector3, b: THREE.Vector3) {
    const s = this.pool.reduce((x, y) => (x.life < y.life ? x : y));
    s.a.copy(a); s.b.copy(b); s.life = 0.34; s.seed = Math.random() * 100;
  }

  update(dt: number, camera: THREE.Camera) {
    for (const s of this.pool) {
      s.life = Math.max(0, s.life - dt);
      s.mesh.visible = s.life > 0;
      if (!s.mesh.visible) continue;
      s.mat.opacity = Math.min(1, s.life / 0.16);
      const n = Bolts.POINTS, p = s.mesh.geometry.attributes.position as THREE.BufferAttribute, dir = s.b.clone().sub(s.a), len = dir.length();
      const side = dir.clone().normalize().cross(camera.getWorldDirection(new THREE.Vector3())).normalize(), v = new THREE.Vector3();
      // A new shape about 12 times a second.
      const beat = Math.floor(s.life * 12);
      for (let k = 0; k < n; k++) {
        const t = k / (n - 1), rnd = Math.sin((k + 1) * 78.233 + s.seed * 12.9 + beat * 37.7) * 43758.5453, off = (rnd - Math.floor(rnd) - 0.5) * Math.sin(t * Math.PI) * len * 0.24;
        for (const [base, w] of [[0, 0.24], [n * 2, 0.07]]) {
          v.copy(s.a).addScaledVector(dir, t).addScaledVector(side, off - w);
          p.setXYZ(base + k * 2, v.x, v.y, v.z);
          v.addScaledVector(side, w * 2);
          p.setXYZ(base + k * 2 + 1, v.x, v.y, v.z);
        }
      }
      p.needsUpdate = true;
    }
  }
}

const iceMat = new THREE.MeshStandardMaterial({ color: 0xa9e4ff, transparent: true, opacity: 0.62, roughness: 0.15, metalness: 0, emissive: 0x3f9fe0, emissiveIntensity: 0.35, flatShading: true });
const iceShape = (() => {
  const g = new THREE.BoxGeometry(0.92, 1.3, 0.8, 2, 2, 2).toNonIndexed(), p = g.attributes.position, v = new THREE.Vector3();
  // Same corner, same shift, so the block has no holes.
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const h = Math.sin(v.x * 91 + v.y * 47 + v.z * 63) * 0.07;
    p.setXYZ(i, v.x * (1 + h), v.y + h * 0.8 + 0.62, v.z * (1 - h));
  }
  g.computeVertexNormals();
  return g;
})();
export const iceBlock = () => { const m = new THREE.Mesh(iceShape, iceMat); m.visible = false; return m; };
