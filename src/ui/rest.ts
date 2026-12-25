import { PalmCalibrator } from '../input/calibration.ts';
import type { HandEngine, HandState } from '../input/gestures.ts';
import { $ } from './dom.ts';

const SECONDS = 15;
/** The palm must have been away this long, or the pause be over, before a raised palm means "ready". */
const AWAY = 1.5;

/**
 * A quiet minute between nights. It counts the rest down but never starts the night by itself: the
 * player does, with a button, with Space, or by raising an open palm. That also recalibrates the hand.
 */
export class Rest {
  private left = SECONDS;
  private away = 0;
  private palm = new PalmCalibrator(1100);
  private lastT = 0;
  private engine: HandEngine | null;
  private start: () => void;
  private started = false;

  constructor(engine: HandEngine | null, title: string, preview: string, start: () => void) {
    this.engine = engine;
    this.start = start;
    $('restTitle').textContent = title;
    $('restPreview').textContent = preview;
    $('restHow').textContent = engine ? 'Lower your hands and shake them loose. To begin, raise an open palm.' : 'Shake your hands loose. The night waits for you.';
  }

  go() {
    if (this.started) return;
    this.started = true;
    this.start();
  }

  update(dt: number, s: HandState) {
    if (this.started) return;
    this.left = Math.max(0, this.left - dt);
    this.away = s.present ? this.away : this.away + dt;
    const k = this.left / SECONDS;
    $('restRing').style.background = `conic-gradient(#ffcf4a ${k * 360}deg, rgba(29, 35, 64, .12) 0)`;
    $('restCount').textContent = this.left > 0 ? String(Math.ceil(this.left)) : '✓';
    $('restState').textContent = this.left > 0 ? 'Resting' : 'Ready when you are';
    const armed = this.engine && (this.away > AWAY || this.left === 0);
    if (armed && s.metrics && s.frame && s.frame.t !== this.lastT) {
      this.lastT = s.frame.t;
      const cal = this.palm.add(s.present ? s.metrics : null, s.frame.t);
      if (cal) { this.engine!.calibration = cal; this.go(); }
    }
    $('restPalm').style.width = `${armed && s.present ? this.palm.progress * 100 : 0}%`;
  }
}
