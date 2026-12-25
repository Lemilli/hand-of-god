import type RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { bombMat, bombSkin, gemMat, gems, jellyMat, jellySkin } from './specialArt.ts';
import { iceBlock } from './powerArt.ts';
import { ball, cone, merge, painted, piece, pill, shining, tube } from './shapes.ts';
import type { EnemyKind } from './waves.ts';

export type Kind = 'villager' | EnemyKind;
export type State =
  | 'emerge' | 'walk' | 'attack' | 'held' | 'fly' | 'stun' | 'flat' | 'drown' | 'swim' | 'repair' | 'guard' | 'flee' | 'gone';

export interface Stats { speed: number; scale: number; hp: number; weight: number; hit: number }
export const STATS: Record<Kind, Stats> = {
  villager: { speed: 1.1, scale: 0.92, hp: 1, weight: 1, hit: 0 },
  grunt: { speed: 1.15, scale: 1, hp: 1, weight: 1, hit: 3.2 },
  runner: { speed: 2.1, scale: 0.78, hp: 1, weight: 0.85, hit: 2.6 },
  brute: { speed: 0.72, scale: 1.65, hp: 2, weight: 1.7, hit: 9 },
  bomb: { speed: 1.05, scale: 1.25, hp: 1, weight: 1, hit: 42 },
  crystal: { speed: 0.8, scale: 1.35, hp: 1, weight: 2.4, hit: 7 },
  jelly: { speed: 0.8, scale: 1.75, hp: 1, weight: 1, hit: 5 },
  mini: { speed: 1.35, scale: 0.85, hp: 1, weight: 0.7, hit: 2.8 },
  bare: { speed: 2.4, scale: 0.8, hp: 1, weight: 0.8, hit: 0 },
};

/** Height of the model before scaling. The held creature hangs by the top of its head. */
export const TALL = 1.12;

interface Parts { /** Glass, gems: a second skin with its own material. */ skin?: { shape: THREE.BufferGeometry; mat: THREE.Material }; body: THREE.BufferGeometry; eyes: THREE.BufferGeometry; mouth: THREE.BufferGeometry; arm: THREE.BufferGeometry; leg: THREE.BufferGeometry }

function eyes(y: number, z: number, gap: number, r: number, white: number) {
  return merge([-1, 1].flatMap((s) => [
    piece(ball(r, 10), white, { at: [s * gap, 0, 0], scale: [1, 1.15, 0.7] }),
    piece(ball(r * 0.52, 8), 0x1b1420, { at: [s * gap * 0.92, -0.005, r * 0.55], scale: [1, 1.15, 0.6] }),
  ])).translate(0, y, z);
}

function villager(shirt: number, skin: number): Parts {
  return {
    body: merge([
      piece(pill(0.2, 0.2), shirt, { at: [0, 0.42, 0], scale: [1, 1, 0.85] }),
      piece(tube(0.205, 0.215, 0.07, 12), 0x5a3a28, { at: [0, 0.35, 0], scale: [1, 1, 0.86] }),
      piece(ball(0.235), skin, { at: [0, 0.82, 0] }),
      piece(ball(0.05, 8), skin, { at: [0, 0.8, 0.235] }),
      piece(tube(0.36, 0.38, 0.035, 16), 0xe9c46a, { at: [0, 0.95, 0], rot: [-0.08, 0, 0] }),
      piece(tube(0.16, 0.23, 0.17, 14), 0xf0d080, { at: [0, 1.03, -0.01], rot: [-0.08, 0, 0] }),
      piece(tube(0.233, 0.236, 0.05, 14), shirt, { at: [0, 0.98, -0.005], rot: [-0.08, 0, 0] }),
    ]),
    eyes: eyes(0.86, 0.2, 0.085, 0.052, 0xffffff),
    mouth: piece(ball(0.05, 8), 0x7a2a34, { scale: [1, 0.55, 0.5] }).translate(0, 0.71, 0.21),
    arm: merge([piece(pill(0.062, 0.2), shirt, { at: [0, -0.11, 0] }), piece(ball(0.075, 8), skin, { at: [0, -0.27, 0] })]),
    leg: merge([piece(pill(0.075, 0.12), 0x4b5a86, { at: [0, -0.1, 0] }), piece(ball(0.09, 8), 0x4a3020, { at: [0, -0.21, 0.03], scale: [1, 0.7, 1.35] })]),
  };
}

