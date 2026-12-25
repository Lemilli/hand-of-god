import * as THREE from 'three';
import { softDisc } from './shapes.ts';

interface Bit { life: number; max: number; size: number; x: number; y: number; z: number; vx: number; vy: number; vz: number; g: number; spin: number; drag: number }
interface Ring { mesh: THREE.Mesh; life: number; max: number; to: number }

const MAX = 500, MAX_GLOW = 700;

interface Pool { mesh: THREE.InstancedMesh; bits: Bit[]; next: number; flat: boolean }

/** Particles, expanding rings, camera shake and hit-stop. */
export class Fx {
  shake = 0;
  /** Game time multiplier from hit-stop. */
  slow = 1;
  private stop = 0;
  /** Orientation of the camera: glowing bits are flat discs that always look at it. */
  face = new THREE.Quaternion();
  private solid: Pool;
  /** Sparks and fire: bright, added to what is behind them. */
  private glow: Pool;
  /** Long bright splinters. */
  private gems: Pool;
  private rings: Ring[] = [];
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private p = new THREE.Vector3();
  private s = new THREE.Vector3();
  private col = new THREE.Color();

  constructor(scene: THREE.Scene) {
    this.solid = this.pool(scene, new THREE.MeshStandardMaterial({ roughness: 0.8, emissive: 0xffffff, emissiveIntensity: 0.06 }), MAX, new THREE.IcosahedronGeometry(1, 1));
    this.glow = this.pool(scene, new THREE.MeshBasicMaterial({ map: softDisc(), transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, toneMapped: false }), MAX_GLOW, new THREE.PlaneGeometry(4.4, 4.4), true);
    this.gems = this.pool(scene, new THREE.MeshBasicMaterial({ toneMapped: false }), 120, new THREE.OctahedronGeometry(1).scale(0.42, 1.5, 0.42));
    for (let i = 0; i < 14; i++) {
      const mesh = new THREE.Mesh(new THREE.RingGeometry(0.82, 1, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide }));
      mesh.visible = false;
      scene.add(mesh);
      this.rings.push({ mesh, life: 0, max: 1, to: 1 });
    }
  }

  private pool(scene: THREE.Scene, material: THREE.Material, size: number, shape: THREE.BufferGeometry, flat = false): Pool {
    const mesh = new THREE.InstancedMesh(shape, material, size), bits: Bit[] = [];
    mesh.frustumCulled = false;
    for (let i = 0; i < size; i++) {
      bits.push({ life: 0, max: 1, size: 0, x: 0, y: -99, z: 0, vx: 0, vy: 0, vz: 0, g: 0, spin: 0, drag: 0 });
      mesh.setColorAt(i, this.col.set(0xffffff));
      mesh.setMatrixAt(i, this.m.makeScale(0, 0, 0));
    }
    scene.add(mesh);
    if (flat) mesh.renderOrder = 9;
    return { mesh, bits, next: 0, flat };
  }

  burst(x: number, y: number, z: number, n: number, color: THREE.ColorRepresentation | THREE.ColorRepresentation[], o: { speed?: number; up?: number; size?: number; life?: number; g?: number; drag?: number; glow?: boolean; gem?: boolean } = {}) {
    const pool = o.gem ? this.gems : o.glow ? this.glow : this.solid;
    const { speed = 4, up = 4, size = 0.13, life = 0.7, g = 14, drag = 0 } = o;
    for (let i = 0; i < n; i++) {
      const k = pool.next; pool.next = (pool.next + 1) % pool.bits.length;
      const a = Math.random() * 6.28, v = speed * (0.3 + Math.random() * 0.8);
      Object.assign(pool.bits[k], { life: life * (0.6 + Math.random() * 0.6), size: size * (0.5 + Math.random()), x, y, z, vx: Math.cos(a) * v, vz: Math.sin(a) * v, vy: up * (0.35 + Math.random() * 0.85), g, spin: Math.random() * 9, drag });
      pool.bits[k].max = pool.bits[k].life;
      this.col.set(Array.isArray(color) ? color[i % color.length] : color);
      // Glowing bits add up, so each one is dimmer. A single flare keeps its strength.
      if (o.glow && n > 1) this.col.multiplyScalar(0.55);
      if (o.gem) this.col.multiplyScalar(1.5);
      pool.mesh.setColorAt(k, this.col);
    }
    pool.mesh.instanceColor!.needsUpdate = true;
  }

  ring(x: number, y: number, z: number, to: number, color: THREE.ColorRepresentation, life = 0.5) {
    const r = this.rings.reduce((a, b) => (a.life < b.life ? a : b));
    r.life = r.max = life; r.to = to;
    r.mesh.position.set(x, y, z);
    (r.mesh.material as THREE.MeshBasicMaterial).color.set(color);
  }

  /** A ball of light that is gone in a blink. */
  flare(x: number, y: number, z: number, size: number, color: THREE.ColorRepresentation, life = 0.3) {
    this.burst(x, y, z, 1, color, { speed: 0.01, up: 0.01, size, life, g: 0, glow: true });
  }

  /** One spark that flies exactly from one point to another. */
  stream(x: number, y: number, z: number, tx: number, ty: number, tz: number, color: THREE.ColorRepresentation, size: number, life: number) {
    const pool = this.glow, k = pool.next;
    pool.next = (k + 1) % pool.bits.length;
    Object.assign(pool.bits[k], { life, max: life, size, x, y, z, vx: (tx - x) / life, vy: (ty - y) / life, vz: (tz - z) / life, g: 0, spin: 0, drag: 0 });
    pool.mesh.setColorAt(k, this.col.set(color).multiplyScalar(0.6));
    pool.mesh.instanceColor!.needsUpdate = true;
  }

  splash(x: number, z: number, y: number, k = 1) {
    this.burst(x, y, z, Math.round(26 * k), [0xffffff, 0xbfe9ff, 0x7cc8e8], { speed: 3.2 * k, up: 9.5 * k, size: 0.17 * k, life: 0.9, g: 20 });
    this.ring(x, y + 0.04, z, 2.8 * k, 0xe8f8ff, 0.8);
    this.ring(x, y + 0.05, z, 1.5 * k, 0xffffff, 0.5);
  }
  dust(x: number, z: number, y = 0.1, n = 10, k = 1) { this.burst(x, y, z, n, [0xe8d6b0, 0xcfb88c], { speed: 3 * k, up: 1.8 * k, size: 0.2 * k, life: 0.6, g: 2, drag: 3 }); }
  smoke(x: number, y: number, z: number) { this.burst(x, y, z, 1, 0x4b4a55, { speed: 0.4, up: 1.6, size: 0.26, life: 1.4, g: -0.8, drag: 0.6 }); }
  stars(x: number, y: number, z: number) { this.burst(x, y, z, 5, 0xffe066, { speed: 1.6, up: 2, size: 0.08, life: 0.5, g: 3 }); }

  hit(power: number, stopMs = 0) { this.shake = Math.min(1, Math.max(this.shake, power)); this.stop = Math.max(this.stop, stopMs / 1000); }

  /** @param real seconds of real time, hit-stop does not slow itself down */
  update(dt: number, real: number) {
    this.stop = Math.max(0, this.stop - real);
    this.slow = this.stop > 0 ? 0.04 : 1;
    this.shake = Math.max(0, this.shake - real * 2.4);
    for (const pool of [this.solid, this.glow, this.gems]) this.move(pool, dt);
    for (const r of this.rings) {
      r.life = Math.max(0, r.life - dt);
      r.mesh.visible = r.life > 0;
      const k = 1 - r.life / r.max;
      r.mesh.scale.setScalar(0.2 + r.to * (1 - (1 - k) ** 2.4));
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - k) * 0.85;
    }
  }

  private move(pool: Pool, dt: number) {
    for (let i = 0; i < pool.bits.length; i++) {
      const b = pool.bits[i];
      if (b.life <= 0) continue;
      b.life -= dt;
      b.vy -= b.g * dt;
      const d = Math.exp(-b.drag * dt);
      b.vx *= d; b.vz *= d; b.vy *= d;
      b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
      const k = b.life > 0 ? b.size * Math.min(1, (b.life / b.max) * 1.8) : 0;
      this.m.compose(this.p.set(b.x, b.y, b.z), pool.flat ? this.face : this.q.setFromEuler(this.e.set(b.spin * b.life, b.spin, 0)), this.s.setScalar(k));
      pool.mesh.setMatrixAt(i, this.m);
    }
    pool.mesh.instanceMatrix.needsUpdate = true;
  }
}
