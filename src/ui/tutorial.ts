import type { Game, GameNews } from '../game/game.ts';
import type { Creature } from '../game/creature.ts';
import { TOWER } from '../game/world.ts';
import { PalmCalibrator, personalThresholds } from '../input/calibration.ts';
import type { HandEngine, HandState } from '../input/gestures.ts';

export type InputMode = 'camera' | 'mouse' | 'touch';

interface Step { id: 'palm' | 'job' | 'throw' | 'bunch' | 'smash' | 'shield'; icon: string; title: Record<InputMode, string>; text: Record<InputMode, string>; /** Said on a phone with the camera instead. */ phone?: string }

const same = (t: string) => ({ camera: t, mouse: t, touch: t });

export const STEPS: Step[] = [
  { id: 'palm', icon: '🖐️', title: same('Show one open hand'), text: same('Hold it still for a second. This sets size and distance.'), phone: 'Hold the phone in one hand or lean it on something. Keep the other hand about 30 cm away.' },
  { id: 'job', icon: '🤏', title: { camera: 'Pinch a villager', mouse: 'Drag a villager', touch: 'Drag a villager' },
    text: { camera: 'Carry them to the tower and open your fingers.', mouse: 'Hold the button, carry them to the tower, let go.', touch: 'Hold your finger, carry them to the tower, let go.' } },
  { id: 'throw', icon: '🌊', title: { camera: 'Pinch the imp and fling it', mouse: 'Drag the imp and fling it', touch: 'Drag the imp and fling it' },
    text: { camera: 'Swing your hand and open your fingers. Into the sea!', mouse: 'Let go while the mouse is moving. Into the sea!', touch: 'Let go while your finger is moving. Into the sea!' } },
  { id: 'bunch', icon: '🫳', title: { camera: 'Close your whole hand: grab them all', mouse: 'Hold the right button: grab them all', touch: 'Drag with two fingers: grab them all' },
    text: { camera: 'It takes everyone in the big circle. Swing and open to throw.', mouse: 'It takes everyone in the big circle. Let go while moving.', touch: 'It takes everyone in the big circle. Let go while moving.' } },
  { id: 'smash', icon: '🖐️', title: { camera: 'Slap them with an open palm', mouse: 'Quick right click to slap', touch: 'Tap to slap' },
    text: { camera: 'Push your open hand towards the camera, fast.', mouse: 'Or a quick click, or Space. The palm falls on the ring.', touch: 'Tap the imps, or use the red button.' } },
  { id: 'shield', icon: '☄️', title: { camera: 'Meteor! Hold your open palm under it', mouse: 'Meteor! Hold the button on the circle', touch: 'Meteor! Hold your finger on the circle' },
    text: { camera: 'Cover the red circle until it hits your shield. A slap at the last moment is a perfect hit.', mouse: 'An open palm is a shield. Keep holding until it hits.', touch: 'An open palm is a shield. Keep holding until it hits.' } },
];

/** Short lessons, one gesture each. With a camera they also tune the gesture thresholds. */
export class Tutorial {
  index = -1;
  progress = 0;
  done = false;
  /** Seconds in this step. */
  age = 0;
  onStep: ((s: Step) => void) | null = null;
  onPraise: (() => void) | null = null;
  private steps: Step[];
  private palm = new PalmCalibrator();
  private wait = 0;
  private openGap = 1;
  private closedGap = 1;
  private fistPeak = 0;
  private actors: Creature[] = [];
  private hadBunch = false;
  private meteorIn = 0.4;
  private lastFrameT = 0;
  private game: Game;
  private engine: HandEngine | null;

  /** @param only just these steps, for example only the calibration before the playground */
  constructor(game: Game, engine: HandEngine | null, only?: Step['id'][]) {
    this.game = game;
    this.engine = engine;
    this.steps = STEPS.filter((s) => (engine || s.id !== 'palm') && (!only || only.includes(s.id)));
    this.next();
  }

  get step(): Step | undefined { return this.steps[this.index]; }

  private next() {
    this.index++;
    this.age = this.progress = 0;
    const s = this.step;
    if (!s) { this.finish(); return; }
    this.setScene(s.id);
    this.onStep?.(s);
  }

