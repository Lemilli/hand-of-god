import type { Game, GameNews } from '../game/game.ts';
import type { Creature } from '../game/creature.ts';
import { TOWER } from '../game/world.ts';
import { PalmCalibrator, personalThresholds } from '../input/calibration.ts';
import type { HandEngine, HandState } from '../input/gestures.ts';

export type InputMode = 'camera' | 'mouse' | 'touch';

interface Step { id: 'palm' | 'job' | 'throw' | 'smash'; icon: string; title: Record<InputMode, string>; text: Record<InputMode, string> }

const same = (t: string) => ({ camera: t, mouse: t, touch: t });

export const STEPS: Step[] = [
  { id: 'palm', icon: '🖐️', title: same('Show one open hand'), text: same('Hold it still for a second. This sets size and distance.') },
  { id: 'job', icon: '🤏', title: { camera: 'Pinch a villager', mouse: 'Drag a villager', touch: 'Drag a villager' },
    text: { camera: 'Carry them to the tower and open your fingers.', mouse: 'Hold the button, carry them to the tower, let go.', touch: 'Hold your finger, carry them to the tower, let go.' } },
  { id: 'throw', icon: '🌊', title: { camera: 'Pinch the imp and fling it', mouse: 'Drag the imp and fling it', touch: 'Drag the imp and fling it' },
    text: { camera: 'Swing your hand and open your fingers. Into the sea!', mouse: 'Let go while the mouse is moving. Into the sea!', touch: 'Let go while your finger is moving. Into the sea!' } },
  { id: 'smash', icon: '✊', title: { camera: 'Make a fist to smash', mouse: 'Right click to smash', touch: 'Tap to smash' },
    text: { camera: 'Hold your open hand over them, then close it.', mouse: 'Or a quick click, or Space. The fist falls on the ring.', touch: 'Tap the imps, or use the red button.' } },
];

/** Four short lessons, one gesture each. With a camera they also tune the gesture thresholds. */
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
  private lastFrameT = 0;
  private game: Game;
  private engine: HandEngine | null;

  constructor(game: Game, engine: HandEngine | null) {
    this.game = game;
    this.engine = engine;
    this.steps = STEPS.filter((s) => engine || s.id !== 'palm');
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
    if (id === 'smash') this.actors = [g.add('grunt', -1, 5.1), g.add('grunt', -0.1, 5.7), g.add('grunt', -1.4, 6)];
    for (const c of this.actors) { c.heading = 0; g.fx.dust(c.pos.x, c.pos.z, 0.2, 14, 1); }
  }

  news(n: GameNews) {
    const id = this.step?.id;
    if (this.wait > 0) return;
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
    if (id === 'job') this.progress = this.game.heldOne?.kind === 'villager' ? 0.55 : 0;
    if (id === 'throw') {
      this.progress = this.game.heldOne?.enemy ? 0.55 : 0;
      // The imp may wander out of play, always keep one to throw.
      if (!this.game.creatures.some((c) => c.enemy && c.state !== 'drown' && c.state !== 'flat')) this.setScene('throw');
    }
    if (id === 'smash' && !this.game.creatures.some((c) => c.enemy && c.state !== 'drown' && c.state !== 'flat')) this.setScene('smash');
  }

  /** Where the lesson wants the player to look, on the ground. */
  get spot(): { x: number; y: number; z: number } | null {
    const id = this.step?.id, g = this.game;
    if (this.wait > 0) return null;
    if (id === 'job') {
      if (g.heldOne) return { x: TOWER.x, y: TOWER.top + 1, z: TOWER.z };
      const v = g.creatures.filter((c) => c.kind === 'villager' && c.grabbable).sort((a, b) => Math.hypot(a.pos.x, a.pos.z - 3) - Math.hypot(b.pos.x, b.pos.z - 3))[0];
      return v ? { x: v.pos.x, y: v.pos.y + 1.2, z: v.pos.z } : null;
    }
    if (id === 'throw' || id === 'smash') {
      const c = this.actors.find((a) => a.grabbable && a.state !== 'gone');
      return c && !g.heldOne ? { x: c.pos.x, y: c.pos.y + 1.3, z: c.pos.z } : null;
    }
    return null;
  }

  private finish() {
    this.done = true;
    if (this.engine && this.closedGap < 1 && this.fistPeak > 0) this.engine.thresholds = personalThresholds(this.openGap, this.closedGap, this.fistPeak);
  }
}
