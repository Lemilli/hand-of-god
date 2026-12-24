import * as THREE from 'three';
import type { Creature } from '../game/creature.ts';
import type { Game } from '../game/game.ts';

/** Plays with real pointer events on the canvas, like a person with a mouse. Developer tool. */
export class MouseBot {
  log: string[] = [];
  actions = 0;
  private game: Game;
  private stage: HTMLElement;
  /** Seconds a human would need between two actions. */
  think: number;

  constructor(game: Game, stage: HTMLElement, think = 0.35) { this.game = game; this.stage = stage; this.think = think; }

  screen(p: { x: number; y: number; z: number }, h = 0.6) {
    const s = this.game.screenOf(new THREE.Vector3(p.x, p.y + h, p.z));
    return { x: s.x * innerWidth, y: s.y * innerHeight };
  }

  private send(type: string, x: number, y: number, button = 0) {
    this.stage.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, button, pointerId: 1, pointerType: 'mouse', bubbles: true }));
  }

  private wait = (s: number) => new Promise<void>((r) => setTimeout(r, s * 1000));

  async drag(a: { x: number; y: number }, b: { x: number; y: number }, seconds: number, hold = 0.12) {
    this.actions++;
    this.send('pointermove', a.x, a.y);
    this.send('pointerdown', a.x, a.y);
    await this.wait(hold);
    const n = Math.max(3, Math.round(seconds * 60));
    for (let i = 1; i <= n; i++) { this.send('pointermove', a.x + ((b.x - a.x) * i) / n, a.y + ((b.y - a.y) * i) / n); await this.wait(seconds / n); }
    this.send('pointerup', b.x, b.y);
  }

  smash(p: { x: number; y: number }) { this.actions++; this.send('pointermove', p.x, p.y); this.send('pointerdown', p.x, p.y, 2); this.send('pointerup', p.x, p.y, 2); }

  /** Throws a creature away from the island centre. */
  async fling(c: Creature, seconds = 0.16) {
    const a = this.screen(c.pos), mid = this.screen({ x: 0, y: 0, z: 0 }, 0);
    const d = Math.hypot(a.x - mid.x, a.y - mid.y) || 1, len = Math.min(innerWidth, innerHeight) * 0.22;
    await this.drag(a, { x: a.x + ((a.x - mid.x) / d) * len, y: a.y + ((a.y - mid.y) / d) * len }, seconds);
  }

  /** Plays until the night ends. */
  async play() {
    const g = this.game;
    while (g.mode === 'night') {
      const foes = g.creatures.filter((c) => c.enemy && c.onFeet && Math.hypot(c.pos.x, c.pos.z) < 10.6);
      if (foes.length) {
        const near = (c: Creature) => foes.filter((o) => Math.hypot(o.pos.x - c.pos.x, o.pos.z - c.pos.z) < 1.6).length;
        const best = foes.map((c) => ({ c, n: near(c), r: Math.hypot(c.pos.x, c.pos.z) })).sort((p, q) => q.n - p.n || p.r - q.r)[0];
        if (best.n >= 2 || best.c.kind === 'brute') this.smash(this.screen(best.c.pos, 1));
        else await this.fling(best.c);
      }
      await this.wait(this.think);
    }
  }
}
