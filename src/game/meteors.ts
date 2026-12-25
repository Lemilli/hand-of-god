import * as THREE from 'three';
import type { Sound } from './audio.ts';
import type { Fx } from './fx.ts';
import type { PushEvent } from '../input/push.ts';
import { FIGHT, GiantFight } from './giantFight.ts';
import { Arc, Beam, Cracks, HandSpots, MeteorBody, Scorches, ShieldDome, TargetMark } from './meteorArt.ts';

export type MeteorKind = 'small' | 'giant';
export const METEOR = {
  small: { size: 0.85, zone: 2.5, warn: 4.4, fly: 2.3, block: 2.35 },
  giant: { size: 2.7, zone: 5.2, warn: 7.5, fly: 3.4, block: 4.1 },
  /** How far from the target a palm still covers it. */
  cover: { small: 2.7, giant: 4.2 },
};

export interface Meteor {
  kind: MeteorKind; x: number; z: number; t: number; state: 'fall' | 'held' | 'flung';
  body: MeteorBody; mark: TargetMark; pos: THREE.Vector3; dir: THREE.Vector3; from: THREE.Vector3;
  /** Giant only, from the moment it touches the shield. */
  fight: GiantFight | null;
  /** Seconds since a slap met it. */
  parry: number;
  v: THREE.Vector3; covered: boolean; trail: number; whistled: boolean; harmless: boolean;
}

export interface MeteorHooks {
  hit(m: Meteor, radius: number): void;
  blocked(m: Meteor, perfect: boolean): void;
  flung(m: Meteor, best: boolean): void;
  /** Something to tell the player during the fight. */
  fight(what: 'catch' | 'push' | 'perfect' | 'weak' | 'join' | 'final'): void;
}

const FIRE = [0xfff2b0, 0xffb347, 0xff6a1f, 0xff3a12];

/** Falling stars, the palms that stop them and everything that glows around that. */
export class Meteors {
  list: Meteor[] = [];
  /** Extra brightness of the whole picture, for flashes. */
  flash = 0;
  /** The shield stays for a moment after the hit, to show the ripples. */
  private linger = 0;
  private domes: ShieldDome[];
  private arc: Arc;
  private scorch: Scorches;
  private cracks: Cracks;
  private beam: Beam;
  /** 0..1, wind-up of the hands, set by the game every frame. */
  charge = 0;
  /** 0..1, everything but the giant and the hands goes dark. */
  dark = 0;
  /** 0..1, night turns into day for a moment. */
  blaze = 0;
  /** With a camera the giant takes both hands. A mouse or a finger counts as both. */
  needTwo = false;
  /** A camera player with one free hand: a phone is in the other one. */
  oneHand = false;
  /** Which places at the giant have a palm: left, right. */
  taken = [false, false];
  private spots: HandSpots;
  /** -1..1, the giant sinks towards the side without a hand. */
  private lean = 0;
  private alarm = 0;
  private perfects = 0;
  private lastTwo = false;
  private light = new THREE.PointLight(0xff8a3c, 0, 26, 1.6);
  private seed = 1;
  private at = [new THREE.Vector3(), new THREE.Vector3()];
  private tmp = new THREE.Vector3();

  private scene: THREE.Scene;
  private fx: Fx;
  private sound: Sound;
  private hooks: MeteorHooks;

  constructor(scene: THREE.Scene, fx: Fx, sound: Sound, hooks: MeteorHooks) {
    this.scene = scene; this.fx = fx; this.sound = sound; this.hooks = hooks;
    this.domes = [new ShieldDome(scene), new ShieldDome(scene)];
    this.arc = new Arc(scene);
    this.scorch = new Scorches(scene);
    this.cracks = new Cracks(scene);
    this.beam = new Beam(scene);
    this.spots = new HandSpots(scene);
    scene.add(this.light);
  }

  get giant() { return this.list.find((m) => m.kind === 'giant' && m.state !== 'flung') ?? null; }
  get falling() { return this.list.some((m) => m.state !== 'flung'); }