function imp(skin: number, belly: number, extra: 'horns' | 'ears' | 'tusks' | 'none'): Parts {
  const more = extra === 'none' ? [] : extra === 'horns' ? [-1, 1].map((s) => piece(cone(0.075, 0.26, 8), 0xfff0d0, { at: [s * 0.17, 1.02, 0], rot: [0, 0, -s * 0.45] }))
    : extra === 'ears' ? [-1, 1].map((s) => piece(cone(0.09, 0.42, 6), skin, { at: [s * 0.36, 0.86, -0.02], rot: [0.2, 0, -s * 1.2] }))
      : [-1, 1].flatMap((s) => [piece(cone(0.09, 0.2, 8), 0xfff0d0, { at: [s * 0.24, 1, 0], rot: [0, 0, -s * 0.8] }), piece(cone(0.045, 0.16, 6), 0xfff0d0, { at: [s * 0.13, 0.64, 0.28], rot: [-0.2, 0, 0] })]);
  return {
    body: merge([
      piece(pill(0.25, 0.16), skin, { at: [0, 0.42, 0] }),
      piece(ball(0.2), belly, { at: [0, 0.4, 0.1], scale: [0.95, 1.15, 0.85] }),
      piece(ball(0.31), skin, { at: [0, 0.78, 0], scale: [1.08, 0.9, 1] }),
      ...[0, 1, 2].map((i) => piece(cone(0.06, 0.16, 5), belly, { at: [0, 0.98 - i * 0.24, -0.2 - (i === 1 ? 0.07 : 0.04)], rot: [-1 - i * 0.35, 0, 0] })),
      ...more,
    ]),
    eyes: eyes(0.84, 0.25, 0.115, 0.082, 0xffee70),
    mouth: merge([
      piece(ball(0.1, 10), 0x3a1026, { scale: [1.15, 0.5, 0.5] }),
      ...[-1, 0, 1].map((s) => piece(cone(0.024, 0.06, 4), 0xffffff, { at: [s * 0.055, 0.035, 0.04], rot: [Math.PI, 0, 0] })),
    ]).translate(0, 0.67, 0.27),
    arm: merge([piece(pill(0.07, 0.24), skin, { at: [0, -0.13, 0] }), piece(ball(0.1, 8), belly, { at: [0, -0.31, 0] })]),
    leg: merge([piece(pill(0.085, 0.1), skin, { at: [0, -0.09, 0] }), piece(ball(0.115, 8), belly, { at: [0, -0.2, 0.05], scale: [1, 0.6, 1.4] })]),
  };
}

/** A round bomb on little legs. The golden cap and the fuse say: take me here. */
function bomb(): Parts {
  const p = imp(0x2b2f4a, 0x454b70, 'none');
  p.body = merge([
    piece(ball(0.44, 22), 0x262a44, { at: [0, 0.6, 0] }),
    piece(ball(0.12, 10), 0x8c96c8, { at: [-0.17, 0.82, 0.27], scale: [1.2, 0.7, 0.5] }),
    piece(tube(0.15, 0.17, 0.12, 14), 0xffc23d, { at: [0, 1.05, 0] }),
    ...[0, 1, 2, 3, 4].map((i) => piece(tube(0.03, 0.03, 0.09, 6), 0xf1e2c0, { at: [Math.sin(i * 0.5) * 0.09, 1.14 + i * 0.065, 0], rot: [0, 0, -Math.cos(i * 0.5) * 0.6] })),
  ]);
  p.eyes = merge([eyes(0.66, 0.37, 0.14, 0.095, 0xffffff), ...[-1, 1].map((s) => piece(pill(0.022, 0.13), 0xff5a3c, { at: [s * 0.14, 0.79, 0.43], rot: [0, 0, Math.PI / 2 + s * 0.42] }))]);
  p.mouth = piece(ball(0.09, 10), 0xff7a4a, { scale: [1.3, 0.35, 0.4] }).translate(0, 0.5, 0.41);
  return p;
}