  private setScene(id: Step['id']) {
    const g = this.game;
    if (id === 'job' && !g.creatures.some((c) => c.kind === 'villager' && c.state === 'walk')) g.add('villager', -1, 4.4);
    if (id === 'throw') this.actors = [g.add('grunt', 3.2, 4.6)];
    if (id === 'bunch') this.actors = [g.add('grunt', -0.9, 5.2), g.add('grunt', 0.1, 5.8), g.add('grunt', -1.3, 6.2), g.add('runner', -0.2, 6.7)];
    if (id === 'smash') this.actors = [g.add('grunt', -1, 5.1), g.add('grunt', -0.1, 5.7), g.add('grunt', -1.4, 6)];
    for (const c of this.actors) { c.heading = 0; g.fx.dust(c.pos.x, c.pos.z, 0.2, 14, 1); }
  }

  news(n: GameNews) {
    const id = this.step?.id;
    if (this.wait > 0) return;
    if (id === 'shield' && n.type === 'block') { this.pass(); return; }
    if (n.type === 'bunch' && n.count > 1) this.hadBunch = true;
    if (id === 'bunch' && this.hadBunch && (n.type === 'splash' || n.type === 'squash') && n.enemy) { this.pass(); return; }
    if ((id === 'job' && n.type === 'guard') || (id === 'throw' && (n.type === 'splash' || n.type === 'squash') && n.enemy) || (id === 'smash' && n.type === 'squash')) this.pass();
  }

  private pass() {
    this.progress = 1;
    this.wait = 0.9;
    this.game.sound.good();
    this.onPraise?.();
  }

  update(dt: number, s: HandState) {
    if (this.done) return;
    this.age += dt;
    if (this.wait > 0) { this.wait -= dt; if (this.wait <= 0) this.next(); return; }
    const id = this.step?.id;

    if (this.engine && s.metrics && s.frame && s.frame.t !== this.lastFrameT) {
      this.lastFrameT = s.frame.t;
      const m = s.metrics;
      if (id === 'palm') {
        const cal = this.palm.add(s.present ? m : null, s.frame.t);
        this.progress = this.palm.progress;
        if (cal) { this.engine.calibration = cal; this.openGap = this.palm.openGap; this.pass(); }
      } else if (s.gesture === 'pinch') this.closedGap = Math.min(this.closedGap, m.pinchGap);
      else if (s.gesture === 'fist') this.fistPeak = Math.max(this.fistPeak, m.fist);
    }
    if (id === 'job') this.progress = this.game.held[0]?.kind === 'villager' ? 0.55 : 0;
    if (id === 'throw') {
      this.progress = this.game.held[0]?.enemy ? 0.55 : 0;
      // The imp may wander out of play, always keep one to throw.
      if (!this.game.creatures.some((c) => c.enemy && c.state !== 'drown' && c.state !== 'flat')) this.setScene('throw');
    }
    // Another one falls until one is stopped.
    if (id === 'shield' && !this.game.meteors.falling && (this.meteorIn -= dt) <= 0) { this.meteorIn = 1.2; this.game.dropStar('small', { x: 1.6, z: 5.6 }); }
    if (id === 'bunch') this.progress = this.game.held.length > 1 ? 0.55 : 0;
    // One leftover is not a bunch.
    const left = this.game.creatures.filter((c) => c.enemy && c.state !== 'drown' && c.state !== 'flat').length;
    if ((id === 'smash' && !left) || (id === 'bunch' && left < 2 && !this.game.held.length)) this.setScene(id);
  }

  /** Where the lesson wants the player to look, on the ground. */
  get spot(): { x: number; y: number; z: number } | null {
    const id = this.step?.id, g = this.game;
    if (this.wait > 0) return null;
    if (id === 'job') {
      if (g.held.length) return { x: TOWER.x, y: TOWER.top + 1, z: TOWER.z };
      const v = g.creatures.filter((c) => c.kind === 'villager' && c.grabbable).sort((a, b) => Math.hypot(a.pos.x, a.pos.z - 3) - Math.hypot(b.pos.x, b.pos.z - 3))[0];
      return v ? { x: v.pos.x, y: v.pos.y + 1.2, z: v.pos.z } : null;
    }
    if (id === 'throw' || id === 'bunch' || id === 'smash') {
      const c = this.actors.find((a) => a.grabbable && a.state !== 'gone');
      return c && !g.held.length ? { x: c.pos.x, y: c.pos.y + 1.3, z: c.pos.z } : null;
    }
    if (id === 'shield') { const m = g.meteors.list[0]; return m && !m.covered ? { x: m.x, y: 0.6, z: m.z } : null; }
    return null;
  }

  private finish() {
    this.done = true;
    if (this.engine && this.closedGap < 1 && this.fistPeak > 0) Object.assign(this.engine.thresholds, personalThresholds(this.openGap, this.closedGap, this.fistPeak));
  }
}
