import * as THREE from 'three';
import type { Sound } from './audio.ts';
import type { Fx } from './fx.ts';
import { Arc, MeteorBody, Scorches, ShieldDome, TargetMark } from './meteorArt.ts';

export type MeteorKind = 'small' | 'giant';
export const METEOR = {
  small: { size: 0.85, zone: 2.5, warn: 4.4, fly: 2.3, block: 2.35 },
  giant: { size: 2.7, zone: 5.2, warn: 7.5, fly: 3.4, block: 4.1 },
  /** How far from the target a palm still covers it. */
  cover: { small: 2.7, giant: 4.2 },
  /** Pushing the giant back: share per second with one palm and with two, and what a slap adds. */
  push: { start: 0.35, one: 0.16, two: 0.42, slap: 0.2, sink: 0.35 },
};

export interface Meteor {
  kind: MeteorKind; x: number; z: number; t: number; state: 'fall' | 'held' | 'flung';
  body: MeteorBody; mark: TargetMark; pos: THREE.Vector3; dir: THREE.Vector3; from: THREE.Vector3;
  /** Giant only: 0 crushing the village, 1 pushed away. */
  push: number;
  /** Seconds since a slap met it. */
  parry: number;
  v: THREE.Vector3; covered: boolean; trail: number; whistled: boolean; harmless: boolean;
}

