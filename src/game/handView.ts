import * as THREE from 'three';
import type { HandState } from '../input/gestures.ts';
import type { Pt } from '../input/landmarks.ts';
import type { Crop } from '../input/processor.ts';
import { poseHand } from '../input/syntheticHand.ts';
import { HandModel } from './handModel.ts';
import { HandPhoto } from './handPhoto.ts';
import { ball, merge, piece, softDisc } from './shapes.ts';

/** Palm length in world units: a villager is about 1 unit tall. */
const PALM = 2.05;
export const SLAM_FALL = 0.1;
const SLAM_TOTAL = 0.42;
/** Circle on the ground for the whole-hand grab. */
export const GRAB_RADIUS = 2.3;

export type HandLook = 'photo' | 'clay';

/** Shows the hand: the real one from the camera, or a clay one that copies it (and follows the mouse). */
export class HandView {
  /** Drawn after the world, so the hand is always on top. */
  photoScene = new THREE.Scene();
  overlay = new THREE.Scene();
  look: HandLook = 'photo';
  /** In a very dark room the real picture is mostly noise, so the clay hand takes over. */
  tooDark = false;
  /** World point where the fingers meet. */
  grip = new THREE.Vector3();
  private model = new HandModel();
  private photo = new HandPhoto();
  private hasPhoto = false;
  private frame = new THREE.Group();
  private haloPivot = new THREE.Group();
  private cloud: THREE.Group;
  private shadowPivot = new THREE.Group();
  private marker: THREE.Mesh;
  private dot: THREE.Mesh;
  /** The circle of the whole-hand grab. */
  private zone: THREE.Mesh;
  private pts: Pt[] | null = null;
  private pose = { fist: 0, pinch: 0 };
  private size = 0;
  private turn = 0;
  /** Below 0 the hand is pulled back, above 0 it shoves forward. */
  thrust = 0;
  /** Slides the picture so that closed fingertips sit exactly on the held creature. */
  private slide = { x: 0, y: 0 };
  private fade = 0;
  private minor: boolean;
  private shine = 0;
  private aura = new THREE.PointLight(0xffc860, 0, 12, 1.5);
  private halo: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private lock = 0;
  private lockAt = new THREE.Vector3();
  private tmp = new THREE.Vector3();
  private slamAge = 9;
  private slamAt = new THREE.Vector3();
  private key = new THREE.DirectionalLight(0xffffff, 1.5);
  private fill = new THREE.HemisphereLight(0xffffff, 0x8a7a9c, 0.75);
  private tint = new THREE.Color(1, 1, 1);