const SHIRTS = [0x3d8fd1, 0xe0564f, 0xf2a03d, 0x4fae7b, 0x9a6bd0, 0xe77fa8];
const SKINS = [0xf6c7a0, 0xc98d63, 0x8d5a3b, 0xe8b088];
const cache = new Map<string, Parts>();

function partsFor(kind: Kind, look: number): Parts {
  const key = kind === 'villager' ? `v${look % 6}-${look % 4}` : kind;
  let p = cache.get(key);
  if (!p) {
    p = kind === 'villager' ? villager(SHIRTS[look % 6], SKINS[look % 4])
      : kind === 'grunt' ? imp(0x9a4fd0, 0xd9a4f2, 'horns')
        : kind === 'runner' ? imp(0xe0457f, 0xffb0c8, 'ears')
          : kind === 'brute' ? imp(0x4a4aa8, 0x9aa0ea, 'tusks')
            : kind === 'bomb' ? { ...bomb(), skin: { shape: bombSkin(), mat: bombMat } }
              : kind === 'crystal' ? { ...imp(0x3d2a78, 0x7a5fd0, 'none'), skin: { shape: gems(), mat: gemMat } }
                : kind === 'bare' ? imp(0xffb8a6, 0xffdccd, 'none')
                  : { ...imp(0x1f9e86, 0xaef5dd, 'none'), skin: { shape: jellySkin(), mat: jellyMat }, body: merge([piece(ball(0.17), 0x0f7f73, { at: [0, 0.42, 0] }), piece(ball(0.07, 8), 0xc8fff0, { at: [0.2, 0.3, 0.02] }), piece(ball(0.05, 8), 0xc8fff0, { at: [-0.22, 0.52, -0.05] })]), eyes: eyes(0.62, 0.36, 0.13, 0.095, 0xffffff) };
    cache.set(key, p);
  }
  return p;
}

let ids = 0;

export class Creature {
  id = ++ids;
  kind: Kind;
  stats: Stats;
  state: State = 'walk';
  /** Seconds in the current state. */
  age = 0;
  group = new THREE.Group();
  hp: number;
  body: RAPIER.RigidBody | null = null;
  lastV = new THREE.Vector3();
  heading = 0;
  /** Chosen house, or a walking point for villagers. */
  target = -1;
  goal = { x: 0, z: 0 };
  timer = 0;
  /** Where the throw began, for the distance text. */
  from = { x: 0, z: 0 };
  byPlayer = false;
  chain = 0;
  touched = new Set<number>();
  /** The hand is right above: it freezes in fear, which makes it easier to catch. */
  scared = false;
  /** A villager who was put on a damaged house once keeps looking for the next one. */
  builder = false;
  /** Seconds left in the ice. */
  frozen = 0;
  /** Thrown with the fireball power: explodes at the first hit. */
  hot = false;
  private ice: THREE.Mesh | null = null;
  /** Seconds the sign with the right gesture stays above it after a wrong one. */
  hint = 0;
  /** Set by a wrong touch: it shakes or jiggles, and calms down. */
  wobble = 0;
  /** Seconds the fuse has burned in the hand. */
  fuse = 0;
  /** How it was taken or hit last: for the bonus for different gestures. */
  by = '';
  held = { swing: 0, swingV: 0, tilt: 0, tiltV: 0 };
  private rig = new THREE.Group();
  private eye: THREE.Mesh;
  private mouth: THREE.Mesh;
  private limbs: THREE.Mesh[] = [];
  private phase = Math.random() * 6;