  spawn(kind: MeteorKind, x: number, z: number, harmless = false) {
    const spec = METEOR[kind], body = new MeteorBody(++this.seed), mark = new TargetMark(), side = Math.random() < 0.5 ? -1 : 1;
    // Out of the sky behind the island, so the flight crosses the whole screen.
    const from = new THREE.Vector3(x + side * (9 + Math.random() * 6), 25, z - 17), to = new THREE.Vector3(x, 0, z);
    body.group.scale.setScalar(spec.size);
    body.group.visible = false;
    mark.mesh.position.set(x, 0.07, z);
    mark.mesh.scale.setScalar(spec.zone);
    this.scene.add(body.group, mark.mesh);
    const m: Meteor = { kind, x, z, t: 0, state: 'fall', body, mark, pos: from.clone(), dir: to.clone().sub(from).normalize(), from, fight: null, parry: 9, v: new THREE.Vector3(), covered: false, trail: 0, whistled: false, harmless };
    body.aim(m.dir);
    this.list.push(m);
    this.sound.meteorWarn(kind === 'giant');
    return m;
  }

  clear() {
    for (const m of [...this.list]) this.drop(m);
    this.scorch.clear();
    this.sound.struggle(-1);
    this.sound.windUp(0);
    this.flash = this.dark = this.blaze = this.charge = 0;
  }

  private drop(m: Meteor) {
    this.scene.remove(m.body.group, m.mark.mesh);
    m.body.dispose();
    this.list.splice(this.list.indexOf(m), 1);
  }

  /** The nearest threat this palm could cover. */
  threat(x: number, z: number, slack = 1): Meteor | null {
    return this.list.filter((m) => m.state !== 'flung').map((m) => ({ m, d: Math.hypot(m.x - x, m.z - z) / (METEOR.cover[m.kind] * slack) }))
      .filter((o) => o.d < 1).sort((a, b) => a.d - b.d)[0]?.m ?? null;
  }

  /**
   * Which palms hold this meteor. Two real hands are a foot apart, which is half the island, so for a
   * giant it is enough that it is somewhere between them.
   */
  private covering(m: Meteor, palms: { x: number; z: number }[]) {
    // Once caught, any open palm holds it: the camera moves in and hands pump, so their spots drift.
    if (m.state === 'held') return palms;
    const reach = METEOR.cover[m.kind], near = (x: number, z: number, k = 1) => Math.hypot(x - m.x, z - m.z) < reach * k;
    if (m.kind !== 'giant') return palms.filter((p) => near(p.x, p.z));
    // A hand around its glowing place counts too: the giant asks for two hands and strength, not for aim.
    const seated = (p: { x: number; z: number }) => near(p.x, p.z) || (this.needTwo && [-1, 1].some((k) => Math.hypot(p.x - m.x - k * 2.8, p.z - m.z - 0.5) < reach));
    if (palms.length < 2) return palms.filter(seated);
    const [a, b] = palms;
    return near((a.x + b.x) / 2, (a.z + b.z) / 2, 1.2) || seated(a) || seated(b) ? palms : [];
  }

  /** Finds out which hand is where, and rings a note when a place is taken. */
  private seat(m: Meteor | null, palms: { x: number; z: number }[]) {
    const was = this.taken, now = [false, false];
    if (m && palms.length > 1) now[0] = now[1] = true;
    // One hand near the middle keeps the side it had.
    else if (m && palms.length) { const d = palms[0].x - m.x, left = Math.abs(d) < 1 && was[0] !== was[1] ? was[0] : d < 0; now[left ? 0 : 1] = true; }
    const count = (v: boolean[]) => Number(v[0]) + Number(v[1]);
    if (this.needTwo && m?.state === 'fall' && count(now) > count(was)) this.sound.seat(count(now));
    this.taken = now;
  }

