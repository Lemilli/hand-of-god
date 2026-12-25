import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { GestureEvent, HandState } from '../input/gestures.ts';
import type { Crop } from '../input/processor.ts';
import type { PushEvent } from '../input/push.ts';
import { Sound } from './audio.ts';
import { Creature, type Kind } from './creature.ts';
import { Fx } from './fx.ts';
import { GRAB_RADIUS, HandView, SLAM_FALL } from './handView.ts';
import { Look } from './look.ts';
import { type MeteorKind, Meteors } from './meteors.ts';
import { buildMeteors, buildNight, DAWN, type MeteorPlan, nightHit, nightSpeed, outcome, type Spawn, type SpecialKind, SPECIALS, stars, waveAt } from './waves.ts';
import { Bolts } from './powerArt.ts';
import { clean, type PowerId, type Powers, WORTH } from './powers.ts';
import { DROPS, SHARDS, signFor, skinTime } from './specialArt.ts';
import { groundY, type House, ISLAND, REPAIR_REACH, SHORE, STICKY, TOWERS, World } from './world.ts';

const STEP = 1 / 60;
const GRAVITY = 24;
const HOVER = 1.02;
const CARRY = 2.5;
const SLAM = { kill: 1.6, push: 3.7, cooldown: 0.42 };
/** How many fit into the closed hand. */
const FULL_HAND = 10;
const VILLAGERS = 7;
/** Aim help. A closing hand twitches, so a pinch takes whoever was targeted during this time before it. */
export const AIM = { memory: 0.38, skip: 0.04, slack: 1.6, fear: 0.35, zonePull: 1.1 };
const POINTS: Record<Kind, number> = { villager: 0, grunt: 10, runner: 15, brute: 40, bomb: 30, crystal: 35, jelly: 20, mini: 10, bare: 5 };
const special = (k: Kind): k is SpecialKind => (SPECIALS as string[]).includes(k);
/** A bomb in the wrong hand: how long the hand is burnt, how long the fuse lasts in the fingers. */
const BOMB = { burn: 2, fuse: 5.5, radius: 2.9, atHouse: 1.7 };
/** Slaps in a row get weaker. Grabbing somebody, or a rest, brings the strength back. */
export const TIRED = { size: [1, 0.9, 0.7, 0.5, 0.36, 0.28], rest: 5 };
/** Meeting a new enemy: the world almost stops until the right gesture, or for this long. */
const MEET = { slow: 0.07, max: 9 };

export type GameNews =
  | { type: 'bunch'; count: number }
  | { type: 'lift' | 'guard' | 'repair' | 'splash' | 'squash'; enemy: boolean }
  | { type: 'meteor'; giant: boolean }
  | { type: 'block'; giant: boolean; perfect: boolean }
  | { type: 'crash'; giant: boolean }
  | { type: 'fight'; what: 'catch' | 'push' | 'perfect' | 'weak' | 'join' | 'final' }
  | { type: 'sweep'; count: number }
  /** The first one of its kind stands in front of the player, and how that ended. */
  | { type: 'meet'; kind: SpecialKind }
  | { type: 'met'; kind: SpecialKind; done: boolean }
  /** Beaten with the right gesture. */
  | { type: 'beat'; kind: SpecialKind }
  | { type: 'mix' }
  | { type: 'tired' }
  /** Worth a photo: how good it was, its name, and when it looks best. */
  | { type: 'moment'; value: number; title: string; delay: number }
  | { type: 'wave'; index: number }
  | { type: 'rest' }
  | { type: 'houseLost'; left: number }
  | { type: 'over'; won: boolean; stars: number };

export interface Tally { score: number; splashed: number; squashed: number; bowled: number; longest: number; bestCombo: number; blocked: number }
const zero = (): Tally => ({ score: 0, splashed: 0, squashed: 0, bowled: 0, longest: 0, bestCombo: 0, blocked: 0 });

/** The hand turned on its edge works like a broom: length on the ground, and the speed it needs. */
const BROOM = { half: 2, reach: 0.75, speed: 4 };

/** A second hand, only there while a giant meteor falls. */
export interface OtherHand { state: HandState; crop: Crop | null }

interface Rock { mesh: THREE.Mesh; from: THREE.Vector3; target: Creature; age: number }

