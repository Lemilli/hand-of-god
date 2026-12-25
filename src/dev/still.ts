import * as THREE from 'three';
import type { Game, OtherHand } from '../game/game.ts';
import type { GestureEvent, HandState } from '../input/gestures.ts';

/** Steps the game by hand and draws single frames, to look at moments that last a tenth of a second. */
export class Still {
  s: HandState = { present: true, gesture: 'open', x: 0.5, y: 0.5, vx: 0, vy: 0, metrics: null, frame: null, anchor: { x: 0, y: 0 }, lostFor: 0, palm: true };
  other: OtherHand | null = null;
  private game: Game;
  private gl: THREE.WebGLRenderer;

  constructor(game: Game, gl: THREE.WebGLRenderer) { this.game = game; this.gl = gl; }

  /** Stops the normal loop of the page. */
  freeze() { window.requestAnimationFrame = () => 0; }

  private screen(x: number, z: number) { return this.game.screenOf(new THREE.Vector3(x, 1.02, z)); }
  put(x: number, z: number) { Object.assign(this.s, this.screen(x, z)); }
  second(x: number, z: number) { this.other = { crop: null, state: { ...this.s, ...this.screen(x, z) } }; }

  run(seconds: number, events: GestureEvent[] = []) {
    for (let i = 0, n = Math.round(seconds * 60); i < n; i++) this.game.update(1 / 60, this.s, i ? [] : events, true, null, this.other);
    this.gl.toneMappingExposure = 1.05 + Math.min(1.4, this.game.meteors.flash);
    this.game.render(this.gl);
  }

  /** Like with a camera: the giant takes two hands. */
  camera() { this.game.meteors.needTwo = true; }
  /** Takes the second hand away. */
  alone() { this.other = null; }

  /** Hands pulled back by this much, 0..1. */
  wind(v: number) { this.game.meteors.charge = v; }
  push(charge = 1) { this.game.shove({ charge, two: true }); }

  slap(): GestureEvent { return { type: 'slap', x: this.s.x, y: this.s.y, vx: 0, vy: 0 }; }
}