export interface MeteorHooks {
  hit(m: Meteor, radius: number): void;
  blocked(m: Meteor, perfect: boolean): void;
  flung(m: Meteor, two: boolean): void;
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
    const m: Meteor = { kind, x, z, t: 0, state: 'fall', body, mark, pos: from.clone(), dir: to.clone().sub(from).normalize(), from, push: 0.5, parry: 9, v: new THREE.Vector3(), covered: false, trail: 0, whistled: false, harmless };
    body.aim(m.dir);
    this.list.push(m);
    this.sound.meteorWarn(kind === 'giant');
    return m;
  }

  clear() {
    for (const m of [...this.list]) this.drop(m);
    this.scorch.clear();
    this.sound.struggle(-1);
    this.flash = 0;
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
    const reach = METEOR.cover[m.kind], near = (x: number, z: number, k = 1) => Math.hypot(x - m.x, z - m.z) < reach * k;
    if (m.kind === 'giant' && palms.length > 1) {
      const [a, b] = palms;
      return near((a.x + b.x) / 2, (a.z + b.z) / 2, 1.2) || near(a.x, a.z) || near(b.x, b.z) ? palms : [];
    }
    return palms.filter((p) => near(p.x, p.z));
  }

  /** A slap right at the meteor knocks it away. True when the slap was meant for a meteor. */
  slap(x: number, z: number): boolean {
    const m = this.threat(x, z, 1.25);
    if (!m) return false;
    const spec = METEOR[m.kind];
    if (m.state === 'held') {
      m.push = Math.min(1, m.push + METEOR.push.slap);
      this.fx.hit(0.6, 40);
      this.fx.burst(m.pos.x, spec.block + 0.3, m.pos.z, 40, FIRE, { speed: 9, up: 5, size: 0.17, life: 0.6, glow: true });
      this.domes[0].strike(m.pos);
      this.sound.shieldHit(1);
      return true;
    }
    if (spec.warn - m.t > 1.6) return false;
    m.parry = 0;
    return true;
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
        m.mark.update(dt, Math.min(1, m.t / spec.warn), m.covered, Math.min(1, m.t * 4));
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
        this.wrestle(m, real, cover.length);
        glow = 1;
        this.light.position.set(m.pos.x, m.pos.y - 0.6, m.pos.z + spec.size * 1.5);
      } else {
        m.v.y -= dt * 4;
        m.pos.addScaledVector(m.v, dt);
        this.trail(m, dt, spec.size);
        m.body.aim(this.tmp.copy(m.v).normalize());
        m.mark.update(dt, 1, true, Math.max(0, 1 - m.t * 3));
        if (m.t > 1.15) { this.firework(m); continue; }
      }
      m.body.group.position.copy(m.pos);
      m.body.update(real, m.kind === 'giant' ? (m.state === 'held' ? 0.5 : 0.62) : 1);
    }
    this.light.intensity += (glow * 85 - this.light.intensity) * Math.min(1, real * 12);

    // Domes appear only while something is falling: an open hand is the normal resting hand.
    const giant = this.giant, held = giant ? this.covering(giant, palms) : [];
    this.domes.forEach((d, i) => {
      const p = palms[i], under = p && giant && held.includes(p) ? giant : null;
      if (under) {
        // The dome slides from the palm to its side of the giant.
        const dx = p.x - under.x, dz = p.z - under.z, k = Math.min(1, 2.6 / (Math.hypot(dx, dz) || 1));
        this.at[i].lerp(this.tmp.set(under.x + dx * k, 0, under.z + dz * k), Math.min(1, real * 14));
      } else if (p) this.at[i].set(p.x, 0, p.z);
      const near = under ?? (p ? this.threat(p.x, p.z) : null);
      d.set(p && danger ? (near || this.linger ? 1 : 0.42) : 0, !!near || this.linger > 0, near?.kind === 'giant' ? 3.5 : 2.6);
      d.strain(near?.state === 'held' ? 1 - near.push : 0);
      d.update(real, this.at[i].x, this.at[i].z);
    });
    const both = held.length > 1;
    this.arc.update(real, both, this.tmp.copy(this.at[0]).setY(2.4), this.at[1].clone().setY(2.4), camera);
    this.sound.shieldHum(danger && palms.length ? (palms.some((p) => this.threat(p.x, p.z)) ? 1 : 0.35) : 0);
    this.scorch.update(dt);
  }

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
      m.push = METEOR.push.start;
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

  private wrestle(m: Meteor, real: number, palms: number) {
    const P = METEOR.push, spec = METEOR.giant;
    m.push += real * (palms > 1 ? P.two : palms ? P.one : -P.sink);
    const shiver = 0.09 + (1 - m.push) * 0.08;
    m.pos.set(m.x + (Math.random() - 0.5) * shiver, spec.block - 1.1 + m.push * 2.2 + (Math.random() - 0.5) * shiver, m.z + (Math.random() - 0.5) * shiver);
    this.fx.shake = Math.max(this.fx.shake, 0.42);
    this.sound.struggle(Math.max(0, m.push));
    m.mark.update(real, 1 - m.push, palms > 0, 1);
    // Sparks pour over the shield.
    for (let i = 0; i < 3; i++) {
      const a = Math.random() * 6.28, r = 1.4 + Math.random() * 1.4;
      this.fx.burst(m.x + Math.cos(a) * r, spec.block - 0.6, m.z + Math.sin(a) * r, 1, palms > 1 ? [0xfff4c9, 0xffd061] : FIRE, { speed: 5, up: 1.5, size: 0.13, life: 0.55, g: 12, glow: true });
    }
    if (m.push >= 1) {
      this.sound.struggle(-1);
      this.sound.giantWin();
      this.flash = 0.8;
      this.linger = 1;
      this.fx.flare(m.x, spec.block + 1, m.z, 4, 0xfff0c0, 0.5);
      this.fx.flare(m.x, spec.block + 1, m.z, 7, 0xb8540c, 0.8);
      this.fx.hit(1, 200);
      this.fx.ring(m.x, 0.2, m.z, 13, 0xffe6a0, 0.9);
      this.fx.ring(m.x, 0.25, m.z, 9, 0xffffff, 0.6);
      this.fx.burst(m.x, spec.block, m.z, 110, FIRE, { speed: 16, up: 10, size: 0.22, life: 1, g: 10, glow: true });
      this.hooks.flung(m, palms > 1);
      this.fling(m, true);
    } else if (m.push <= 0) { this.sound.struggle(-1); this.crash(m); }
  }

  private fling(m: Meteor, up: boolean) {
    m.state = 'flung';
    m.t = 0;
    const out = this.tmp.set(m.x, 0, m.z);
    if (out.length() < 0.5) out.set(1, 0, 0);
    out.normalize();
    m.v.set(out.x * (up ? 7 : 15), up ? 30 : 17, out.z * (up ? 7 : 15) - (up ? 14 : 5));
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