  /** A slap right at the meteor knocks it away. True when the slap was meant for a meteor. */
  slap(x: number, z: number): boolean {
    const m = this.threat(x, z, 1.25);
    if (!m) return false;
    const spec = METEOR[m.kind];
    // During the fight pushes are felt by their own sensor.
    if (m.state === 'held') return true;
    if (spec.warn - m.t > 1.6) return false;
    m.parry = 0;
    return true;
  }

  /** The hands pushed. Only means something while the giant is on the shield. */
  shove(p: PushEvent) {
    const m = this.giant, f = m?.state === 'held' ? m.fight : null;
    if (!m || !f) return;
    const what = f.push(p);
    if (!what) return;
    this.lastTwo = !f.half;
    if (what === 'won') { this.launch(m); return; }
    if (what === 'weak') {
      // A dull thump: it hardly moves.
      this.sound.tooHeavy();
      this.fx.hit(0.35, 30);
      this.fx.ring(m.x, 0.12, m.z, 4, 0xff7a4a, 0.4);
      this.domes.forEach((d) => { if (d.power > 0.2) d.strike(this.tmp.copy(m.pos).setY(METEOR.giant.block)); });
      this.hooks.fight('weak');
      return;
    }
    const perfect = what === 'perfect', k = Math.min(1, 0.45 + f.level * 0.2 + (perfect ? 0.25 : 0)), y = METEOR.giant.block;
    if (perfect) this.perfects++;
    this.sound.shove(f.level, perfect);
    this.fx.hit(0.55 + k * 0.4, perfect ? 110 : 60);
    this.flash = Math.max(this.flash, 0.08 + k * 0.16);
    this.linger = 0.6;
    this.domes.forEach((d) => { if (d.power > 0.2) d.strike(this.tmp.copy(m.pos).setY(y)); });
    const color = [0x8fe2ff, 0xffd061, 0xfff6dc][f.level];
    for (const [r, life] of [[7 + f.level * 2, 0.55], [4.5 + f.level * 1.5, 0.4], [11 + f.level * 2, 0.75]]) this.fx.ring(m.x, 0.12 + life * 0.1, m.z, r, color, life);
    this.fx.flare(m.x, y - 0.4, m.z, 1.5 + f.level * 0.45, color, 0.24);
    this.fx.burst(m.x, y - 0.6, m.z, 30 + f.level * 14, [color, 0xffffff, 0xffb347], { speed: 12 + f.level * 3, up: 6, size: 0.17, life: 0.7, g: 14, glow: true });
    this.hooks.fight(perfect ? 'perfect' : 'push');
  }

