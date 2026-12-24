import { type Gesture, type GestureEvent, type HandState, velocity } from './gestures.ts';

const TAP_MS = 220, TAP_PX = 14;

/**
 * Mouse and touch, reported with the same events as the camera hand.
 * Press and drag is a pinch. A quick tap, right click, Space or the Smash button is a fist.
 */
export class PointerInput {
  events: GestureEvent[] = [];
  /** Asked at press time, so a press on empty ground does not play a grab. */
  canGrab: (x: number, y: number) => boolean = () => true;
  touch = false;
  private el: HTMLElement;
  private x = 0.5;
  private y = 0.6;
  private present = false;
  private gesture: Gesture = 'open';
  private history: { t: number; x: number; y: number }[] = [];
  private down: { id: number; t: number; px: number; py: number; moved: boolean } | null = null;
  private fistUntil = 0;
  private off = new AbortController();

  constructor(el: HTMLElement) {
    this.el = el;
    const o = { signal: this.off.signal };
    el.addEventListener('pointermove', (e) => this.move(e), o);
    el.addEventListener('pointerdown', (e) => this.press(e), o);
    addEventListener('pointerup', (e) => this.release(e), o);
    addEventListener('pointercancel', (e) => this.release(e), o);
    el.addEventListener('contextmenu', (e) => e.preventDefault(), o);
    addEventListener('keydown', (e) => {
      if (e.code === 'Space' && !e.repeat && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); this.smash(); }
    }, o);
  }

  dispose() { this.off.abort(); }

  private place(e: PointerEvent) {
    const r = this.el.getBoundingClientRect();
    this.x = (e.clientX - r.left) / r.width;
    this.y = (e.clientY - r.top) / r.height;
    this.touch = e.pointerType === 'touch';
    this.present = true;
    this.history.push({ t: performance.now(), x: this.x, y: this.y });
    if (this.history.length > 60) this.history.shift();
  }

  private move(e: PointerEvent) {
    if (this.down && e.pointerId !== this.down.id) return;
    this.place(e);
    if (this.down && Math.hypot(e.clientX - this.down.px, e.clientY - this.down.py) > TAP_PX) this.down.moved = true;
  }

  private press(e: PointerEvent) {
    // A second finger smashes without letting go of the first.
    if (this.down) { if (this.gesture !== 'pinch') this.smash(); return; }
    this.history = [];
    this.place(e);
    if (e.button === 2) { this.smash(); return; }
    if (e.button !== 0) return;
    this.down = { id: e.pointerId, t: performance.now(), px: e.clientX, py: e.clientY, moved: false };
    if (this.canGrab(this.x, this.y)) { this.gesture = 'pinch'; this.emit('pinchStart'); }
  }

  private release(e: PointerEvent) {
    if (!this.down || e.pointerId !== this.down.id) return;
    const tap = performance.now() - this.down.t < TAP_MS && !this.down.moved && e.type === 'pointerup';
    this.down = null;
    if (this.gesture === 'pinch') {
      this.gesture = 'open';
      if (tap) this.emit('pinchCancel');
      else this.emit('pinchEnd', velocity(this.history, performance.now(), 130));
    }
    if (tap) this.smash();
  }

  smash() {
    if (this.gesture === 'pinch') return;
    this.gesture = 'fist';
    this.fistUntil = performance.now() + 260;
    this.emit('fistStart');
  }

  sample(t: number): HandState {
    if (this.gesture === 'fist' && t > this.fistUntil) { this.gesture = 'open'; this.emit('fistEnd'); }
    const v = velocity(this.history, t, 90);
    return {
      present: this.present, gesture: this.present ? this.gesture : 'none', x: this.x, y: this.y,
      vx: v.vx, vy: v.vy, metrics: null, frame: null, anchor: { x: 0, y: 0 }, lostFor: 0,
    };
  }

  drain() { const e = this.events; this.events = []; return e; }

  private emit(type: GestureEvent['type'], v = { vx: 0, vy: 0 }) {
    this.events.push({ type, x: this.x, y: this.y, ...v });
  }
}