  constructor(kind: Kind, look = 0) {
    this.kind = kind;
    this.stats = STATS[kind];
    this.hp = this.stats.hp;
    const p = partsFor(kind, look);
    const body = new THREE.Mesh(p.body, painted);
    body.castShadow = true;
    this.eye = new THREE.Mesh(p.eyes, kind === 'villager' ? painted : shining);
    this.mouth = new THREE.Mesh(p.mouth, painted);
    this.rig.add(body, this.eye, this.mouth);
    const w = kind === 'villager' ? 0.23 : 0.29;
    if (p.skin) { const m = new THREE.Mesh(p.skin.shape, p.skin.mat); m.castShadow = kind !== 'bomb'; m.renderOrder = kind === 'crystal' ? 0 : 2; this.rig.add(m); }
    for (const [g, x, y] of [[p.arm, -w, 0.56], [p.arm, w, 0.56], [p.leg, -0.1, 0.24], [p.leg, 0.1, 0.24]] as const) {
      const m = new THREE.Mesh(g, painted);
      m.position.set(x, y, 0);
      this.limbs.push(m);
      // Jelly has no arms and legs, it hops.
      m.visible = !this.soft;
      this.rig.add(m);
    }
    this.group.add(this.rig);
    this.group.scale.setScalar(this.stats.scale);
  }

  get soft() { return this.kind === 'jelly' || this.kind === 'mini'; }
  get enemy() { return this.kind !== 'villager'; }
  get pos() { return this.group.position; }
  get height() { return TALL * this.stats.scale; }
  get grabbable() { return !['held', 'flat', 'drown', 'gone'].includes(this.state); }
  /** Can be hit by a slam or by a flying body. */
  get onFeet() { return ['walk', 'attack', 'stun', 'emerge', 'repair', 'flee'].includes(this.state); }

  set(state: State) { this.state = state; this.age = 0; }

  /** Shows or hides the block of ice. Made on first use, most creatures never need one. */
  showIce() {
    const on = this.frozen > 0;
    if (on && !this.ice) { this.ice = iceBlock(); this.group.add(this.ice); }
    if (!this.ice) return;
    this.ice.visible = on;
    // It shakes a little before it breaks.
    this.ice.rotation.y = this.frozen < 0.6 ? Math.sin(this.frozen * 60) * 0.06 : 0;
  }