  /**
   * @param palms ground points under open palms, one or two
   * @param real seconds without slow motion, for the shield itself
   */
  update(dt: number, real: number, palms: { x: number; z: number }[], camera: THREE.Camera) {
    this.flash = Math.max(0, this.flash - real * 2.6);
    this.linger = Math.max(0, this.linger - real);
    const danger = this.falling || this.linger > 0;
    let glow = 0;
    for (const m of [...this.list]) {
      const spec = METEOR[m.kind];
      m.t += m.state === 'held' ? 0 : dt;
      m.parry += real;
      const cover = this.covering(m, palms);
      m.covered = cover.length > 0;
      const left = spec.warn - m.t;

      if (m.state === 'fall') {
        m.mark.update(dt, Math.min(1, m.t / spec.warn), m.covered && !(m.kind === 'giant' && this.needTwo && palms.length < 2), Math.min(1, m.t * 4));
        if (left < spec.fly) {
          if (!m.whistled) { m.whistled = true; this.sound.meteorFall(spec.fly, m.kind === 'giant'); }
          const k = 1 - Math.max(0, left) / spec.fly;
          m.body.group.visible = true;
          m.pos.lerpVectors(m.from, this.tmp.set(m.x, 0, m.z), k ** 1.25);
          this.trail(m, dt, spec.size);
          glow = Math.max(glow, k);
          this.light.position.set(m.pos.x, m.pos.y + 0.5, m.pos.z + spec.size * 1.6);
          if (m.kind === 'giant') this.fx.shake = Math.max(this.fx.shake, 0.18 + k * 0.3);
          if (m.pos.y < spec.block + spec.size * 0.6 && m.covered) this.meet(m);
          else if (left <= 0) { this.crash(m); continue; }
        }
      } else if (m.state === 'held') {
        this.wrestle(m, real, cover);
        glow = m.fight?.stage === 'final' ? 0.55 : 0.8;
        this.light.position.set(m.pos.x, m.pos.y - 0.6, m.pos.z + spec.size * 1.5);
      } else {
        m.v.y -= dt * 4;
        m.pos.addScaledVector(m.v, dt);
        this.trail(m, dt, spec.size);
        m.body.aim(this.tmp.copy(m.v).normalize());
        m.mark.update(dt, 1, true, Math.max(0, 1 - m.t * 3));
        if (m.kind === 'giant') m.body.group.scale.setScalar(spec.size * Math.max(0.12, 1 - m.t * 0.85));
        if (m.t > 1.15) { this.firework(m); continue; }
      }
      m.body.group.position.copy(m.pos);
      m.body.update(real, m.kind === 'giant' ? (m.fight?.stage === 'final' ? 0.34 : m.state === 'held' ? 0.5 : 0.62) : 1);
    }
    this.light.intensity += (glow * 85 - this.light.intensity) * Math.min(1, real * 12);

    // Domes appear only while something is falling: an open hand is the normal resting hand.
    const giant = this.giant, held = giant ? this.covering(giant, palms) : [];
    this.seat(giant, held);
    const alone = this.needTwo && !!giant && (giant.fight ? giant.fight.half : held.length < 2);
    if (this.oneHand) this.spots.update(real, giant?.state === 'fall', giant?.x ?? 0, giant?.z ?? 0, [false, held.length > 0], giant?.state === 'fall' && !held.length, camera, true);
    else this.spots.update(real, this.needTwo && !!giant && (giant.state === 'fall' || alone), giant?.x ?? 0, giant?.z ?? 0, this.taken, this.taken[0] !== this.taken[1], camera);
    this.domes.forEach((d, i) => {
      const p = palms[i], under = p && giant && held.includes(p) ? giant : null;
      if (under) {
        // The dome slides from the palm to its side of the giant.
        const dx = p.x - under.x, dz = p.z - under.z, k = Math.min(1, 2.6 / (Math.hypot(dx, dz) || 1));
        this.at[i].lerp(this.tmp.set(under.x + dx * k, 0, under.z + dz * k), Math.min(1, real * 14));
      } else if (p) this.at[i].set(p.x, 0, p.z);
      const near = under ?? (p ? this.threat(p.x, p.z) : null);
      d.set(p && danger ? (near || this.linger ? 1 : 0.42) : 0, !!near || this.linger > 0, near?.kind === 'giant' ? (alone ? 2.5 : 3.5) : 2.6);
      const f = near?.state === 'held' ? near.fight : null;
      d.fight(near?.kind === 'giant' && alone ? 1 : f?.danger ?? 0, f ? f.level : 0, f ? this.charge : 0);
      d.update(real, this.at[i].x, this.at[i].z);
    });
    const both = held.length > 1;
    this.arc.update(real, both && giant?.fight?.stage !== 'final', this.tmp.copy(this.at[0]).setY(2.4), this.at[1].clone().setY(2.4), camera);
    this.sound.shieldHum(danger && palms.length ? (palms.some((p) => this.threat(p.x, p.z)) ? 1 : 0.35) : 0);
    this.scorch.update(dt);
    const f = giant?.state === 'held' ? giant.fight : null;
    this.cracks.update(real, giant?.x ?? 0, giant?.z ?? 0, 6.4, !!f, f ? Math.max(f.danger, f.level / 3) : 0);
    this.beam.update(real);
    this.dark += ((f?.stage === 'final' ? 1 : 0) - this.dark) * Math.min(1, real * (f?.stage === 'final' ? 4 : 14));
    this.blaze = Math.max(0, this.blaze - real / 2.6);
    this.sound.windUp(f ? this.charge * (f.stage === 'final' ? 1 : 0.7) : 0);
  }

