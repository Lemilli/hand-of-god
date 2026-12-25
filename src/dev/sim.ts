import * as THREE from 'three';
import type { Game } from '../game/game.ts';
import { offer, type Powers } from '../game/powers.ts';
import { buildMeteors } from '../game/waves.ts';
import { METEOR, type Meteor } from '../game/meteors.ts';
import type { GestureEvent, HandState } from '../input/gestures.ts';

export interface Player {
  /** Seconds between actions. */
  pause: number;
  /** Chance that the gesture itself fails. */
  miss: number;
  /** Typical aiming error on the ground, in world units. A villager is 1 tall. */
  aim: number;
  /** Uses one gesture for everything, to see whether that still wins. */
  only?: 'pinch' | 'fist' | 'slap';
}

/** From clumsy to skilled. The aiming error is a guess, not measured on people. */
export const PLAYERS: Record<string, Player | null> = {
  nobody: null,
  clumsy: { pause: 2, miss: 0.2, aim: 1.2 },
  slow: { pause: 1.4, miss: 0.12, aim: 0.9 },
  average: { pause: 1, miss: 0.08, aim: 0.7 },
  good: { pause: 0.7, miss: 0.05, aim: 0.5 },
  onlySlap: { pause: 0.7, miss: 0.05, aim: 0.5, only: 'slap' },
  onlyFist: { pause: 0.7, miss: 0.05, aim: 0.5, only: 'fist' },
  onlyPinch: { pause: 0.7, miss: 0.05, aim: 0.5, only: 'pinch' },
};

const gauss = () => (Math.random() + Math.random() + Math.random() + Math.random() - 2) * 1.73;

/** Random picks, like a player who does not think much. */
export function randomPowers(n: number): Powers {
  const have: Powers = {};
  for (let i = 0; i < n; i++) { const o = offer(have), p = o[Math.floor(Math.random() * o.length)]; if (p) have[p.id] = (have[p.id] ?? 0) + 1; }
  return have;
}