  /** Everything visual: walking, flailing, being flat. */
  animate(dt: number, time: number) {
    const [al, ar, ll, lr] = this.limbs, r = this.rig, s = this.state;
    const panic = s === 'held' || s === 'fly' || s === 'drown' || s === 'swim';
    const wide = panic || this.scared ? 1.35 : 1;
    this.eye.scale.y += (wide - this.eye.scale.y) * Math.min(1, dt * 14);
    this.eye.position.y = 0.84 * (1 - this.eye.scale.y);
    const open = panic || this.scared ? 2.4 : s === 'attack' ? 1.5 : 1;
    this.mouth.scale.y += (open - this.mouth.scale.y) * Math.min(1, dt * 14);
    this.mouth.position.y = 0.68 * (1 - this.mouth.scale.y);
    r.position.set(0, 0, 0);
    r.rotation.set(0, 0, 0);
    let sx = 1, sy = 1;
    const t = time + this.phase;
    if (s === 'walk' || s === 'emerge' || s === 'flee' || s === 'swim') {
      const run = s === 'flee' ? 2 : 1, w = Math.sin(t * 9 * run * (this.kind === 'runner' ? 1.7 : 1));
      ll.rotation.x = w * 0.75; lr.rotation.x = -w * 0.75;
      if (s === 'flee' || s === 'swim') { al.rotation.set(Math.PI + w * 0.5, 0, 0.35); ar.rotation.set(Math.PI - w * 0.5, 0, -0.35); }
      else if (this.enemy) { al.rotation.set(-1.25 + w * 0.2, 0, 0.1); ar.rotation.set(-1.25 - w * 0.2, 0, -0.1); }
      else { al.rotation.set(-w * 0.6, 0, -0.18); ar.rotation.set(w * 0.6, 0, 0.18); }
      r.position.y = Math.abs(w) * 0.05;
      r.rotation.z = w * 0.07;
      r.rotation.x = 0.08;
    } else if (s === 'attack' || s === 'repair') {
      const c = (this.age * (s === 'repair' ? 2.6 : 1.12)) % 1, hit = c < 0.7 ? -2.6 * (c / 0.7) : -2.6 + 3 * ((c - 0.7) / 0.3);
      al.rotation.set(s === 'repair' ? -0.3 : hit, 0, 0.15); ar.rotation.set(hit, 0, -0.15);
      ll.rotation.x = lr.rotation.x = 0;
      r.rotation.x = c < 0.7 ? -0.18 * (c / 0.7) : 0.25;
    } else if (panic) {
      const f = 23;
      al.rotation.set(Math.sin(t * f) * 0.9, 0, -1.9 + Math.cos(t * f * 0.9) * 0.6);
      ar.rotation.set(Math.cos(t * f) * 0.9, 0, 1.9 + Math.sin(t * f * 1.1) * 0.6);
      ll.rotation.x = Math.sin(t * f * 0.8) * 1.1; lr.rotation.x = Math.cos(t * f * 0.85) * 1.1;
      if (s === 'fly') { const v = Math.min(1, this.lastV.length() / 22); sy = 1 + v * 0.22; sx = 1 - v * 0.12; }
    } else if (s === 'stun') {
      const up = THREE.MathUtils.smoothstep(this.age, 0.95, 1.35);
      r.rotation.x = -1.45 * (1 - up); r.position.y = 0.2 * (1 - up);
      al.rotation.set(0, 0, -1.4 * (1 - up)); ar.rotation.set(0, 0, 1.4 * (1 - up));
      ll.rotation.x = -0.25 * (1 - up); lr.rotation.x = 0.2 * (1 - up);
      r.rotation.y = Math.sin(this.age * 7) * 0.15 * (1 - up);
    } else if (s === 'flat') {
      const k = Math.min(1, this.age * 14), wob = Math.sin(this.age * 34) * Math.exp(-this.age * 7) * 0.12;
      sy = 1 + (0.07 - 1) * k; sx = 1 + 0.75 * k + wob;
      al.rotation.set(0, 0, -1.5); ar.rotation.set(0, 0, 1.5);
    } else if (s === 'guard') {
      const c = Math.min(1, this.timer < 0.35 ? this.timer / 0.35 : 0);
      ar.rotation.set(-2.7 + c * 2.6, 0, -0.1); al.rotation.set(-0.3, 0, 0);
      ll.rotation.x = lr.rotation.x = 0;
      r.position.y = Math.abs(Math.sin(t * 2.4)) * 0.03;
    }
    if (this.soft) {
      // Hops, stretches in the air, spreads on the ground.
      const hop = s === 'walk' || s === 'attack' || s === 'emerge' ? Math.sin(t * 7) : Math.sin(t * 3) * 0.3, up = Math.max(0, hop);
      r.rotation.set(0, 0, s === 'fly' || s === 'held' ? Math.sin(t * 15) * 0.15 : 0);
      if (s !== 'flat') { r.position.y = up * 0.24; sy = 1 + hop * 0.13; sx = 1 - hop * 0.08; }
    }
    if (this.wobble > 0) {
      this.wobble = Math.max(0, this.wobble - dt * 1.9);
      const k = Math.sin(this.wobble * 34) * this.wobble;
      if (this.soft) { sx *= 1 + k * 0.3; sy *= 1 - k * 0.3; } else r.rotation.z += k * 0.3;
    }
    r.scale.set(sx, sy, sx);
  }
}