/** The whole simulation. It gets a cursor and gesture events and does not care where they come from. */
export class Game {
  mode: 'calm' | 'practice' | 'night' | 'over' = 'calm';
  world = new World();
  fx: Fx;
  sound = new Sound();
  hand: HandView;
  otherHand: HandView;
  meteors: Meteors;
  camera = new THREE.PerspectiveCamera(30, 1, 1, 260);
  creatures: Creature[] = [];
  clock = 0;
  tally = zero();
  onNews: ((n: GameNews) => void) | null = null;
  onPopup: ((text: string, at: THREE.Vector3, kind: 'good' | 'big' | 'epic' | 'bad' | 'info') => void) | null = null;
  /** A target circle is under this point: a press there raises the shield. */
  underMeteor(x: number, y: number): MeteorKind | null {
    const p = this.at(x, y, HOVER, new THREE.Vector3());
    return this.meteors.threat(p.x, p.z)?.kind ?? null;
  }
  /** Bigger for the camera hand and for fingers, smaller for the exact mouse. */
  reach = 1.35;
  candidate: Creature | null = null;
  /** Everyone in the hand. One after a pinch, many after a whole-hand grab. */
  held: Creature[] = [];
  /** Playground: practice enemies walk around instead of standing still. */
  roam = false;
  /** Used when the camera loses the hand: time almost stops, so the player is not punished. */
  timeScale = 1;
  private physics: RAPIER.World;
  private houseBodies: RAPIER.Collider[] = [];
  private stars: MeteorPlan[] = [];
  get meteorPlan() { return this.stars; }
  private nextStar = 0;
  private swept = { n: 0, until: 0 };
  /** What the player has picked between the nights. */
  powers: Powers = {};
  /** How many of each special enemy were beaten, ever. The sign above them goes away with practice. */
  known: Record<SpecialKind, number> = { bomb: 0, crystal: 0, jelly: 0 };
  private signs: THREE.Sprite[] = [];
  /** The one that is being introduced. */
  meeting: Creature | null = null;
  private meetTime = 0;
  private met = new Set<SpecialKind>();
  /** Seconds the hand is burnt and cannot do anything. */
  burnt = 0;
  private lately: { by: string; t: number }[] = [];
  private mixReady = 0;
  /** Slaps in a row, slowly forgotten. */
  tired = 0;
  private bolts: Bolts;
  private zaps: { t: number; x: number; z: number; c: Creature }[] = [];
  private night: Spawn[] = [];
  private spawned = 0;
  private lastWave = -1;
  private wasResting = false;
  /** Recent targets under the hand, for AIM.memory. */
  private aimed: { t: number; c: Creature }[] = [];
  private clockReal = 0;
  /** Screens per second. */
  handSpeed = 0;
  private zone = { x: 0, z: 0 };
  private acc = 0;
  private time = 0;
  private slamReady = 0;
  private slams: { x: number; z: number; t: number }[] = [];
  private rocks: Rock[] = [];
  private rockGeo = new THREE.DodecahedronGeometry(0.16);
  private rockMat = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, flatShading: true });
  private combo = 0;
  private comboUntil = 0;
  private camBase = new THREE.Vector3();
  private lookAt = new THREE.Vector3(0, 0, 0.4);
  private tmp = new THREE.Vector3();
  private grip = new THREE.Vector3(0, HOVER, 0);
  private otherGrip = new THREE.Vector3();
  /** 0..1, how far the camera has moved towards the giant. */
  private close = 0;
  private kick = 0;
  private sorry = 0;
  private closeAt = new THREE.Vector3();
  private lookTo = new THREE.Vector3();
  look = new Look(matchMedia('(pointer: coarse)').matches ? 2 : 4);
  private seen = new THREE.Vector2();
  private ground = new THREE.Vector3();
  private lift = 0;
  private lastGrip = new THREE.Vector3();
  private gripV = new THREE.Vector3();

  static async create() { await RAPIER.init(); return new Game(); }

  private constructor() {
    this.fx = new Fx(this.world.scene);
    this.bolts = new Bolts(this.world.scene);
    this.hand = new HandView(this.world.scene);
    this.otherHand = new HandView(this.world.scene, true);
    this.meteors = new Meteors(this.world.scene, this.fx, this.sound, {
      hit: (m, r) => { if (m.kind === 'giant') this.sorry = this.time + 2; this.meteorHit(m, r); },
      blocked: (m, perfect) => {
        this.tally.blocked++;
        this.tally.score += perfect ? 60 : 30;
        this.onPopup?.(perfect ? 'PERFECT!' : 'BLOCKED!', new THREE.Vector3(m.x, 3.4, m.z), 'big');
        this.lightning(m.x, m.z);
        this.onNews?.({ type: 'block', giant: false, perfect });
      },
      fight: (what) => {
        const m = this.meteors.giant;
        if (what === 'perfect') { this.tally.score += 40; if (m) this.onPopup?.('PERFECT PUSH!', new THREE.Vector3(m.x, 5.5, m.z), 'big'); }
        if (what === 'weak' && m) this.onPopup?.('TOO HEAVY!', new THREE.Vector3(m.x, 5.5, m.z), 'bad');
        this.onNews?.({ type: 'fight', what });
      },
      flung: (m, two) => {
        this.tally.blocked++;
        this.tally.score += 200;
        this.onPopup?.(two ? 'INTO SPACE!' : 'PUSHED BACK!', new THREE.Vector3(m.x, 5, m.z), 'epic');
        this.shockwave(m.x, m.z);
        this.onNews?.({ type: 'moment', value: two ? 100 : 60, title: two ? 'INTO SPACE!' : 'PUSHED BACK!', delay: 0.55 });
        this.onNews?.({ type: 'block', giant: true, perfect: two });
      },
    });
    this.physics = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 });
    this.physics.timestep = STEP;
    const pts: number[] = [];
    for (let i = 0; i < 40; i++) {
      const c = Math.cos((i / 40) * 6.2832), s = Math.sin((i / 40) * 6.2832);
      pts.push(c * ISLAND.flat, 0, s * ISLAND.flat, c * ISLAND.bottom, -ISLAND.depth, s * ISLAND.bottom);
    }
    this.physics.createCollider(RAPIER.ColliderDesc.convexHull(new Float32Array(pts))!.setFriction(0.9).setRestitution(0.35));
    for (const h of this.world.houses) {
      const k = h.group.scale.x, q = h.group.quaternion;
      this.houseBodies.push(this.physics.createCollider(RAPIER.ColliderDesc.cuboid(0.92 * k, 0.95 * k, 0.75 * k)
        .setTranslation(h.x, 0.95 * k, h.z).setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }).setRestitution(0.5)));
    }
    this.fillVillage();
  }

  // ---------------------------------------------------------------- rounds

  /** 0 without the power. */
  level(id: PowerId) { return this.powers[id] ?? 0; }

  setPowers(p: Powers) {
    this.powers = clean(p);
    this.world.setPowers(1 + this.level('tower'), this.level('walls'), this.level('sand'));
    this.hand.setReach(this.grabReach);
    for (const h of this.world.houses) { const part = h.hp / h.maxHp; h.maxHp = WORTH.house[this.level('walls')]; h.hp = part * h.maxHp; }
  }

  /** Playground: powers can change at any moment, so everybody gets a new job. */
  tryPowers(p: Powers) {
    this.setPowers(p);
    for (const c of this.creatures) if (c.state === 'guard') { c.pos.set(c.pos.x, 0, c.pos.z + 1.2); c.set('walk'); this.wander(c); }
    this.hire();
  }

  get grabReach() { return GRAB_RADIUS * WORTH.grab[this.level('grab')]; }

  /** Villagers who start the night at work. */
  private hire() {
    const free = this.creatures.filter((c) => !c.enemy);
    const guards = [...Array<number>(this.level('watch')).fill(0), ...Array<number>(this.level('tower')).fill(1)];
    for (const t of guards) { const c = free.pop(); if (c) this.post(c, t); }
    for (let i = 0; i < this.level('builders'); i++) { const c = free.pop(); if (c) c.builder = true; }
  }

  private guardsAt(t: number) { return this.creatures.filter((c) => c.state === 'guard' && c.target === t); }

  private post(c: Creature, t: number) {
    const n = this.guardsAt(t).length, at = TOWERS[t];
    c.set('guard');
    c.builder = false;
    c.target = t;
    c.pos.set(at.x + (n ? 0.36 : -0.3), at.top, at.z);
    c.group.rotation.set(0, 0, 0);
    c.timer = 0.8;
  }

  calm() { this.reset(); this.mode = 'calm'; }
  practice(roam = false) { this.reset(); this.roam = roam; this.mode = 'practice'; this.world.setNight(0); }

  /** Which night it is, from 1. Later ones are harder. */
  nightNumber = 1;

  startNight(seed = Math.floor(Math.random() * 1e9), number = this.nightNumber) {
    this.reset();
    this.mode = 'night';
    this.nightNumber = number;
    this.night = buildNight(seed, number);
    this.stars = buildMeteors(seed, number);
    this.hire();
  }

  private reset() {
    for (const c of [...this.creatures]) this.remove(c);
    this.creatures = [];
    this.held = [];
    this.aimed = [];
    this.candidate = null;
    for (const r of this.rocks) this.world.scene.remove(r.mesh);
    this.rocks = []; this.slams = []; this.zaps = [];
    this.meeting = null; this.burnt = this.tired = 0; this.lately = [];
    this.met.clear();
    this.meteors.clear();
    this.world.menace = this.world.dark = this.world.blaze = this.nextStar = this.close = 0;
    this.world.resetHouses();
    this.houseBodies.forEach((b) => b.setEnabled(true));
    this.clock = this.spawned = this.combo = 0;
    this.lastWave = -1; this.wasResting = false;
    this.tally = zero();
    this.timeScale = 1;
    this.fillVillage();
  }

  private fillVillage() {
    for (let i = 0; i < VILLAGERS; i++) {
      const a = (i / VILLAGERS) * 6.28 + 0.4, c = this.add('villager', Math.cos(a) * 2.6 + 0.4, Math.sin(a) * 2.3 + 1, i);
      this.wander(c);
    }
  }

  get housesStanding() { return this.world.houses.filter((h) => h.hp > 0).length; }

  add(kind: Kind, x: number, z: number, look = 0) {
    const c = new Creature(kind, look);
    c.pos.set(x, groundY(x, z), z);
    c.heading = Math.atan2(-x, -z);
    this.world.scene.add(c.group);
    this.creatures.push(c);
    return c;
  }

  private spawn(kind: Kind, angle: number) {
    const r = SHORE + 1.7, c = this.add(kind, Math.cos(angle) * r, Math.sin(angle) * r);
    c.pos.y = -2;
    this.fx.ring(c.pos.x, ISLAND.sea + 0.04, c.pos.z, 1.4 * c.stats.scale, 0xffffff, 0.9);
    this.fx.burst(c.pos.x, ISLAND.sea, c.pos.z, 8, [0xffffff, 0xbfe9ff], { speed: 1.3, up: 3.5, size: 0.11 });
    return c;
  }

  // ---------------------------------------------------------------- frame

  resize(w: number, h: number) {
    const cam = this.camera;
    cam.aspect = w / h;
    // Tall screens look more from above, so the round island fills more of them.
    const pitch = THREE.MathUtils.degToRad(THREE.MathUtils.clamp(74 - cam.aspect * 13, 51, 68));
    const need = cam.aspect < 0.8 ? 10.3 : 11.3;
    cam.updateProjectionMatrix();
    let lo = 10, hi = 160;
    for (let i = 0; i < 24; i++) {
      const d = (lo + hi) / 2;
      cam.position.set(0, Math.sin(pitch) * d, Math.cos(pitch) * d).add(this.lookAt);
      cam.lookAt(this.lookAt);
      cam.updateMatrixWorld();
      let fits = true;
      for (let k = 0; k < 24 && fits; k++) {
        this.tmp.set(Math.cos(k * 0.2618) * need, 0, Math.sin(k * 0.2618) * need).project(cam);
        fits = Math.abs(this.tmp.x) < 0.985 && Math.abs(this.tmp.y) < 0.94;
      }
      if (fits) hi = d; else lo = d;
    }
    this.camBase.copy(cam.position);
  }

  /** Point on the player's line of sight at height h. */
  private at(x: number, y: number, h: number, out: THREE.Vector3) {
    this.tmp.set(x * 2 - 1, 1 - y * 2, 0.5).unproject(this.camera).sub(this.camera.position);
    const k = (h - this.camera.position.y) / this.tmp.y;
    return out.copy(this.camera.position).addScaledVector(this.tmp, k);
  }

  screenOf(v: THREE.Vector3) {
    this.tmp.copy(v).project(this.camera);
    return { x: (this.tmp.x + 1) / 2, y: (1 - this.tmp.y) / 2 };
  }

  update(real: number, s: HandState, events: GestureEvent[], mirror = true, crop: Crop | null = null, other: OtherHand | null = null) {
    const cam = this.camera, fight = this.meteors.fight, star = this.meteors.giant;
    // The camera leans in during the fight, most of all before the last push.
    this.close += ((fight ? (fight.stage === 'final' ? 1 : 0.4 + fight.level * 0.12) : this.meeting ? 0.62 : 0) - this.close) * Math.min(1, real * (fight ? 2.6 : 3.4));
    if (star) this.closeAt.set(star.x, 1.5, star.z);
    else if (this.meeting) this.closeAt.lerp(this.tmp.copy(this.meeting.pos).setY(1), this.close < 0.1 ? 1 : Math.min(1, real * 5));
    cam.position.copy(this.camBase).lerp(this.tmp.copy(this.closeAt).add(this.camBase).sub(this.lookAt), this.close * 0.55);
    cam.position.lerp(this.closeAt, this.close * 0.24);
    cam.lookAt(this.lookTo.copy(this.lookAt).lerp(this.closeAt, this.close * 0.55));
    cam.updateMatrixWorld();

    this.clockReal += real;
    this.handSpeed = Math.hypot(s.vx, s.vy);
    for (const e of events) this.handle(e);

    // While a giant hangs on the shield the rest of the world crawls: this moment is about the hands.
    const dt = real * this.timeScale * this.fx.slow * (this.meteors.fight ? (this.meteors.fight.stage === 'final' ? 0.03 : 0.3) : this.meeting ? MEET.slow : 1);
    this.time += dt;
    skinTime.value += real;
    this.burnt = Math.max(0, this.burnt - real);
    this.tired = Math.max(0, this.tired - (real * this.timeScale) / TIRED.rest);
    if (this.burnt && Math.random() < real * 30) this.fx.smoke(this.grip.x + (Math.random() - 0.5) * 1.4, this.grip.y + 0.4, this.grip.z);
    this.introduce(real);
    this.slamReady = Math.max(0, this.slamReady - real);
    this.lift += ((this.held.length ? 1 : 0) - this.lift) * Math.min(1, real * 10);
    if (s.present) this.at(s.x, s.y, HOVER + (CARRY - HOVER) * this.lift, this.grip);
    this.ground.set(this.grip.x, groundY(this.grip.x, this.grip.z), this.grip.z);
    this.ground.y = Math.max(this.ground.y, ISLAND.sea + 0.02);
    if (real > 0) {
      this.gripV.lerp(this.tmp.copy(this.grip).sub(this.lastGrip).divideScalar(real), Math.min(1, real * 18));
      this.lastGrip.copy(this.grip);
    }
    this.candidate = this.held.length || !s.present ? null : this.pick(s.x, s.y);
    if (this.candidate) this.aimed.push({ t: this.clockReal, c: this.candidate });
    while (this.aimed.length && this.clockReal - this.aimed[0].t > AIM.memory) this.aimed.shift();
    for (const c of this.creatures) c.scared = c === this.candidate && c.enemy;
    this.zone = this.bunchCentre(this.grip.x, this.grip.z);
    this.world.showJobs(this.mode !== 'over' && this.held.some((c) => !c.enemy), TOWERS.map((_, i) => this.guardsAt(i).length < 2));

    if (this.mode === 'night') this.runNight(dt);
    else if (this.mode === 'calm') this.world.setNight(0.08 + Math.sin(this.time * 0.05) * 0.06);

    for (const h of [...this.slams]) {
      h.t -= real;
      if (h.t <= 0) { this.slams.splice(this.slams.indexOf(h), 1); this.impact(h.x, h.z); }
    }

    this.acc = Math.min(this.acc + dt, STEP * 4);
    while (this.acc >= STEP) { this.acc -= STEP; this.physics.step(); this.afterStep(); }

    if (s.gesture === 'blade' && !this.held.length) this.sweep(real);
    for (const c of [...this.creatures]) this.live(c, dt);
    this.crowd();
    this.showSigns();
    this.moveRocks(dt);
    this.heldMotion(real);
    this.world.update(dt, cam, real);
    for (const h of this.world.houses) if (h.hp > 0 && h.hp < h.maxHp * 0.6 && Math.random() < dt * 5) this.fx.smoke(h.x, 2.1, h.z);
    const palms = s.palm && !this.held.length ? [{ x: this.grip.x, z: this.grip.z }] : [];
    if (other?.state.present) {
      this.at(other.state.x, other.state.y, HOVER, this.otherGrip);
      if (other.state.palm) palms.push({ x: this.otherGrip.x, z: this.otherGrip.z });
    }
    this.meteors.update(dt, real * this.timeScale, palms, cam);
    const giant = this.meteors.giant;
    this.world.dark = this.meteors.dark;
    this.world.blaze = this.meteors.blaze;
    this.world.menace += ((giant ? 1 : 0) - this.world.menace) * Math.min(1, real * 2.5);
    if (this.mode === 'practice') this.world.setNight(0);
    // The hands on the screen wind up and shove together with the real ones.
    this.kick *= Math.exp(-real * 5.5);
    const thrust = this.meteors.fight || this.kick > 0.05 ? this.kick * 1.25 - this.meteors.charge * 0.55 * (1 - this.kick) : 0;
    for (const h of [this.hand, this.otherHand]) h.thrust += (thrust - h.thrust) * Math.min(1, real * 22);
    this.runZaps(dt);
    this.bolts.update(real, cam);
    this.fx.face.copy(cam.quaternion);
    // Sparks keep their own pace in the fight, otherwise they pile up into a white blur.
    this.fx.update(this.meteors.fight ? real * this.timeScale * this.fx.slow * (this.meteors.fight.stage === 'final' ? 0.35 : 0.95) : dt, real);
    if (this.time > this.comboUntil) this.combo = 0;

    this.hand.update(real, s, mirror, crop, cam, this.grip, this.ground, this.candidate && !this.slippery(this.candidate) ? { ...this.candidate.pos, r: this.candidate.stats.scale } : null, this.zone, this.held.length);
    if (other) this.otherHand.update(real, other.state, mirror, other.crop, cam, this.otherGrip, this.otherGrip, null, this.otherGrip, 0);
    else this.otherHand.hide(real);
    const guard = this.meteors.falling && palms.length ? 1 : 0;
    this.hand.glow(guard && s.palm ? 1 : 0, real); this.otherHand.glow(guard && other?.state.palm ? 1 : 0, real);

    const k = this.fx.shake ** 2;
    if (k > 0) {
      cam.position.x += (Math.random() - 0.5) * k * 1.5;
      cam.position.y += (Math.random() - 0.5) * k * 1.5;
      cam.updateMatrixWorld();
    }
  }

  render(gl: THREE.WebGLRenderer) {
    gl.autoClear = false;
    const w = gl.domElement.width, h = gl.domElement.height;
    if (w !== this.seen.x || h !== this.seen.y) { this.seen.set(w, h); this.look.resize(w, h); }
    this.look.night = this.world.darkness;
    // The blur steps back when the camera leans in.
    this.look.blur = 1 - this.close * 0.4;
    this.look.draw(gl, this.world.scene, this.camera, this.clockReal);
    gl.clearDepth();
    for (const h of [this.otherHand, this.hand]) {
      if (!h.shown) continue;
      gl.clearDepth();
      gl.render(h.photoScene, this.camera);
      gl.render(h.overlay, this.camera);
    }
  }

  private runNight(dt: number) {
    this.clock += dt;
    const k = Math.min(1, this.clock / DAWN);
    this.world.setNight(k);
    this.hand.setNight(this.world.sun, Math.sin(Math.PI * k));
    while (this.spawned < this.night.length && this.night[this.spawned].t <= this.clock) {
      const s = this.night[this.spawned++];
      this.spawn(s.kind, s.angle);
    }
    while (this.nextStar < this.stars.length && this.stars[this.nextStar].t <= this.clock) this.dropStar(this.stars[this.nextStar++].kind);
    const w = waveAt(this.clock);
    if (!w.resting && w.index !== this.lastWave && this.clock > 1) {
      this.lastWave = w.index;
      this.sound.horn();
      this.onNews?.({ type: 'wave', index: w.index });
    }
    if (w.resting && !this.wasResting && this.clock > 5) this.onNews?.({ type: 'rest' });
    this.wasResting = w.resting;
    const o = outcome(this.clock, this.housesStanding);
    if (o !== 'playing') this.finish(o === 'won');
  }

  /** Aims at the village, never straight at the tower. */
  dropStar(kind: MeteorKind, spot?: { x: number; z: number }) {
    const homes = this.world.houses.filter((h) => h.hp > 0), h = homes[Math.floor(Math.random() * homes.length)] ?? { x: 0, z: 0 };
    const j = () => (Math.random() - 0.5) * 1.6;
    const at = spot ?? (kind === 'giant' ? { x: h.x * 0.45, z: h.z * 0.45 } : { x: h.x + j(), z: h.z + j() });
    this.meteors.spawn(kind, at.x, at.z, this.mode === 'practice');
    this.onNews?.({ type: 'meteor', giant: kind === 'giant' });
  }

  private meteorHit(m: { x: number; z: number; kind: MeteorKind; harmless: boolean }, r: number) {
    const giant = m.kind === 'giant';
    if (!m.harmless) for (const h of this.world.houses) if (h.hp > 0 && Math.hypot(h.x - m.x, h.z - m.z) < r + h.r * 0.5) this.hurtHouse(h, giant ? 80 : 45);
    for (const c of [...this.creatures]) {
      if (!c.onFeet && c.state !== 'guard') continue;
      const dx = c.pos.x - m.x, dz = c.pos.z - m.z, d = Math.hypot(dx, dz) || 0.1;
      if (c.enemy && d < r) this.poof(c, 'TOASTED!');
      else if (d < r + 2) this.throwAway(c, dx / d, dz / d, 13, 9);
    }
    this.onPopup?.(giant ? 'CRUSHED!' : 'BOOM!', new THREE.Vector3(m.x, 2.4, m.z), 'bad');
    this.onNews?.({ type: 'crash', giant });
  }

  /** A pushed back giant blows every enemy off the island. */
  private shockwave(x: number, z: number) {
    for (const c of [...this.creatures]) {
      if (!c.enemy || !c.onFeet) continue;
      const dx = c.pos.x - x, dz = c.pos.z - z, d = Math.hypot(dx, dz) || 0.1;
      this.throwAway(c, dx / d, dz / d, 17, 9);
    }
  }

  private throwAway(c: Creature, dx: number, dz: number, speed: number, up: number) {
    c.byPlayer = true;
    c.from = { x: c.pos.x, z: c.pos.z };
    c.touched.clear(); c.chain = 0;
    this.launch(c, (dx * speed) / Math.sqrt(c.stats.weight), up / Math.sqrt(c.stats.weight), (dz * speed) / Math.sqrt(c.stats.weight));
  }

  /** Experiment: the edge of the hand pushes everyone out of its way, villagers too. */
  private sweep(real: number) {
    const speed = Math.hypot(this.gripV.x, this.gripV.z);
    if (speed < BROOM.speed || real <= 0) return;
    const x = this.grip.x, z = this.grip.z, dx = this.gripV.x / speed, dz = this.gripV.z / speed;
    this.sound.sweep(Math.min(1, speed / 20));
    if (Math.random() < 0.7) this.fx.dust(x, z + (Math.random() - 0.5) * BROOM.half * 2, groundY(x, z) + 0.1, 2, 0.8);
    for (const c of [...this.creatures]) {
      if (!c.onFeet || Math.abs(c.pos.z - z) > BROOM.half + 0.3) continue;
      // How far the broom has moved since the last frame matters more than where it is now.
      const ahead = (c.pos.x - x) * dx + (c.pos.z - z) * dz;
      if (ahead > BROOM.reach * c.stats.scale || ahead < -speed * real - 0.4) continue;
      this.throwAway(c, dx, dz + (Math.random() - 0.5) * 0.35, THREE.MathUtils.clamp(speed * 0.8, 7, 19), 3.5 + Math.random() * 2);
      this.fx.stars(c.pos.x, 0.8, c.pos.z);
      this.swept.n = this.time < this.swept.until ? this.swept.n + 1 : 1;
      this.swept.until = this.time + 0.7;
      if (this.swept.n > 1) this.popup(`SWEPT ${this.swept.n}!`, c, 'big');
      this.onNews?.({ type: 'sweep', count: this.swept.n });
    }
  }

  private finish(won: boolean) {
    this.mode = 'over';
    this.letGo(0, 0);
    if (won) {
      this.sound.win();
      this.world.setNight(1);
      for (const c of this.creatures) if (c.enemy && c.onFeet) c.set('flee');
    } else this.sound.lose();
    this.onNews?.({ type: 'over', won, stars: stars(this.housesStanding, this.world.houses.length) });
  }

  // ---------------------------------------------------------------- hand

  /** Hands pushed towards the camera while a giant hangs on the shield. */
  shove(p: PushEvent) {
    if (!this.meteors.fight) return;
    this.meteors.shove(p);
    this.kick = 1;
  }

  private handle(e: GestureEvent) {
    if (e.type === 'pinchStart') this.grab(e);
    else if (e.type === 'pinchCancel') this.letGo(0, 0);
    else if (e.type === 'pinchEnd' || e.type === 'fistEnd') this.throwAll(e);
    else if (e.type === 'fistStart') this.grabAll(e);
    else if (e.type === 'slap') this.slam(e);
  }

  /** The creature nearest to the cursor on screen, enemies slightly preferred. */
  pick(x: number, y: number, slack = 1): Creature | null { return this.near(x, y, slack)[0]?.c ?? null; }

  private near(x: number, y: number, slack: number) {
    // A fast hand is less exact, so it reaches further.
    const reach = this.reach * slack * (1 + Math.min(0.4, this.handSpeed * 0.22));
    const found: { c: Creature; d: number }[] = [];
    const cursor = this.at(x, y, 0.55, new THREE.Vector3());
    const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0), up = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 1);
    const v = new THREE.Vector3();
    for (const c of this.creatures) {
      if (!c.grabbable) continue;
      v.copy(c.pos).sub(cursor);
      v.y += c.height * 0.5;
      // Distance across the screen, in world units. Big ones are easier to hit.
      const d = Math.hypot(v.dot(right), v.dot(up)) - (c.stats.scale - 1) * 0.4 - (c.enemy ? 0.25 : 0) - (c === this.candidate ? 0.2 : 0) + (c.state === 'guard' ? 0.35 : 0) + (this.slippery(c) ? 0.5 : 0) - (c.kind === 'bomb' ? 0.25 : 0);
      if (d < reach) found.push({ c, d });
    }
    return found.sort((a, b) => a.d - b.d);
  }

  /** Who the player meant: the target of the last moments, if it is still about there. */
  private meant(x: number, y: number): Creature | null {
    const votes = new Map<Creature, number>();
    for (const a of this.aimed) if (this.clockReal - a.t > AIM.skip) votes.set(a.c, (votes.get(a.c) ?? 0) + 1);
    const around = new Set(this.near(x, y, AIM.slack).map((o) => o.c));
    const best = [...votes].filter(([c]) => c.grabbable && around.has(c)).sort((a, b) => b[1] - a[1])[0];
    return best?.[0] ?? this.pick(x, y);
  }

  /** The big circle slides a little towards the crowd next to it. */
  private bunchCentre(x: number, z: number) {
    const foes = this.creatures.filter((c) => c.enemy && c.grabbable && Math.hypot(c.pos.x - x, c.pos.z - z) < this.grabReach + 0.9);
    if (!foes.length) return { x, z };
    const dx = foes.reduce((a, c) => a + c.pos.x, 0) / foes.length - x, dz = foes.reduce((a, c) => a + c.pos.z, 0) / foes.length - z;
    const k = Math.min(1, AIM.zonePull / (Math.hypot(dx, dz) || 1));
    return { x: x + dx * k, z: z + dz * k };
  }

  private grab(e: GestureEvent) {
    const c = this.meant(e.x, e.y);
    if (!c || this.held.length || this.burnt) return;
    if (this.slippery(c)) { this.refuse(c); return; }
    this.take(c, 'pinch');
    this.sound.grab(c.enemy);
    this.onNews?.({ type: 'lift', enemy: c.enemy });
  }

  /** Everyone inside the big circle, enemies first. Workers stay at their jobs. */
  inCircle(x: number, z: number) {
    return this.creatures.filter((c) => c.grabbable && c.state !== 'guard' && c.state !== 'repair')
      .map((c) => ({ c, d: Math.hypot(c.pos.x - x, c.pos.z - z) - (c.stats.scale - 1) * 0.5 }))
      .filter((o) => o.d < this.grabReach)
      .sort((a, b) => Number(b.c.enemy) - Number(a.c.enemy) || a.d - b.d)
      .map((o) => o.c);
  }

  private grabAll(e: GestureEvent) {
    if (this.mode === 'over' || this.burnt) return;
    const p = this.at(e.x, e.y, HOVER, new THREE.Vector3());
    const at = this.bunchCentre(p.x, p.z);
    p.x = at.x; p.z = at.z;
    const found = this.inCircle(p.x, p.z), bomb = found.find((c) => c.kind === 'bomb'), hard = found.filter((c) => c.kind === 'crystal');
    // The whole hand presses the bomb, and it goes off right there.
    if (bomb) { this.ouch(bomb); return; }
    if (hard.length) this.refuse(hard[0]);
    const all = found.filter((c) => c.kind !== 'crystal').slice(0, FULL_HAND + this.level('grab') * 4 - this.held.length);
    this.fx.ring(p.x, groundY(p.x, p.z) + 0.08, p.z, this.grabReach, 0xffd94a, 0.35);
    if (!all.length) return;
    for (const c of all) this.take(c, 'fist');
    this.sound.grab(all[0].enemy);
    if (this.held.length > 1) {
      this.sound.combo(Math.min(5, this.held.length - 1));
      this.fx.hit(0.25, 30);
      this.popup(`GOT ${this.held.length}!`, all[0], 'big', 1);
    }
    this.onNews?.({ type: 'bunch', count: this.held.length });
  }

  /** Fingers cannot hold it: crystal is too smooth, a big jelly slips through a pinch. */
  private slippery(c: Creature) { return c.kind === 'crystal' || c.kind === 'jelly'; }

  /** The wrong gesture: it slips out, says why, and shows the right one. */
  private refuse(c: Creature) {
    c.wobble = 1; c.hint = 5;
    if (c.kind === 'crystal') {
      this.sound.clink();
      this.fx.burst(c.pos.x, 1.2, c.pos.z, 9, [0xffffff, 0x8ff4ff], { speed: 4, up: 4, size: 0.08, life: 0.4, glow: true });
      this.popup('TOO SLIPPERY!', c, 'info', 0.6);
    } else {
      this.sound.squish(0.6);
      this.fx.burst(c.pos.x, 0.9, c.pos.z, 8, DROPS, { speed: 3, up: 4, size: 0.1, life: 0.5 });
      this.popup('SLIPPED OUT!', c, 'info', 0.6);
    }
  }

  /** A bomb pressed by a fist or a slap: smoke, a burnt hand, cracked walls, and nobody is beaten. */
  private ouch(c: Creature) {
    const { x, z } = c.pos;
    this.blast(x, z, BOMB.radius, 0.8);
    this.remove(c);
    this.burnt = BOMB.burn;
    this.combo = 0;
    this.sound.ouch();
    this.onPopup?.('OUCH! Pinch bombs', new THREE.Vector3(x, 2.6, z), 'bad');
    for (const h of this.world.houses) if (h.hp > 0 && this.mode === 'night' && Math.hypot(h.x - x, h.z - z) < h.r + 2.6) this.hurtHouse(h, 28);
    for (const o of [...this.creatures]) {
      const dx = o.pos.x - x, dz = o.pos.z - z, d = Math.hypot(dx, dz) || 0.1;
      if (!o.onFeet || d > BOMB.radius) continue;
      this.launch(o, ((dx / d) * 5) / o.stats.weight, 6 / o.stats.weight, ((dz / d) * 5) / o.stats.weight);
    }
  }

  private blast(x: number, z: number, r: number, k: number) {
    const y = groundY(x, z);
    this.fx.flare(x, y + 0.7, z, r * 0.62, 0xffa030, 0.3);
    this.fx.ring(x, y + 0.1, z, r, 0xffb050, 0.38);
    this.fx.burst(x, y + 0.5, z, Math.round(40 * k), [0xfff2b0, 0xffb347, 0xff6a1f], { speed: 5 + r * 2, up: 7, size: 0.17, life: 0.6, g: 13, glow: true });
    this.fx.burst(x, y + 0.3, z, 9, [0x3a2f33, 0x5b4a48], { speed: 5, up: 7, size: 0.18, life: 0.9, g: 16 });
    this.fx.hit(0.5 * k, 40);
    this.sound.boom(k);
  }

  /** A slap breaks the crystal shell. What was inside runs home. */
  private shatter(c: Creature) {
    const { x, z } = c.pos;
    this.fx.burst(x, 0.9, z, 16, SHARDS, { speed: 10, up: 11, size: 0.09, life: 0.9, g: 17, glow: true });
    this.fx.burst(x, 0.8, z, 26, SHARDS, { speed: 9, up: 11, size: 0.21, life: 1.2, g: 21, gem: true });
    this.fx.flare(x, 1, z, 0.75, 0x3f8fe0, 0.16);
    this.fx.ring(x, 0.12, z, 2.8, 0x9fe6ff, 0.4);
    this.fx.hit(0.4, 45);
    this.sound.shatter();
    this.reward(c, 'SHATTERED!');
    this.tally.squashed++;
    this.beaten('crystal');
    this.remove(c);
    const b = this.add('bare', x, z);
    b.set('flee');
    b.wobble = 1;
  }

  /** Hitting a big jelly only makes more of them. */
  private split(c: Creature, x: number, z: number, wrong: boolean) {
    const from = c.pos.clone();
    this.fx.burst(from.x, 0.7, from.z, 26, DROPS, { speed: 6, up: 7, size: 0.15, life: 0.8, g: 16 });
    this.sound.squish(1);
    if (wrong) this.popup('IT SPLIT!', c, 'info', 0.6);
    this.remove(c);
    const away = Math.atan2(from.z - z, from.x - x);
    for (let i = 0; i < 4; i++) {
      const a = away + (i - 1.5) * 1.1, m = this.add('mini', from.x + Math.cos(a) * 0.5, from.z + Math.sin(a) * 0.5);
      m.hint = wrong ? 4 : 0;
      this.launch(m, Math.cos(a) * 3.4, 6, Math.sin(a) * 3.4);
    }
  }

  private beaten(kind: SpecialKind) {
    this.known[kind]++;
    this.onNews?.({ type: 'beat', kind });
    if (this.meeting?.kind === kind) this.endMeeting(true);
  }

  /** The first special enemy of its kind gets a moment on the stage. */
  private introduce(real: number) {
    const m = this.meeting;
    if (m) {
      this.meetTime += real;
      // A thrown bomb and a grabbed jelly end it too: the player has understood.
      if (m.state === 'held' || m.state === 'fly') this.endMeeting(m.by === (m.kind === 'bomb' ? 'pinch' : 'fist'));
      else if (this.meetTime > MEET.max || !m.onFeet || this.mode !== 'night' || this.meteors.falling) this.endMeeting(false);
      return;
    }
    if (this.mode !== 'night' || this.held.length || this.meteors.falling || this.burnt) return;
    const c = this.creatures.find((o) => special(o.kind) && !this.known[o.kind] && !this.met.has(o.kind) && o.onFeet && Math.hypot(o.pos.x, o.pos.z) < 8.6);
    if (!c) return;
    this.meeting = c;
    this.meetTime = 0;
    this.met.add(c.kind as SpecialKind);
    this.sound.meet();
    this.onNews?.({ type: 'meet', kind: c.kind as SpecialKind });
  }

  private endMeeting(done: boolean) {
    const kind = this.meeting?.kind as SpecialKind;
    this.meeting = null;
    this.onNews?.({ type: 'met', kind, done });
  }

  /** Small bubbles with the right gesture, until the player knows it, or after a mistake. */
  private showSigns() {
    let n = 0;
    for (const c of this.creatures) {
      const kind = c.kind === 'mini' ? 'jelly' : c.kind;
      if (!special(kind) || !c.onFeet) continue;
      const big = c === this.meeting;
      if (!big && c.hint <= 0 && (c.kind === 'mini' || this.known[kind] > 3)) continue;
      const s = this.signs[n] ??= new THREE.Sprite(signFor(kind));
      if (!s.parent) { s.renderOrder = 12; this.world.scene.add(s); }
      n++;
      s.material = signFor(kind);
      s.visible = true;
      s.position.set(c.pos.x, c.pos.y + c.height * 1.18 + 0.75 + Math.sin(this.clockReal * 4 + c.id) * 0.06, c.pos.z);
      s.scale.setScalar(big ? 1.7 + Math.sin(this.clockReal * 7) * 0.12 : 1.15);
    }
    for (; n < this.signs.length; n++) this.signs[n].visible = false;
  }

  private take(c: Creature, by: string) {
    if (c.enemy) this.tired = 0;
    c.by = by; c.fuse = 0;
    this.fx.dust(c.pos.x, c.pos.z, c.pos.y + 0.1, 5, 0.7);
    this.dropBody(c);
    c.set('held');
    c.frozen = 0; c.hot = false;
    c.showIce();
    c.chain = 0; c.touched.clear();
    c.group.quaternion.identity();
    this.hand.overlay.add(c.group);
    this.held.push(c);
  }

  private heldMotion(real: number) {
    if (!this.held.length || real <= 0) return;
    // Small pendulums hanging from the fingers.
    const right = this.gripV.x, fwd = this.gripV.z, k = Math.min(real, 0.033), n = this.held.length;
    const side = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0), up = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 1);
    this.held.forEach((c, i) => {
      const h = c.held;
      h.swingV += (THREE.MathUtils.clamp(-right * 0.075, -1.3, 1.3) - h.swing) * (130 - i * 6) * k - h.swingV * 8 * k;
      h.tiltV += (THREE.MathUtils.clamp(fwd * 0.05, -0.9, 0.9) - h.tilt) * (130 - i * 6) * k - h.tiltV * 8 * k;
      h.swing += h.swingV * k; h.tilt += h.tiltV * k;
      // A bunch sticks out around the closed hand.
      const a = n > 1 ? -Math.PI / 2 + (i - (n - 1) / 2) * Math.min(0.85, 5.2 / n) : 0, r = n > 1 ? 0.85 + (i % 2) * 0.25 : 0;
      c.group.rotation.set(h.tilt, 0, h.swing + (n > 1 ? (a + Math.PI / 2) * 0.55 : 0));
      this.tmp.set(0, -c.height * (n > 1 ? 0.5 : 0.93), 0).applyEuler(c.group.rotation);
      const want = this.tmp.add(this.grip).addScaledVector(side, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r);
      // Those grabbed from the edge of the circle fly into the hand instead of jumping there.
      c.pos.lerp(want, c.age < 0.16 ? 1 - Math.exp(-real * 26) : 1);
    });
  }

  private throwAll(e: GestureEvent) {
    if (!this.held.length) return;
    // Screen speed to ground speed at this very place on the island.
    const a = this.at(e.x, e.y, CARRY, new THREE.Vector3()), b = this.at(e.x + e.vx * 0.05, e.y + e.vy * 0.05, CARRY, new THREE.Vector3());
    const v = b.sub(a).multiplyScalar(20 * 0.62);
    this.letGo(v.x, v.z);
  }

  private letGo(vx: number, vz: number) {
    const all = this.held, n = all.length;
    this.held = [];
    const ids = all.map((c) => c.id);
    all.forEach((c, i) => {
      // A bunch spreads like a handful of peas, and does not bowl itself over.
      const k = (n > 1 ? 0.85 + Math.random() * 0.35 : 1) / Math.sqrt(c.stats.weight), turn = n > 1 ? (i / (n - 1) - 0.5) * 0.45 : 0;
      const cos = Math.cos(turn), sin = Math.sin(turn);
      if (n > 1) for (const id of ids) c.touched.add(id);
      this.release(c, (vx * cos - vz * sin) * k, (vx * sin + vz * cos) * k);
    });
  }

  private release(c: Creature, vx: number, vz: number) {
    this.world.scene.add(c.group);
    let speed = Math.hypot(vx, vz);
    const soft = speed < 3;
    // People let go while still moving. Inside a ring the wish is clear, whatever the speed.
    if (this.assign(c)) return;
    if (soft) { vx *= 0.3; vz *= 0.3; } else {
      const limit = Math.min(1, 30 / speed);
      vx *= limit; vz *= limit; speed *= limit;
      // Help throws that would stop just short of the water.
      if (c.enemy) {
        const up = 2.4 + speed * 0.32, air = (up + Math.sqrt(up * up + 2 * GRAVITY * Math.max(0, c.pos.y))) / GRAVITY;
        for (let k = 1; k <= 1.4; k += 0.1) {
          if (Math.hypot(c.pos.x + vx * air * k, c.pos.z + vz * air * k) > SHORE + 0.7) { vx *= k; vz *= k; break; }
        }
      }
    }
    // A bomb flies to the thickest crowd in the direction of the throw: the idea matters, not the aim.
    const aim = c.kind === 'bomb' && !soft ? this.crowdAhead(c, vx / speed, vz / speed) : null;
    if (aim) {
      const up = 2.4 + speed * 0.32, air = (up + Math.sqrt(up * up + 2 * GRAVITY * Math.max(0, c.pos.y))) / GRAVITY;
      vx = (aim.pos.x - c.pos.x) / air; vz = (aim.pos.z - c.pos.z) / air;
    }
    speed = Math.hypot(vx, vz);
    c.byPlayer = true;
    c.from = { x: c.pos.x, z: c.pos.z };
    this.launch(c, vx, soft ? 0 : 2.4 + speed * 0.32, vz);
    c.hot = c.enemy && !soft && (this.level('boom') > 0 || c.kind === 'bomb');
    if (soft) this.sound.drop();
    else this.sound.scream(c.enemy, Math.min(1, speed / 24));
  }

  /** The enemy with the most friends around, within a cone in front of the throw. */
  private crowdAhead(c: Creature, dx: number, dz: number) {
    const foes = this.creatures.filter((o) => o !== c && o.enemy && o.onFeet && o.kind !== 'bare' && Math.hypot(o.pos.x, o.pos.z) < SHORE);
    let best: Creature | null = null, top = 0;
    for (const o of foes) {
      const x = o.pos.x - c.pos.x, z = o.pos.z - c.pos.z, d = Math.hypot(x, z) || 0.1, turn = (x * dx + z * dz) / d;
      if (turn < 0.78 || d < 1.5 || d > 15) continue;
      const value = foes.filter((f) => f.pos.distanceTo(o.pos) < BOMB.radius).length * turn * turn;
      if (value > top) { top = value; best = o; }
    }
    return best;
  }

  /** A gentle drop on a job: the tower or a damaged house. */
  private assign(c: Creature): boolean {
    if (c.enemy) return false;
    const { x, z } = c.pos;
    const t = this.towerAt(x, z, 1.25);
    if (t >= 0 && this.guardsAt(t).length < 2) {
      this.post(c, t);
      this.job('On guard!', c, 'guard');
      return true;
    }
    const h = this.brokenHouse(x, z, REPAIR_REACH);
    if (h) {
      const a = Math.atan2(z - h.z, x - h.x), r = h.r + 0.45;
      c.builder = true;
      c.pos.set(h.x + Math.cos(a) * r, 0, h.z + Math.sin(a) * r);
      c.group.rotation.set(0, Math.atan2(h.x - c.pos.x, h.z - c.pos.z), 0);
      c.target = this.world.houses.indexOf(h);
      c.set('repair');
      this.job('Repairing!', c, 'repair');
      return true;
    }
    return false;
  }

  /** Which standing tower is within this distance, or -1. */
  private towerAt(x: number, z: number, within: number) { return TOWERS.findIndex((t, i) => i < this.world.towerCount && Math.hypot(x - t.x, z - t.z) < within); }

  /** The nearest damaged house whose wall is within this distance. */
  private brokenHouse(x: number, z: number, within: number) {
    return this.world.houses.filter((o) => o.hp > 0 && o.hp < o.maxHp).map((h) => ({ h, d: Math.hypot(x - h.x, z - h.z) - h.r }))
      .filter((o) => o.d < within).sort((a, b) => a.d - b.d)[0]?.h;
  }

  private job(text: string, c: Creature, type: 'guard' | 'repair') {
    this.fx.dust(c.pos.x, c.pos.z, c.pos.y + 0.1, 8, 0.8);
    this.sound.good();
    this.popup(text, c, 'info');
    this.onNews?.({ type, enemy: false });
  }

  private slam(e: GestureEvent) {
    if (this.slamReady > 0 || this.held.length || this.mode === 'over' || this.burnt) return;
    const p = this.at(e.x, e.y, HOVER, new THREE.Vector3());
    // A slap at the right moment knocks a meteor away instead of hitting the ground.
    if (this.meteors.slap(p.x, p.z)) return;
    this.slamReady = SLAM.cooldown;
    // Land on the enemy that is almost under the fist.
    const near = this.creatures.filter((c) => c.enemy && c.onFeet).map((c) => ({ c, d: Math.hypot(c.pos.x - p.x, c.pos.z - p.z) })).sort((a, b) => a.d - b.d)[0];
    if (near && near.d < this.reach + 0.5) p.lerp(this.tmp.set(near.c.pos.x, p.y, near.c.pos.z), 0.75);
    this.hand.slam(p, WORTH.slap[this.level('slap')] * Math.sqrt(TIRED.size[Math.min(TIRED.size.length - 1, Math.floor(this.tired + 0.01))]));
    this.slams.push({ x: p.x, z: p.z, t: SLAM_FALL });
  }

  private impact(x: number, z: number) {
    const r = Math.hypot(x, z);
    if (r > SHORE + 0.3) {
      this.fx.splash(x, z, ISLAND.sea, 1.5);
      this.sound.splash(1);
      this.fx.hit(0.5);
      return;
    }
    const y = groundY(x, z), weak = TIRED.size[Math.min(TIRED.size.length - 1, Math.floor(this.tired + 0.01))], wide = WORTH.slap[this.level('slap')] * weak, kill = SLAM.kill * wide, push = Math.max(kill + 0.3, SLAM.push * (1 + (WORTH.slap[this.level('slap')] - 1) * 0.6) * weak);
    // Lessons and the playground never tire.
    if (this.mode === 'night') this.tired = Math.min(TIRED.size.length, this.tired + 1);
    if (weak < 0.8) { this.onPopup?.('TIRED PALM! Grab someone', new THREE.Vector3(x, 1.6, z), 'info'); this.onNews?.({ type: 'tired' }); }
    let hits = 0, bomb: Creature | null = null;
    for (const c of [...this.creatures]) {
      if (!c.onFeet) continue;
      c.by = 'slap';
      const dx = c.pos.x - x, dz = c.pos.z - z, d = Math.hypot(dx, dz);
      if (d < kill + (c.stats.scale - 1) * 0.5) {
        hits += c.enemy ? 1 : 0;
        if (!c.enemy) { c.set('flat'); this.popup('Ouch!', c, 'info'); continue; }
        if (c.kind === 'bomb') { bomb = c; continue; }
        if (c.kind === 'crystal') { this.shatter(c); continue; }
        if (c.kind === 'jelly') { this.split(c, x, z, true); continue; }
        // Rubber: flat for a second, then it pops back.
        if (c.kind === 'mini') { c.set('flat'); c.hint = 4; this.sound.squish(0.5); if (Math.random() < 0.5) this.popup('BOING!', c, 'info'); continue; }
        c.hp -= 1;
        if (c.hp <= 0) this.squash(c);
        else { c.set('stun'); this.popup('Tough one!', c, 'info'); }
      } else if (d < push && c.kind !== 'crystal') {
        const k = 1 - (d - kill) / (push - kill), v = (4 + 7 * k) / c.stats.weight;
        c.byPlayer = true;
        c.from = { x: c.pos.x, z: c.pos.z };
        c.touched.clear(); c.chain = 0;
        this.launch(c, (dx / d) * v, (5 + 3 * k) / c.stats.weight, (dz / d) * v);
      }
    }
    if (bomb) this.ouch(bomb);
    if (this.level('frost')) this.chill(x, z, push);
    this.fx.ring(x, y + 0.08, z, push, 0xfff2cf, 0.42);
    this.fx.ring(x, y + 0.07, z, kill * 1.2, 0xffffff, 0.3);
    this.fx.dust(x, z, y + 0.1, 26, 2.2 * wide);
    this.fx.burst(x, y + 0.1, z, 10, [0x7a5a3a, 0x86bf57], { speed: 5, up: 8, size: 0.12 });
    this.fx.hit(hits ? 0.85 : 0.6, hits ? 70 : 25);
    this.sound.slam(hits);
  }

  /** Frost slap: whoever is still alive around the hand turns into a block of ice. */
  private chill(x: number, z: number, push: number) {
    const l = this.level('frost'), reach = push + WORTH.frostReach[l], y = groundY(x, z);
    let n = 0;
    for (const c of this.creatures) {
      if (!c.enemy || c.state === 'flat' || c.state === 'drown' || c.state === 'held' || Math.hypot(c.pos.x - x, c.pos.z - z) > reach) continue;
      // Those in the air freeze when they land.
      c.frozen = WORTH.frost[l];
      n++;
    }
    if (n) this.sound.freeze();
    this.fx.ring(x, y + 0.1, z, reach, 0x9fe6ff, 0.55);
    this.fx.burst(x, y + 0.3, z, 34, [0xffffff, 0xbdf0ff, 0x7fd0ff], { speed: reach * 1.9, up: 4, size: 0.11, life: 0.8, g: 9 });
  }

  /** Storm shield: a stopped meteor pays back with lightning. */
  private lightning(x: number, z: number) {
    const count = WORTH.storm[this.level('storm')];
    if (!count) return;
    const near = this.creatures.filter((c) => c.enemy && c.onFeet && Math.hypot(c.pos.x, c.pos.z) < SHORE).map((c) => ({ c, d: Math.hypot(c.pos.x - x, c.pos.z - z) })).sort((a, b) => a.d - b.d).slice(0, count);
    if (near.length > 2) this.onNews?.({ type: 'moment', value: 14 + near.length * 5, title: 'THUNDER!', delay: 0.36 });
    // One after another, a moment later than the flash of the meteor itself.
    near.forEach(({ c }, i) => this.zaps.push({ t: 0.16 + i * 0.055, x, z, c }));
  }

  private runZaps(dt: number) {
    for (const q of [...this.zaps]) {
      if ((q.t -= dt) > 0) continue;
      this.zaps.splice(this.zaps.indexOf(q), 1);
      const c = q.c;
      if (!c.onFeet) continue;
      const at = c.pos.clone().setY(c.pos.y + 0.6);
      this.bolts.strike(new THREE.Vector3(q.x, 3.4, q.z), at);
      this.fx.flare(at.x, at.y, at.z, 0.32, 0x3f78d0, 0.2);
      this.fx.burst(at.x, at.y, at.z, 7, [0xbfe0ff, 0x7fb4ff], { speed: 7, up: 5, size: 0.07, life: 0.4, g: 12, glow: true });
      this.sound.zap();
      c.by = 'shield';
      this.hurt(c, 'ZAP!', q.x, q.z);
    }
  }

  /** One hit from lightning or an explosion, whatever it is made of. */
  private hurt(c: Creature, text: string, x: number, z: number) {
    if (c.kind === 'crystal') { this.shatter(c); return; }
    if (c.kind === 'jelly') { this.split(c, x, z, false); return; }
    if (c.kind === 'bomb') { this.blast(c.pos.x, c.pos.z, 1.6, 0.6); this.poof(c, text); return; }
    c.hp -= 1;
    if (c.hp <= 0) this.poof(c, text); else c.set('stun');
  }

  /** Fireball throw: the thrown enemy blows up and takes the others with it. */
  private explode(c: Creature) {
    const l = this.level('boom'), real = c.kind === 'bomb', r = Math.max(WORTH.boom[l], real ? BOMB.radius + l * 0.4 : 0), { x, z } = c.pos, y = Math.max(0, c.pos.y), k = real ? 1 : Math.min(1, 0.55 + l * 0.15);
    c.hot = false;
    let hits = 0;
    this.blast(x, z, r, k + (y > 1 ? 0.1 : 0));
    for (const o of [...this.creatures]) {
      if (o === c || !o.enemy || !o.onFeet) continue;
      const dx = o.pos.x - x, dz = o.pos.z - z, d = Math.hypot(dx, dz) || 0.1;
      if (d > r + (o.stats.scale - 1) * 0.5) continue;
      hits++;
      o.by = c.by;
      if (o.kind === 'brute' && o.hp > 1) { o.hp -= 1; this.throwAway(o, dx / d, dz / d, 7, 6); } else this.hurt(o, 'BOOM!', x, z);
    }
    if (real) {
      if (hits > 1) this.onPopup?.(`KABOOM! ${hits}`, new THREE.Vector3(x, 2.8, z), hits > 4 ? 'epic' : 'big');
      if (hits > 2) this.onNews?.({ type: 'moment', value: 10 + hits * 5, title: `KABOOM! ${hits}`, delay: 0.1 });
      this.beaten('bomb');
    }
    this.poof(c, real ? 'KABOOM!' : 'BOOM!');
  }

  private squash(c: Creature) {
    c.set('flat');
    this.tally.squashed++;
    this.fx.burst(c.pos.x, c.pos.y + 0.2, c.pos.z, 14, [0x9a4fd0, 0xffee70, 0xffffff], { speed: 6, up: 5, size: 0.13 });
    this.reward(c, 'SQUASH!');
    this.onNews?.({ type: 'squash', enemy: true });
  }

  /** Three different gestures shortly after each other pay a bonus: variety beats repetition. */
  private variety(by: string) {
    if (!by) return;
    const now = this.clockReal;
    this.lately = this.lately.filter((o) => now - o.t < 8 && o.by !== by);
    this.lately.push({ by, t: now });
    if (this.lately.length < 3 || now < this.mixReady) return;
    this.mixReady = now + 9;
    this.lately = [];
    this.tally.score += 150;
    this.sound.power();
    this.fx.ring(this.grip.x, 0.15, this.grip.z, 6, 0xffd94a, 0.7);
    this.onPopup?.('DIVINE MIX! +150', new THREE.Vector3(this.grip.x, 2.4, this.grip.z), 'epic');
    this.onNews?.({ type: 'mix' });
    this.onNews?.({ type: 'moment', value: 30, title: 'DIVINE MIX!', delay: 0.2 });
  }

  private reward(c: Creature, text: string, extra = 0) {
    this.variety(c.by);
    this.combo++;
    this.comboUntil = this.time + 1.4;
    this.tally.bestCombo = Math.max(this.tally.bestCombo, this.combo);
    this.tally.score += (POINTS[c.kind] + extra) * this.combo;
    // No praise for what a lost giant swept away.
    if (this.combo === 1 || this.time < this.sorry) this.popup(text, c, 'good');
    else {
      this.sound.combo(this.combo);
      this.popup(['DOUBLE!', 'TRIPLE!', 'QUADRUPLE!', 'GODLIKE!'][Math.min(3, this.combo - 2)], c, 'big', 1.1);
      if (this.combo > 2) this.onNews?.({ type: 'moment', value: Math.min(45, this.combo * 4), title: this.combo > 4 ? `GODLIKE! ${this.combo}` : 'TRIPLE!', delay: 0.06 });
    }
  }

  private popup(text: string, c: Creature, kind: 'good' | 'big' | 'bad' | 'info', up = 0) {
    this.onPopup?.(text, new THREE.Vector3(c.pos.x, Math.max(0, c.pos.y) + 1.5 + up, c.pos.z), kind);
  }

  // ---------------------------------------------------------------- physics

  private launch(c: Creature, vx: number, vy: number, vz: number) {
    this.dropBody(c);
    const k = c.stats.scale, q = c.group.quaternion;
    const mid = this.tmp.set(0, c.height * 0.5, 0).applyQuaternion(q).add(c.pos);
    const body = this.physics.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(mid.x, Math.max(mid.y, c.height * 0.5 + groundY(mid.x, mid.z) + 0.02), mid.z).setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
      .setLinvel(vx, vy, vz).setAngularDamping(0.7).setCcdEnabled(true));
    const spin = Math.hypot(vx, vz) * 0.55;
    // Tumble forward along the throw.
    const n = Math.hypot(vx, vz) || 1;
    body.setAngvel({ x: (vz / n) * spin, y: (Math.random() - 0.5) * 4, z: (-vx / n) * spin }, true);
    this.physics.createCollider(RAPIER.ColliderDesc.capsule(0.22 * k, 0.33 * k).setRestitution(0.42).setFriction(0.8).setDensity(1), body);
    c.body = body;
    c.lastV.set(vx, vy, vz);
    c.set('fly');
  }

  private dropBody(c: Creature) {
    if (c.body) { this.physics.removeRigidBody(c.body); c.body = null; }
  }

  private afterStep() {
    for (const c of [...this.creatures]) {
      if (!c.body || c.state !== 'fly') continue;
      const v = c.body.linvel(), p = c.body.translation();
      const change = Math.hypot(v.x - c.lastV.x, v.y - c.lastV.y + GRAVITY * STEP, v.z - c.lastV.z);
      c.lastV.set(v.x, v.y, v.z);
      if (Math.hypot(p.x, p.z) > SHORE - 0.2 && p.y < ISLAND.sea + 0.15) { this.intoSea(c, p.x, p.z); continue; }
      if (change > 3.5) {
        if (c.hot && c.age > 0.05) { c.pos.set(p.x, p.y - 0.4, p.z); this.explode(c); continue; }
        this.bump(c, change, p);
      }
      if (c.state === 'fly') this.bowl(c, p, v);
    }
  }

  private bump(c: Creature, power: number, p: { x: number; y: number; z: number }) {
    const k = Math.min(1, power / 18);
    this.sound.thud(k);
    this.fx.dust(p.x, p.z, Math.max(0.1, p.y - 0.4), 4 + Math.round(k * 10), 0.6 + k);
    if (k > 0.45) this.fx.hit(k * 0.5, k > 0.75 ? 40 : 0);
    for (const h of this.world.houses) if (h.hp > 0 && Math.hypot(p.x - h.x, p.z - h.z) < h.r + 0.7) { h.shake = Math.max(h.shake, k); if (k > 0.4) this.sound.bonk(); }
    if (c.soft) { this.sound.squish(0.35); return; }
    if (c.enemy && power > 13) {
      c.hp -= 1;
      if (c.hp <= 0) this.poof(c, 'WHAM!');
    }
  }

  /** An enemy that dies on land bursts into confetti. */
  private poof(c: Creature, text: string) {
    const p = c.pos;
    this.fx.burst(p.x, p.y + 0.5, p.z, 26, [0x9a4fd0, 0xffee70, 0xffffff, 0xff7aa8], { speed: 6, up: 7, size: 0.16 });
    this.reward(c, text);
    this.sound.bonk();
    this.onNews?.({ type: 'squash', enemy: true });
    this.remove(c);
  }

  private bowl(c: Creature, p: { x: number; y: number; z: number }, v: { x: number; y: number; z: number }) {
    const speed = Math.hypot(v.x, v.y, v.z);
    if (speed < 5 || !c.byPlayer) return;
    for (const o of this.creatures) {
      if (o === c || !o.onFeet || c.touched.has(o.id)) continue;
      const reach = 0.5 * (c.stats.scale + o.stats.scale);
      if (Math.hypot(o.pos.x - p.x, o.pos.z - p.z) > reach || Math.abs(o.pos.y + o.height / 2 - p.y) > o.height * 0.5 + 0.4) continue;
      if (o.kind === 'crystal' && !c.hot) {
        // Bounces off the hard shell.
        c.touched.add(o.id);
        c.body?.setLinvel({ x: -v.x * 0.35, y: 5, z: -v.z * 0.35 }, true);
        this.refuse(o);
        return;
      }
      if (c.hot && o.enemy) { c.pos.set(p.x, p.y - 0.4, p.z); this.explode(c); return; }
      c.touched.add(o.id); o.touched.clear(); o.touched.add(c.id);
      o.byPlayer = true; o.chain = c.chain + 1; o.from = { x: o.pos.x, z: o.pos.z };
      const k = 0.75 * Math.min(1.3, c.stats.weight / o.stats.weight);
      this.launch(o, v.x * k, 4.5 + speed * 0.12, v.z * k);
      this.fx.stars(o.pos.x, 1, o.pos.z);
      this.fx.hit(0.35, 35);
      this.sound.bonk();
      if (o.enemy && c.enemy) { this.tally.bowled++; this.tally.score += 5; this.popup('STRIKE!', o, 'good'); }
      c.body?.setLinvel({ x: v.x * 0.8, y: Math.max(v.y, 2), z: v.z * 0.8 }, true);
      return;
    }
  }

  private intoSea(c: Creature, x: number, z: number) {
    const power = Math.min(1.5, 0.7 + c.lastV.length() / 30) * Math.sqrt(c.stats.scale);
    this.dropBody(c);
    c.hot = false; c.frozen = 0;
    c.showIce();
    c.pos.set(x, ISLAND.sea - 0.45 * c.stats.scale, z);
    c.group.rotation.set(0, Math.random() * 6, 0);
    this.fx.splash(x, z, ISLAND.sea, power);
    this.sound.splash(Math.min(1, power));
    this.fx.hit(0.28 * power);
    if (c.enemy) {
      const far = Math.round(Math.hypot(x - c.from.x, z - c.from.z) * 2);
      c.set('drown');
      this.tally.splashed++;
      if (c.byPlayer) this.tally.longest = Math.max(this.tally.longest, far);
      this.reward(c, c.kind === 'bomb' ? 'FIZZ...' : far >= 12 ? `SPLASH! ${far} m` : 'SPLASH!', Math.floor(far / 5));
      if (c.byPlayer && (c.soft || special(c.kind))) this.beaten(c.soft ? 'jelly' : c.kind as SpecialKind);
    } else {
      c.set('swim');
      this.popup('Blub!', c, 'info');
    }
    this.onNews?.({ type: 'splash', enemy: c.enemy });
  }

  // ---------------------------------------------------------------- life

  private remove(c: Creature) {
    this.dropBody(c);
    c.group.removeFromParent();
    c.set('gone');
    if (this.held.includes(c)) this.held = this.held.filter((o) => o !== c);
    this.creatures.splice(this.creatures.indexOf(c), 1);
  }

  private wander(c: Creature) {
    const a = Math.random() * 6.28, r = Math.sqrt(Math.random()) * 5.6;
    c.goal = { x: Math.cos(a) * r, z: Math.sin(a) * r + 0.4 };
    c.timer = 2 + Math.random() * 4;
  }

  private walkTo(c: Creature, x: number, z: number, speed: number, dt: number) {
    const dx = x - c.pos.x, dz = z - c.pos.z, d = Math.hypot(dx, dz);
    if (d < 0.05) return d;
    const want = Math.atan2(dx, dz);
    let turn = want - c.heading;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    c.heading += turn * Math.min(1, dt * 7);
    c.pos.x += Math.sin(c.heading) * speed * dt;
    c.pos.z += Math.cos(c.heading) * speed * dt;
    c.group.rotation.set(0, c.heading, 0);
    return d;
  }

  private stand(c: Creature, dt: number) {
    const y = groundY(c.pos.x, c.pos.z);
    c.pos.y += (y - c.pos.y) * Math.min(1, dt * 9);
  }

  private nearestHouse(c: Creature): House | null {
    let best: House | null = null, bd = 1e9;
    for (const h of this.world.houses) {
      if (h.hp <= 0) continue;
      const d = Math.hypot(h.x - c.pos.x, h.z - c.pos.z);
      if (d < bd) { bd = d; best = h; }
    }
    return best;
  }

  /** Sparks on the fuse. In the fingers it burns down, so a bomb cannot be carried around forever. */
  private burnFuse(c: Creature, dt: number) {
    const tip = c.height * 1.32, rush = c.state === 'held' ? c.fuse / BOMB.fuse : c.state === 'attack' ? 1 : 0;
    if (Math.random() < dt * (26 + rush * 60)) this.fx.burst(c.pos.x + 0.1, c.pos.y + tip, c.pos.z, 1, [0xfff2b0, 0xffa030], { speed: 1.4, up: 2.4, size: 0.09 + rush * 0.05, life: 0.35, g: 5, glow: true });
    if (rush > 0.45) c.wobble = Math.max(c.wobble, rush * 0.6);
    if (c.state !== 'held') return;
    c.fuse += dt;
    if (c.fuse < BOMB.fuse) return;
    this.held = this.held.filter((o) => o !== c);
    this.world.scene.add(c.group);
    this.ouch(c);
  }

  private live(c: Creature, dt: number) {
    c.age += dt;
    const passive = this.mode === 'practice';
    if (c.frozen > 0 && c.onFeet) {
      c.frozen = Math.max(0, c.frozen - dt);
      c.showIce();
      this.stand(c, dt);
      if (c.frozen > 0) return;
      this.fx.burst(c.pos.x, 0.6, c.pos.z, 9, [0xffffff, 0xbdf0ff], { speed: 3, up: 3, size: 0.1, life: 0.5 });
    }
    c.hint = Math.max(0, c.hint - dt);
    if (c.kind === 'bomb') { this.burnFuse(c, dt); if (!this.creatures.includes(c)) return; }
    if (c.hot && c.state === 'fly' && Math.random() < dt * 45) this.fx.burst(c.pos.x, c.pos.y + 0.5, c.pos.z, 1, [0xffb347, 0xff6a1f], { speed: 1, up: 1.2, size: 0.17, life: 0.4, g: -2, glow: true });
    switch (c.state) {
      case 'emerge':
      case 'walk': {
        if (c.enemy) {
          if (passive) {
            if (!this.roam) c.group.rotation.y = c.heading;
            else if ((c.timer -= dt) < 0 || this.walkTo(c, c.goal.x, c.goal.z, c.stats.speed * 0.6, dt) < 0.3) this.wander(c);
            this.stand(c, dt);
            break;
          }
          if (this.mode === 'over' && this.housesStanding) { c.set('flee'); break; }
          const h = this.nearestHouse(c);
          if (!h) { this.stand(c, dt); break; }
          const d = this.walkTo(c, h.x, h.z, c.stats.speed * (this.mode === 'night' ? nightSpeed(this.nightNumber) : 1) * (c.scared ? AIM.fear : 1) * (this.level('sand') && Math.hypot(c.pos.x, c.pos.z) > STICKY.from ? WORTH.sand[this.level('sand')] : 1), dt);
          if (d < h.r + 0.42 * c.stats.scale + 0.1) { c.target = this.world.houses.indexOf(h); c.timer = 0.6; c.set('attack'); }
        } else {
          const danger = this.creatures.find((o) => o.enemy && o.onFeet && Math.hypot(o.pos.x - c.pos.x, o.pos.z - c.pos.z) < 2);
          if (danger && !passive) {
            const a = Math.atan2(c.pos.z - danger.pos.z, c.pos.x - danger.pos.x);
            c.goal = { x: THREE.MathUtils.clamp(c.pos.x + Math.cos(a) * 3, -6, 6), z: THREE.MathUtils.clamp(c.pos.z + Math.sin(a) * 3, -6, 6) };
            c.set('flee');
            break;
          }
          // Builders run to the next damaged house by themselves.
          const job = c.builder ? this.brokenHouse(c.pos.x, c.pos.z, 99) : undefined;
          if (job) {
            if (this.walkTo(c, job.x, job.z, 2.4, dt) < job.r + 0.5) { c.target = this.world.houses.indexOf(job); c.timer = 0; c.set('repair'); }
            this.stand(c, dt);
            break;
          }
          c.timer -= dt;
          if (this.walkTo(c, c.goal.x, c.goal.z, c.stats.speed * 0.7, dt) < 0.3 || c.timer < 0) this.wander(c);
        }
        this.stand(c, dt);
        break;
      }
      case 'attack': {
        const h = this.world.houses[c.target];
        if (!h || h.hp <= 0 || this.mode === 'over') { c.set('walk'); break; }
        c.group.rotation.y = c.heading = Math.atan2(h.x - c.pos.x, h.z - c.pos.z);
        c.timer -= dt;
        if (c.kind === 'bomb') {
          if (c.age < BOMB.atHouse) break;
          this.hurtHouse(h, c.stats.hit * (this.mode === 'night' ? Math.min(2, nightHit(this.nightNumber)) : 1));
          this.blast(c.pos.x, c.pos.z, BOMB.radius, 1);
          this.remove(c);
          return;
        }
        if (c.timer <= 0) { c.timer += 0.89; this.hurtHouse(h, c.stats.hit * (this.mode === 'night' ? nightHit(this.nightNumber) : 1)); }
        break;
      }
      case 'flee': {
        if (c.enemy) {
          const r = Math.hypot(c.pos.x, c.pos.z) || 1;
          this.walkTo(c, (c.pos.x / r) * 20, (c.pos.z / r) * 20, 4.2, dt);
          c.pos.y = groundY(c.pos.x, c.pos.z);
          if (r > SHORE + 1.4) { this.fx.splash(c.pos.x, c.pos.z, ISLAND.sea, 0.6); this.remove(c); return; }
        } else {
          if (this.walkTo(c, c.goal.x, c.goal.z, 2.6, dt) < 0.3 || c.age > 1.6) { c.set('walk'); this.wander(c); }
          this.stand(c, dt);
        }
        break;
      }
      case 'fly': {
        if (!c.body) break;
        const p = c.body.translation(), q = c.body.rotation(), v = c.lastV;
        c.group.quaternion.set(q.x, q.y, q.z, q.w);
        this.tmp.set(0, -c.height * 0.5, 0).applyQuaternion(c.group.quaternion);
        c.pos.set(p.x + this.tmp.x, p.y + this.tmp.y, p.z + this.tmp.z);
        if (!c.enemy && c.age > 0.1 && this.towerAt(p.x, p.z, 0.8) >= 0 && p.y > 1.9 && p.y < 3.4 && v.y < 0 && this.assign(c)) { this.dropBody(c); break; }
        if ((c.age > 0.35 && v.length() < 1.1) || c.age > 5) {
          this.dropBody(c);
          c.pos.set(p.x, groundY(p.x, p.z), p.z);
          c.group.rotation.set(0, (c.heading = Math.atan2(v.x || 1, v.z || 1)), 0);
          // A gentle drop does not hurt.
          if (c.age < 0.9 && c.touched.size === 0 && Math.hypot(p.x - c.from.x, p.z - c.from.z) < 1) c.set('walk');
          else { c.set('stun'); this.fx.stars(p.x, 1.1, p.z); }
          // A villager thrown at a damaged house understands the hint.
          if (!c.enemy && !c.builder && c.byPlayer && this.brokenHouse(p.x, p.z, REPAIR_REACH + 1.5)) { c.builder = true; this.popup('Builder!', c, 'info'); }
        }
        break;
      }
      case 'stun':
        this.stand(c, dt);
        if (Math.random() < dt * 3 && c.age < 1) this.fx.stars(c.pos.x, c.pos.y + 0.7, c.pos.z);
        if (c.age > 1.4) { c.set('walk'); if (!c.enemy) this.wander(c); }
        break;
      case 'flat':
        if (c.kind === 'mini') {
          if (c.age > 0.7) { c.byPlayer = false; this.launch(c, 0, 5.5, 0); this.sound.squish(0.4); }
        } else if (c.enemy) {
          if (c.age > 1.1) c.pos.y -= dt * 0.25;
          if (c.age > 1.6) { this.remove(c); return; }
        } else if (c.age > 1) {
          // Villagers pop back up like rubber.
          c.touched.clear(); c.byPlayer = false;
          c.group.rotation.set(0, c.heading, 0);
          this.launch(c, 0, 6.5, 0);
          this.sound.grab(false);
        }
        break;
      case 'drown':
        c.group.rotation.y += dt * 5;
        c.pos.y = ISLAND.sea - 0.45 * c.stats.scale + Math.sin(c.age * 13) * 0.08 - Math.max(0, c.age - 0.8) * 1.5;
        if (Math.random() < dt * 14) this.fx.burst(c.pos.x, ISLAND.sea, c.pos.z, 1, 0xffffff, { speed: 0.9, up: 2.4, size: 0.1, life: 0.4 });
        if (c.age > 1.7) { this.fx.ring(c.pos.x, ISLAND.sea + 0.04, c.pos.z, 1, 0xffffff, 0.6); this.remove(c); return; }
        break;
      case 'swim': {
        this.walkTo(c, 0, 0, 1.9, dt);
        c.pos.y = Math.max(ISLAND.sea - 0.5 + Math.sin(c.age * 7) * 0.06, groundY(c.pos.x, c.pos.z));
        if (Math.random() < dt * 9) this.fx.burst(c.pos.x, ISLAND.sea, c.pos.z, 1, 0xffffff, { speed: 0.8, up: 2, size: 0.09, life: 0.35 });
        if (Math.hypot(c.pos.x, c.pos.z) < 9.4) { this.fx.burst(c.pos.x, 0.6, c.pos.z, 9, 0xbfe9ff, { speed: 3, up: 3, size: 0.08 }); c.set('walk'); this.wander(c); }
        break;
      }
      case 'repair': {
        const h = this.world.houses[c.target];
        if (!h || h.hp <= 0 || h.hp >= h.maxHp) { if (h && h.hp > 0) this.popup('Good as new!', c, 'info'); c.set('walk'); this.wander(c); break; }
        h.hp = Math.min(h.maxHp, h.hp + WORTH.repair[this.level('builders')] * dt);
        c.timer -= dt;
        if (c.timer <= 0) { c.timer = 0.385; this.sound.hammer(); this.fx.burst(c.pos.x + Math.sin(c.group.rotation.y) * 0.5, 0.8, c.pos.z + Math.cos(c.group.rotation.y) * 0.5, 2, 0xffe066, { speed: 1.5, up: 2, size: 0.06, life: 0.3 }); }
        break;
      }
      case 'guard': {
        // Rocks do nothing to the special ones: those are left to the hand.
        const foe = this.creatures.filter((o) => o.enemy && !special(o.kind) && o.kind !== 'bare' && ['walk', 'attack'].includes(o.state) && Math.hypot(o.pos.x, o.pos.z) < SHORE)
          .map((o) => ({ o, d: Math.hypot(o.pos.x - c.pos.x, o.pos.z - c.pos.z) })).sort((a, b) => a.d - b.d)[0];
        c.timer -= dt;
        if (foe && (!passive || this.roam)) {
          c.group.rotation.y = Math.atan2(foe.o.pos.x - c.pos.x, foe.o.pos.z - c.pos.z);
          if (c.timer <= 0) { c.timer = WORTH.throwEvery[this.level('watch')]; this.throwRock(c, foe.o); }
        } else c.timer = Math.max(c.timer, 0.36);
        break;
      }
    }
    if (c.state !== 'gone') c.animate(dt, this.time);
  }

  private hurtHouse(h: House, dmg: number) {
    h.hp = Math.max(0, h.hp - dmg);
    h.shake = Math.min(1, h.shake + 0.5);
    this.sound.houseHit();
    this.fx.burst(h.x, 0.9, h.z + 0.3, 3, [0xf6e7cb, 0x8a5a3a], { speed: 4, up: 4, size: 0.1 });
    if (h.hp > 0) return;
    h.standing.visible = false; h.rubble.visible = true;
    this.houseBodies[this.world.houses.indexOf(h)].setEnabled(false);
    this.fx.dust(h.x, h.z, 0.6, 40, 2);
    this.fx.burst(h.x, 1, h.z, 24, [0xd9573f, 0xf6e7cb, 0x8a5a3a], { speed: 6, up: 8, size: 0.2 });
    this.fx.hit(0.9, 60);
    this.sound.collapse();
    this.onPopup?.('House lost!', new THREE.Vector3(h.x, 2.4, h.z), 'bad');
    this.onNews?.({ type: 'houseLost', left: this.housesStanding });
  }

  /** Walkers do not stand inside each other or inside houses. */
  private crowd() {
    const w = this.creatures.filter((c) => ['walk', 'attack', 'flee', 'stun'].includes(c.state));
    for (let i = 0; i < w.length; i++) {
      const a = w[i];
      for (let j = i + 1; j < w.length; j++) {
        const b = w[j], dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, d = Math.hypot(dx, dz) || 0.01, min = 0.36 * (a.stats.scale + b.stats.scale);
        if (d >= min) continue;
        const k = ((min - d) / d) * 0.25;
        a.pos.x -= dx * k; a.pos.z -= dz * k; b.pos.x += dx * k; b.pos.z += dz * k;
      }
      for (const h of [...this.world.houses, ...TOWERS.slice(0, this.world.towerCount).map((t) => ({ ...t, hp: 1 }))]) {
        if (h.hp <= 0) continue;
        const dx = a.pos.x - h.x, dz = a.pos.z - h.z, d = Math.hypot(dx, dz) || 0.01, min = h.r + 0.3 * a.stats.scale;
        if (d >= min) continue;
        // Slide around the wall instead of pushing against it.
        const k = (min - d) / d, side = a.enemy ? 0 : 0.6;
        a.pos.x += dx * k - dz * k * side; a.pos.z += dz * k + dx * k * side;
      }
    }
  }

  private throwRock(c: Creature, target: Creature) {
    const mesh = new THREE.Mesh(this.rockGeo, this.rockMat);
    mesh.castShadow = true;
    this.world.scene.add(mesh);
    this.rocks.push({ mesh, from: new THREE.Vector3(c.pos.x, c.pos.y + 1, c.pos.z), target, age: 0 });
    this.sound.arrow();
  }

  private moveRocks(dt: number) {
    for (const r of [...this.rocks]) {
      r.age += dt;
      const k = Math.min(1, r.age / 0.55), t = r.target.pos;
      r.mesh.position.set(r.from.x + (t.x - r.from.x) * k, r.from.y + (t.y + 0.7 - r.from.y) * k + Math.sin(k * Math.PI) * 1.6, r.from.z + (t.z - r.from.z) * k);
      r.mesh.rotation.x += dt * 12;
      if (k < 1) continue;
      this.world.scene.remove(r.mesh);
      this.rocks.splice(this.rocks.indexOf(r), 1);
      const c = r.target;
      if (!c.onFeet) continue;
      this.fx.stars(c.pos.x, 1, c.pos.z);
      this.sound.bonk();
      c.hp -= WORTH.rock[this.level('watch')];
      if (c.hp <= 0) this.poof(c, 'BONK!');
      else c.set('stun');
    }
  }
}
