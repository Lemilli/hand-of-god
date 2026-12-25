import * as THREE from 'three';
import type { Game } from '../game/game.ts';
import type { Still } from './still.ts';

/** Staged pictures of the game, to judge how it looks. Developer tool. */
export class Shots {
  private g: Game;
  private s: Still;
  constructor(game: Game, still: Still) { this.g = game; this.s = still; }

  night(clock = 70, powers = {}, n = 1) {
    this.s.freeze();
    const g = this.g;
    g.setPowers(powers);
    g.startNight(5, n);
    Object.assign(g, { night: [], stars: [], clock });
    for (const k of ['bomb', 'crystal', 'jelly'] as const) g.known[k] = 9;
    document.getElementById('banner')!.style.display = 'none';
    this.s.run(0.1);
  }

  event(type: string, vx = 0, vy = 0) { return { type, x: this.s.s.x, y: this.s.s.y, vx, vy } as never; }

  crowd(n: number, x: number, z: number, r = 2) {
    for (let i = 0; i < n; i++) this.g.add((['grunt', 'runner', 'grunt', 'grunt', 'brute'] as const)[i % 5], x + Math.cos(i * 2.4) * r * Math.sqrt((i + 1) / n), z + Math.sin(i * 2.4) * r * Math.sqrt((i + 1) / n));
  }

  /** A look from close by, for models. */
  near(x: number, y: number, z: number, tx: number, ty: number, tz: number) {
    const c = this.g.camera;
    c.position.set(x, y, z);
    c.lookAt(new THREE.Vector3(tx, ty, tz));
    c.updateMatrixWorld();
    this.g.render(this.s.gl);
  }

  meteor(kind: 'small' | 'giant', x: number, z: number) {
    this.s.put(x, z);
    this.s.s.palm = true;
    if (kind === 'giant') { this.s.put(x - 2.6, z + 1.2); this.s.second(x + 2.6, z + 1.2); }
    this.g.meteors.spawn(kind, x, z);
    let n = 0;
    while (n++ < 900 && !this.g.meteors.fight && this.g.meteors.falling) this.s.run(1 / 60);
  }
}