  /** @param minor the second hand: no rings of its own */
  constructor(world: THREE.Scene, minor = false) {
    this.minor = minor;
    this.cloud = new THREE.Group();
    const puff = merge([
      piece(ball(0.27), 0xffffff, { at: [0, 0, 0.05] }), piece(ball(0.2), 0xffffff, { at: [-0.25, 0.03, 0.08] }), piece(ball(0.2), 0xffffff, { at: [0.25, 0.02, 0.08] }),
      piece(ball(0.17), 0xffffff, { at: [-0.12, -0.14, 0.1] }), piece(ball(0.17), 0xffffff, { at: [0.14, -0.13, 0.1] }), piece(ball(0.15), 0xffffff, { at: [0.42, -0.05, 0.02] }), piece(ball(0.15), 0xffffff, { at: [-0.42, -0.04, 0.02] }),
    ]);
    this.cloud.add(new THREE.Mesh(puff, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, emissive: 0xaebbe0, emissiveIntensity: 0.35 })));
    this.key.position.set(-3, 9, 7);
    this.overlay.add(this.key, this.fill, this.frame);
    this.frame.add(this.model.group, this.cloud);
    // Soft disc of light behind the hand.
    this.halo = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: softDisc(), color: 0xffc860, transparent: true, opacity: 0, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    this.halo.renderOrder = -1;
    this.halo.position.set(0.1, -0.35, -0.3);
    this.photoScene.add(this.haloPivot);
    this.haloPivot.add(this.halo);
    this.aura.position.set(0, 0, 1.2);
    this.frame.add(this.aura);
    this.photoScene.add(this.photo.mesh);
    this.shadowPivot.add(this.model.shadow);
    this.marker = new THREE.Mesh(new THREE.RingGeometry(0.72, 0.86, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthTest: false, depthWrite: false, toneMapped: false }));
    this.dot = new THREE.Mesh(new THREE.CircleGeometry(0.13, 20).rotateX(-Math.PI / 2), this.marker.material as THREE.Material);
    this.zone = new THREE.Mesh(new THREE.RingGeometry(0.965, 1, 72).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.3, depthTest: false, depthWrite: false, toneMapped: false }));
    this.zone.scale.setScalar(GRAB_RADIUS);
    if (minor) this.marker.visible = this.dot.visible = this.zone.visible = false;
    this.marker.renderOrder = this.dot.renderOrder = this.zone.renderOrder = 6;
    world.add(this.shadowPivot, this.marker, this.dot, this.zone);
  }

  setPhoto(b: ImageBitmap) { this.photo.setImage(b); this.hasPhoto = true; }
  forgetPhoto() { this.hasPhoto = false; }

  /** The palm falls on this spot. The hit itself comes SLAM_FALL seconds later. */
  slam(at: THREE.Vector3, size = 1) { this.slamAge = 0; this.slamAt.copy(at); this.slamSize = size; }
  private slamSize = 1;
  /** Radius of the circle for the whole-hand grab. */
  setReach(r: number) { this.zone.scale.setScalar(r); }

  /**
   * @param grip where the fingers are, on the player's line of sight
   * @param ground the point right below
   * @param target the creature that a pinch would take
   * @param zone centre of the whole-hand grab
   */
  update(dt: number, s: HandState, mirror: boolean, crop: Crop | null, camera: THREE.Camera, grip: THREE.Vector3, ground: THREE.Vector3, target: { x: number; y: number; z: number; r: number } | null, zone: { x: number; z: number }, held = 0) {
    const active = !!target;
    this.slamAge += dt;
    this.fade += ((s.present && s.lostFor < 700 ? 1 : 0) - this.fade) * Math.min(1, dt * 12);
    const slamming = this.slamAge < SLAM_TOTAL;
    let lift = 0, squash = 1, big = 1;
    this.grip.copy(grip);
    if (slamming) {
      const a = this.slamAge;
      const back = THREE.MathUtils.smoothstep(a, SLAM_TOTAL * 0.6, SLAM_TOTAL);
      this.grip.lerpVectors(this.slamAt, grip, back);
      big = 1 + (this.slamSize - 1) * (1 - back);
      lift = a < SLAM_FALL ? 2.4 * (1 - (a / SLAM_FALL) ** 2) : -0.55 * (1 - back);
      if (a > SLAM_FALL) squash = 1 - 0.16 * Math.exp(-(a - SLAM_FALL) * 16) * Math.cos((a - SLAM_FALL) * 40);
    }

    if (s.frame && s.metrics) {
      // Real points, in palm lengths around the cursor point.
      const { frame: f, metrics: m, anchor: o } = s;
      this.size = this.size ? this.size + (m.size - this.size) * Math.min(1, dt * 8) : m.size;
      const kx = ((mirror ? -1 : 1) * f.aspect) / this.size, ky = -1 / this.size;
      const raw = f.lm.map((p) => ({ x: (p.x - o.x) * kx, y: (p.y - o.y) * ky, z: (-p.z * f.aspect) / this.size }));
      // Closed fingertips for a pinch, the middle of the fist for a whole-hand grab.
      const ease = Math.min(1, dt * 14), [i, j] = s.gesture === 'fist' ? [9, 0] : [4, 8], on = s.gesture === 'pinch' || s.gesture === 'fist';
      this.slide.x += ((on ? -(raw[i].x + raw[j].x) / 2 : 0) - this.slide.x) * ease;
      this.slide.y += ((on ? -(raw[i].y + raw[j].y) / 2 : 0) - this.slide.y) * ease;
      for (const p of raw) { p.x += this.slide.x; p.y += this.slide.y; }
      if (crop) this.photo.update(raw, [(crop.x - o.x) * kx + this.slide.x, (crop.y - o.y) * ky + this.slide.y, crop.w * kx, crop.h / this.size]);
      const tip = (raw[4].z + raw[8].z) / 2;
      const k = 1 - Math.exp(-dt * 32);
      if (!this.pts) this.pts = raw.map((p) => ({ ...p, z: p.z - tip }));
      else this.pts.forEach((p, i) => { p.x += (raw[i].x - p.x) * k; p.y += (raw[i].y - p.y) * k; p.z += (raw[i].z - tip - p.z) * k; });
    } else {
      const k = 1 - Math.exp(-dt * 26);
      this.pose.fist += ((s.gesture === 'fist' ? 1 : 0) - this.pose.fist) * k;
      this.pose.pinch += ((s.gesture === 'pinch' ? 1 : s.gesture === 'fist' || slamming ? 0 : active ? 0.5 : 0.3) - this.pose.pinch) * k;
      const raw = poseHand({ ...this.pose, spread: 0.6 });
      // The mouse hand leans, so the palm does not cover what is being held.
      const roll = -0.62 * (1 - this.turn / 1.45), c = Math.cos(roll), n = Math.sin(roll);
      // The edge of the hand: the same pose, turned around the forearm.
      this.turn += ((s.gesture === 'blade' ? 1.45 : 0) - this.turn) * k;
      const ct = Math.cos(this.turn), st = Math.sin(this.turn);
      if (this.turn > 0.01) for (const p of raw) { const x = p.x * ct + p.z * st; p.z = -p.x * st + p.z * ct; p.x = x; }
      const cx = (raw[4].x + raw[8].x) / 2, cy = (raw[4].y + raw[8].y) / 2, cz = (raw[4].z + raw[8].z) / 2;
      this.pts = raw.map((p) => {
        const x = -(p.x - cx), y = -(p.y - cy);
        return { x: x * c + y * n, y: -x * n + y * c, z: -(p.z - cz) };
      });
    }

    const pts = this.pts!;
    this.model.update(pts);
    const usePhoto = this.look === 'photo' && !this.tooDark && this.hasPhoto && !!s.frame && !!crop;
    this.model.group.visible = !usePhoto;
    this.photo.mesh.visible = usePhoto;
    this.photo.setLook(this.tint, (slamming ? 0.15 : 0) + this.shine * 0.35);
    const scale = PALM * this.fade * (1 + this.thrust * 0.3) * big;
    lift += this.thrust * 0.9;
    for (const g of [this.frame, this.photo.mesh]) {
      g.visible = g.visible && this.fade > 0.02;
      g.position.copy(this.grip).y += lift;
      g.quaternion.copy(camera.quaternion);
      g.scale.set(scale / squash, scale * squash, scale);
    }
    this.frame.visible = this.fade > 0.02;
    this.haloPivot.position.copy(this.frame.position);
    this.haloPivot.quaternion.copy(this.frame.quaternion);
    this.haloPivot.scale.copy(this.frame.scale);
    const w = pts[0], mid = pts[9], len = Math.hypot(w.x - mid.x, w.y - mid.y) || 1;
    this.cloud.position.set(w.x + ((w.x - mid.x) / len) * 0.16, w.y + ((w.y - mid.y) / len) * 0.16, w.z + 0.05);
    this.cloud.rotation.z = Math.atan2(mid.y - w.y, mid.x - w.x) - Math.PI / 2;

    // Shadow and ring right below the fingers: this is where things land.
    const gx = slamming ? this.grip.x : ground.x, gz = slamming ? this.grip.z : ground.z;
    this.shadowPivot.visible = this.fade > 0.3;
    this.marker.visible = this.dot.visible = this.fade > 0.3 && !this.minor;
    this.shadowPivot.position.set(gx, 0.035, gz);
    this.shadowPivot.rotation.set(-Math.PI / 2, 0, 0);
    this.shadowPivot.scale.set(PALM * 0.8, PALM * 0.8, 0.0001);
    const pulse = active ? 1.12 + Math.sin(performance.now() * 0.012) * 0.07 : 1;
    // The ring jumps onto the creature that would be taken: no need to aim exactly.
    const snap = target && !slamming ? 1 : 0, follow = 1 - Math.exp(-dt * 22);
    this.lock += (snap - this.lock) * follow;
    if (target) this.lockAt.lerp(this.tmp.set(target.x, target.y, target.z), this.lock < 0.1 ? 1 : follow);
    this.marker.position.set(gx, ground.y + 0.06, gz).lerp(this.tmp.set(this.lockAt.x, this.lockAt.y + 0.06, this.lockAt.z), this.lock);
    this.marker.scale.setScalar((s.gesture === 'pinch' ? 0.7 : held > 1 ? 1.3 : pulse) * (1 + this.lock * ((target?.r ?? 1) - 1)));
    this.dot.position.set(gx, ground.y + 0.06, gz);
    // Brighter while the hand closes, so it is clear who will be taken.
    const closing = s.metrics ? THREE.MathUtils.clamp(s.metrics.fist / 0.5, 0, 1) : s.gesture === 'fist' ? 1 : 0;
    this.zone.visible = this.marker.visible && !held && !slamming;
    this.zone.position.set(zone.x, ground.y + 0.06, zone.z);
    (this.zone.material as THREE.MeshBasicMaterial).opacity = 0.28 + closing * 0.6;
    (this.zone.material as THREE.MeshBasicMaterial).color.set(closing > 0.5 ? 0xffd94a : 0xffffff);
    (this.marker.material as THREE.MeshBasicMaterial).color.set(active || held ? 0xffd94a : 0xffffff);
  }

  get shown() { return this.fade > 0.02; }

  /** Fades out without a hand to follow. */
  hide(dt: number) {
    this.fade = Math.max(0, this.fade - dt * 8);
    const scale = PALM * this.fade;
    for (const g of [this.frame, this.photo.mesh]) { g.scale.setScalar(Math.max(1e-4, scale)); g.visible = g.visible && this.fade > 0.02; }
    if (this.fade < 0.3) this.shadowPivot.visible = false;
    this.pts = null;
  }

  /** Golden light on the hand that holds a shield. */
  glow(on: number, dt: number) {
    this.shine += (on - this.shine) * Math.min(1, dt * 10);
    this.model.flash(this.shine * 0.75);
    this.aura.intensity = this.shine * 5;
    this.halo.material.opacity = this.shine * 0.55;
    this.halo.scale.setScalar(2.6 + Math.sin(performance.now() * 0.009) * 0.12);
    this.halo.visible = this.shine > 0.02;
  }

  reset() { this.pts = null; this.size = 0; }

  setNight(sun: THREE.DirectionalLight, night: number) {
    this.key.color.copy(sun.color).lerp(new THREE.Color(0xffffff), 0.5);
    this.tint.setRGB(1, 1, 1).lerp(new THREE.Color(0.86, 0.92, 1.1), night * 0.7);
  }
}