  get fight() { const m = this.giant; return m?.state === 'held' ? m.fight : null; }
  get perfectPushes() { return this.perfects; }

  private trail(m: Meteor, dt: number, size: number) {
    m.trail += dt * (m.kind === 'giant' ? 90 : 55);
    while (m.trail > 1) {
      m.trail--;
      const j = () => (Math.random() - 0.5) * size * 1.5, p = m.pos;
      if (Math.random() < 0.6) this.fx.burst(p.x + j(), p.y + j(), p.z + j(), 1, FIRE, { speed: 1.2, up: 1.5, size: 0.1 * size + 0.05, life: 0.55, g: -2, drag: 1.5, glow: true });
      else this.fx.burst(p.x + j(), p.y + j(), p.z + j(), 1, [0x4a4048, 0x2f2a30], { speed: 0.8, up: 1, size: 0.3 * size + 0.1, life: 1.3, g: -1, drag: 1 });
    }
  }

  /** The meteor touches the shield. */
  private meet(m: Meteor) {
    this.domes.forEach((d) => { if (d.power > 0.2) d.strike(m.pos); });
    if (m.kind === 'giant') {
      m.state = 'held';
      m.fight = new GiantFight(this.needTwo ? 2 : 1);
      m.fight.half = this.needTwo && !(this.taken[0] && this.taken[1]);
      this.lean = this.alarm = 0;
      this.perfects = 0;
      this.hooks.fight('catch');
      this.sound.shieldHit(1);
      this.fx.hit(1, 120);
      this.flash = 0.45;
      this.fx.ring(m.x, 0.2, m.z, 9, 0xffd27a, 0.7);
      return;
    }
    this.linger = 0.7;
    const perfect = m.parry < 0.55, p = m.pos;
    this.fx.flare(p.x, p.y, p.z, perfect ? 1.9 : 1.4, 0xfff0c0, 0.3);
    this.fx.flare(p.x, p.y, p.z, perfect ? 3.4 : 2.6, 0xc0480c, 0.5);
    this.sound.shieldHit(perfect ? 1 : 0.7);
    this.flash = perfect ? 0.5 : 0.25;
    this.fx.hit(perfect ? 0.9 : 0.65, perfect ? 130 : 60);
    this.fx.burst(p.x, p.y, p.z, perfect ? 90 : 64, FIRE, { speed: 13, up: 10, size: 0.2, life: 0.8, g: 13, glow: true });
    this.fx.burst(p.x, p.y, p.z, 14, [0x3a2f33, 0x5b4a48], { speed: 11, up: 9, size: 0.24, life: 1, g: 18 });
    this.fx.ring(m.x, 0.15, m.z, 5.5, 0x9fe4ff, 0.55);
    this.hooks.blocked(m, perfect);
    if (perfect) this.fling(m, false);
    else this.drop(m);
  }

