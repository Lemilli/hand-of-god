import * as THREE from 'three';
import type { Game } from '../game/game.ts';
import type { GestureEvent, HandState } from '../input/gestures.ts';

export interface Player { /** Seconds between actions. */ pause: number; /** Chance that an action fails. */ miss: number }

/** Plays one night much faster than real time, without drawing. Used to tune the difficulty. */
export function simulateNight(game: Game, seed: number, p: Player | null) {
  game.startNight(seed);
  const dt = 1 / 60;
  const s: HandState = { present: true, gesture: 'open', x: 0.5, y: 0.5, vx: 0, vy: 0, metrics: null, frame: null, anchor: { x: 0, y: 0 }, lostFor: 0 };
  const at = (c: { pos: THREE.Vector3; height: number }) => game.screenOf(new THREE.Vector3(c.pos.x, c.pos.y + c.height * 0.5, c.pos.z));
  let wait = 2, carry = 0, dir = { x: 0, y: 0 }, minutes = 0;
  while (game.mode === 'night' && minutes < 170) {
    minutes += dt;
    const events: GestureEvent[] = [];
    if (p) {
      if (carry > 0) {
        carry -= dt;
        s.x += dir.x * dt; s.y += dir.y * dt;
        if (carry <= 0) { events.push({ type: 'pinchEnd', x: s.x, y: s.y, vx: dir.x, vy: dir.y }); s.gesture = 'open'; wait = p.pause; }
      } else if ((wait -= dt) <= 0) {
        const foes = game.creatures.filter((c) => c.enemy && c.onFeet && Math.hypot(c.pos.x, c.pos.z) < 10.4);
        const crowd = (c: (typeof foes)[0]) => foes.filter((o) => o.pos.distanceTo(c.pos) < 1.6).length;
        const c = foes.sort((a, b) => crowd(b) - crowd(a) || Math.hypot(a.pos.x, a.pos.z) - Math.hypot(b.pos.x, b.pos.z))[0];
        if (c) {
          Object.assign(s, at(c));
          if (Math.random() < p.miss) wait = p.pause * 0.7;
          else if (crowd(c) > 1) { events.push({ type: 'fistStart', x: s.x, y: s.y, vx: 0, vy: 0 }); wait = p.pause; }
          else {
            events.push({ type: 'pinchStart', x: s.x, y: s.y, vx: 0, vy: 0 });
            s.gesture = 'pinch';
            const mid = game.screenOf(new THREE.Vector3()), d = Math.hypot(s.x - mid.x, s.y - mid.y) || 1;
            // Not every throw is strong enough to reach the sea.
            const v = 0.5 + Math.random() * 0.8;
            dir = { x: ((s.x - mid.x) / d) * v, y: ((s.y - mid.y) / d) * v };
            carry = 0.3;
          }
        }
      }
    }
    game.update(dt, s, events);
  }
  return { result: game.housesStanding ? 'won' : 'lost', houses: game.housesStanding, clock: Math.round(game.clock), score: game.tally.score, splashed: game.tally.splashed, squashed: game.tally.squashed };
}