/** Plays one night much faster than real time, without drawing. Used to tune the difficulty. */
export function simulateNight(game: Game, seed: number, p: Player | null, night = 1, powers: Powers = {}) {
  game.setPowers(powers);
  game.startNight(seed, night);
  const stars = buildMeteors(seed, night).length;
  const dt = 1 / 60;
  const s: HandState = { present: true, gesture: 'open', x: 0.5, y: 0.5, vx: 0, vy: 0, metrics: null, frame: null, anchor: { x: 0, y: 0 }, lostFor: 0, palm: false };
  const point = (x: number, y: number, z: number) => game.screenOf(new THREE.Vector3(x, y, z));
  let wait = 2, seconds = 0, tries = 0, hits = 0;
  let plan: { to: { x: number; y: number }; from: { x: number; y: number }; t: number; type: 'pinch' | 'fist' | 'slap'; job?: { x: number; z: number } } | null = null;
  let carry: { t: number; vx: number; vy: number; job?: { x: number; z: number }; from: { x: number; y: number } } | null = null;
  const TRAVEL = 0.45;
  let shove = 1, judged: Meteor | null = null, guarding = false, spot = { x: 0, y: 0 };
  while (game.mode === 'night' && seconds < 170) {
    seconds += dt;
    const events: GestureEvent[] = [];
    s.palm = false;
    // A meteor in its last seconds comes before everything else, if the player notices it.
    const star = p && game.meteors.list.find((m) => m.state === 'held' || (m.state === 'fall' && METEOR[m.kind].warn - m.t < 1.9));
    if (star && star !== judged) { judged = star; guarding = Math.random() > p!.miss * 1.6; spot = point(star.x + gauss() * p!.aim, 1, star.z + gauss() * p!.aim); }
    if (p && star && guarding && !carry) {
      plan = null;
      s.x += (spot.x - s.x) * Math.min(1, dt * 6); s.y += (spot.y - s.y) * Math.min(1, dt * 6);
      s.palm = true;
      wait = p.pause * 0.5;
    } else if (p && carry) {
      carry.t -= dt;
      if (carry.job) {
        const to = point(carry.job.x, 1.2, carry.job.z), k = 1 - Math.max(0, carry.t) / 0.5;
        s.x = carry.from.x + (to.x - carry.from.x) * k; s.y = carry.from.y + (to.y - carry.from.y) * k;
      } else { s.x += carry.vx * dt; s.y += carry.vy * dt; }
      if (carry.t <= 0) {
        events.push({ type: s.gesture === 'fist' ? 'fistEnd' : 'pinchEnd', x: s.x, y: s.y, vx: carry.job ? 0 : carry.vx, vy: carry.job ? 0 : carry.vy });
        s.gesture = 'open'; wait = p.pause; carry = null;
      }
    } else if (p && plan) {
      // The hand travels to where the target was, so moving targets are missed like in real life.
      plan.t += dt;
      const k = Math.min(1, plan.t / TRAVEL), e = k * k * (3 - 2 * k);
      s.x = plan.from.x + (plan.to.x - plan.from.x) * e; s.y = plan.from.y + (plan.to.y - plan.from.y) * e;
      if (k === 1) {
        tries++;
        if (Math.random() < p.miss) wait = p.pause * 0.6;
        else if (plan.type === 'slap') { events.push({ type: 'slap', x: s.x, y: s.y, vx: 0, vy: 0 }); hits++; wait = p.pause; }
        else {
          events.push({ type: plan.type === 'fist' ? 'fistStart' : 'pinchStart', x: s.x, y: s.y, vx: 0, vy: 0 });
          s.gesture = plan.type;
        }
        if (events.length && plan.type !== 'slap') {
          const mid = point(0, 0, 0), d = Math.hypot(s.x - mid.x, s.y - mid.y) || 1, v = 0.6 + Math.random() * 0.8;
          carry = { t: plan.job ? 0.5 : 0.28, vx: ((s.x - mid.x) / d) * v, vy: ((s.y - mid.y) / d) * v, job: plan.job, from: { x: s.x, y: s.y } };
        }
        plan = null;
      }
    } else if (p && (wait -= dt) <= 0) {
      const foes = game.creatures.filter((c) => c.enemy && c.onFeet && c.kind !== 'bare' && Math.hypot(c.pos.x, c.pos.z) < 10.4);
      const crowd = (c: (typeof foes)[0]) => foes.filter((o) => o.pos.distanceTo(c.pos) < game.grabReach * 0.83).length;
      const hurt = game.world.houses.find((h) => h.hp > 0 && h.hp < 65), builders = game.creatures.filter((c) => c.builder).length;
      const idle = game.creatures.find((c) => !c.enemy && c.state === 'walk' && !c.builder);
      const err = () => gauss() * p.aim;
      if (hurt && idle && builders < 2 && foes.length < 6) plan = { from: { x: s.x, y: s.y }, to: point(idle.pos.x + err(), 0.5, idle.pos.z + err()), t: 0, type: 'pinch', job: { x: hurt.x + err(), z: hurt.z + err() } };
      else {
        const c = foes.sort((a, b) => crowd(b) - crowd(a) || Math.hypot(a.pos.x, a.pos.z) - Math.hypot(b.pos.x, b.pos.z))[0];
        // They know the special ones, but sometimes use the wrong gesture.
        const right = c && ({ bomb: 'pinch', crystal: 'slap', jelly: 'fist', mini: 'fist' } as Record<string, 'pinch' | 'slap' | 'fist'>)[c.kind];
        if (c && p.only) plan = { from: { x: s.x, y: s.y }, to: point(c.pos.x + err(), c.height * 0.5, c.pos.z + err()), t: 0, type: p.only };
        else if (c && right && Math.random() > p.miss * 1.5) plan = { from: { x: s.x, y: s.y }, to: point(c.pos.x + err(), c.height * 0.5, c.pos.z + err()), t: 0, type: right };
        else if (c) plan = { from: { x: s.x, y: s.y }, to: point(c.pos.x + err(), c.height * 0.5, c.pos.z + err()), t: 0, type: crowd(c) > 1 ? (Math.random() < 0.6 ? 'fist' : 'slap') : 'pinch' };
      }
    }
    // In the giant fight a person winds up and pushes about once per second and a bit, with one hand here.
    if (p && game.meteors.fight && s.palm) {
      if ((shove -= dt) <= 0) {
        shove = 0.8 + p.pause * 0.5;
        if (Math.random() > p.miss) game.shove({ charge: 0.4 + Math.random() * 0.6, two: p.pause < 1.2 });
      }
    } else shove = 1;
    game.update(dt, s, events);
    if (carry && carry.t > 0.2 && events.length) { if (game.held.length) hits++; else { carry = null; s.gesture = 'open'; wait = p!.pause * 0.6; } }
  }
  return { won: game.housesStanding > 0, houses: game.housesStanding, clock: Math.round(game.clock), score: game.tally.score, blocked: game.tally.blocked, stars: stars, grabbed: tries ? hits / tries : 0 };
}