  private wrestle(m: Meteor, real: number, palms: { x: number; z: number }[]) {
    const f = m.fight!, y = METEOR.giant.block;
    for (const n of f.update(real, palms.length)) {
      if (n === 'land') {
        this.domes.forEach((d) => { if (d.power > 0.2) d.strike(this.tmp.copy(m.pos).setY(y)); });
        this.sound.giantLand();
        this.fx.hit(0.7, 35);
        this.fx.ring(m.x, 0.1, m.z, 6, 0xffa050, 0.4);
        this.fx.dust(m.x, m.z, 0.2, 16, 2.4);
      } else if (n === 'join') {
        // The second hand closes the shield.
        this.sound.join();
        this.flash = Math.max(this.flash, 0.3);
        this.linger = 0.5;
        this.fx.hit(0.6, 70);
        for (const r of [6, 10]) this.fx.ring(m.x, 0.15, m.z, r, 0xffd061, r / 14);
        this.fx.burst(m.x, y - 0.6, m.z, 40, [0xffd061, 0xffffff], { speed: 11, up: 5, size: 0.16, life: 0.6, g: 12, glow: true });
        this.domes.forEach((d) => d.strike(this.tmp.copy(m.pos).setY(y)));
        this.hooks.fight('join');
      } else if (n === 'final') { this.sound.struggle(-1); this.sound.finale(); this.hooks.fight('final'); }
      else if (n === 'won') { this.launch(m); return; }
      else if (n === 'lost') { this.sound.struggle(-1); this.crash(m); return; }
    }
    const last = f.stage === 'final', press = 1 - Math.min(1, f.h / 1.2);
    // It trembles harder the closer the shield is to breaking. In the finale it just hangs there.
    const shiver = last ? 0.02 : (0.05 + f.danger * 0.14) * (0.3 + press * 0.7), j = () => (Math.random() - 0.5) * shiver;
    // One hand holds one side, the other side sinks and burns through.
    const open = f.half && !last ? (this.taken[0] ? 1 : -1) : 0;
    this.lean += (open - this.lean) * Math.min(1, real * 5);
    if (open) {
      if ((this.alarm -= real) <= 0) { this.alarm = 0.75; this.sound.alarm(); }
      for (let i = 0; i < 2; i++) this.fx.burst(m.x + open * (1.8 + Math.random() * 1.8), 3 - Math.random(), m.z + (Math.random() - 0.3) * 2.4, 1, FIRE, { speed: 1.5, up: -7, size: 0.2, life: 0.45, g: 9, glow: true });
    }
    m.pos.set(m.x + this.lean * 1.1 + j(), y + 0.75 - Math.abs(this.lean) * 0.75 + f.h - f.danger * 0.9 * press + (last ? Math.sin(f.t * 2.2) * 0.12 : 0) + j(), m.z + j());
    this.fx.shake = Math.max(this.fx.shake, last ? 0.08 : (0.2 + f.danger * 0.28) * press);
    if (!last) this.sound.struggle(Math.min(1, f.power / FIGHT.need));
    m.mark.update(real, f.danger, palms.length > 0 && !f.half && f.danger < 0.7, last ? 0.25 : 1);
    if (press > 0.6 && !last && Math.random() < 0.7) for (let i = 0; i < 1; i++) {
      const a = Math.random() * 6.28, r = 1.4 + Math.random() * 1.6;
      this.fx.burst(m.x + Math.cos(a) * r, y - 0.6, m.z + Math.sin(a) * r, 1, f.level > 0 ? [0xfff4c9, 0xffd061] : FIRE, { speed: 5, up: 1.5, size: 0.13, life: 0.55, g: 12, glow: true });
    }
    this.gather(m, palms);
  }

  /** Light streams from all around into the palms while the hands are pulled back. */
  private gather(m: Meteor, palms: { x: number; z: number }[]) {
    if (this.charge < 0.12) return;
    const k = this.charge, last = m.fight!.stage === 'final';
    for (const p of palms.length ? palms : [m]) {
      for (let i = 0; i < 2; i++) {
        if (Math.random() > k) continue;
        const a = Math.random() * 6.28, r = 2.5 + Math.random() * 3.5, life = 0.34;
        this.fx.stream(p.x + Math.cos(a) * r, 1 + Math.random() * 3, p.z + Math.sin(a) * r, p.x, 2, p.z, last ? 0xfff0c8 : 0xffd98a, 0.11 + k * 0.08, life);
      }
      if (Math.random() < 0.5) this.fx.flare(p.x, 2, p.z, 0.3 + k * (last ? 0.6 : 0.5), last ? 0x8a7a58 : 0x8a5a18, 0.08);
    }
  }

  /** The last push: up, out of the sky, and the night turns into day. */
  private launch(m: Meteor) {
    const y = METEOR.giant.block, best = this.lastTwo && !m.fight!.tired;
    this.sound.struggle(-1);
    this.sound.windUp(0);
    this.sound.giantWin();
    this.flash = 1;
    this.blaze = 1;
    this.linger = 1.1;
    this.beam.fire(m.x, m.z);
    this.fx.hit(1, 170);
    this.fx.flare(m.x, y, m.z, 4.5, 0xfff0c0, 0.5);
    this.fx.flare(m.x, y, m.z, 8, 0xb8540c, 0.9);
    for (const [r, c, life] of [[15, 0xffe6a0, 1], [11, 0xffffff, 0.7], [7, 0xffb050, 0.5]]) this.fx.ring(m.x, 0.15 + life * 0.1, m.z, r, c, life);
    this.fx.burst(m.x, y, m.z, 150, FIRE, { speed: 18, up: 12, size: 0.24, life: 1.1, g: 10, glow: true });
    this.fx.dust(m.x, m.z, 0.2, 40, 4);
    this.hooks.flung(m, best);
    this.fling(m, true);
  }

  private fling(m: Meteor, up: boolean) {
    m.state = 'flung';
    m.t = 0;
    const out = this.tmp.set(m.x, 0, m.z);
    if (out.length() < 0.5) out.set(1, 0, 0);
    out.normalize();
    // The giant leaves along the light column and shrinks into a star.
    m.v.set(out.x * (up ? 3 : 15), up ? 26 : 17, out.z * (up ? 3 : 15) - (up ? 34 : 5));
  }

  private firework(m: Meteor) {
    const p = m.pos, big = m.kind === 'giant';
    for (const [n, s] of big ? [[90, 17], [60, 9]] : [[46, 11]]) this.fx.burst(p.x, p.y, p.z, n, [...FIRE, 0x9fe4ff, 0xffffff], { speed: s, up: s * 0.8, size: big ? 0.3 : 0.2, life: 1.3, g: 7, drag: 0.6, glow: true });
    this.fx.flare(p.x, p.y, p.z, big ? 4.5 : 2, 0xffe6b0, 0.45);
    this.flash = Math.max(this.flash, big ? 0.6 : 0.25);
    this.sound.firework(big);
    this.drop(m);
  }

  private crash(m: Meteor) {
    const spec = METEOR[m.kind], big = m.kind === 'giant';
    this.sound.meteorHit(big);
    this.flash = big ? 0.9 : 0.4;
    this.fx.flare(m.x, 1, m.z, big ? 4.5 : 1.9, 0xffe0a0, 0.35);
    this.fx.flare(m.x, 1, m.z, big ? 7.5 : 3.4, 0xb8400a, 0.65);
    this.fx.hit(1, big ? 200 : 90);
    this.fx.burst(m.x, 0.5, m.z, big ? 150 : 70, FIRE, { speed: big ? 15 : 9, up: big ? 17 : 11, size: big ? 0.32 : 0.22, life: 1.1, g: 15, glow: true });
    this.fx.burst(m.x, 0.4, m.z, big ? 60 : 28, [0x3a2f33, 0x5b4a48, 0x86bf57], { speed: big ? 11 : 7, up: big ? 15 : 10, size: 0.3, life: 1.2, g: 20 });
    this.fx.burst(m.x, 0.6, m.z, big ? 40 : 16, [0x4a4048, 0x6a5f66], { speed: 4, up: 3, size: big ? 0.8 : 0.45, life: 2, g: -1.5, drag: 1.4 });
    this.fx.ring(m.x, 0.12, m.z, spec.zone * 1.7, 0xffb060, 0.6);
    this.fx.ring(m.x, 0.13, m.z, spec.zone, 0xffffff, 0.35);
    this.scorch.add(m.x, m.z, spec.zone * 1.05);
    this.hooks.hit(m, spec.zone);
    this.drop(m);
  }
}
