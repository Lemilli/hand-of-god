import { type Gesture, type GestureEvent, type HandState, velocity } from './gestures.ts';

const TAP_MS = 220, TAP_PX = 14, HOLD_ALL_MS = 150;

/**
 * Mouse and touch, reported with the same events as the camera hand.
 * Press and drag is a pinch. Holding on empty ground raises the open palm, the shield.
 * Shift turns the hand on its edge. Holding the right button, or a second finger, closes the whole hand.
 * A quick tap, a quick right click, Space or the Slap button is a slap.
 */
export class PointerInput {
  events: GestureEvent[] = [];
  /** Asked at press time, so a press on empty ground does not play a grab. */
  canGrab: (x: number, y: number) => boolean = () => true;
  touch = false;
  /** A button or a finger is down. */
  get pressed() { return !!this.down; }
  private el: HTMLElement;
  private x = 0.5;
  private y = 0.6;
  private present = false;
  private gesture: Gesture = 'open';
  private history: { t: number; x: number; y: number }[] = [];
  private down: { id: number; t: number; px: number; py: number; moved: boolean; all: boolean } | null = null;
  private edge = false;
  private off = new AbortController();

  constructor(el: HTMLElement) {
    this.el = el;
    const o = { signal: this.off.signal };
    el.addEventListener('pointermove', (e) => this.move(e), o);
    el.addEventListener('pointerdown', (e) => this.press(e), o);
    addEventListener('pointerup', (e) => this.release(e), o);
    addEventListener('pointercancel', (e) => this.release(e), o);
    el.addEventListener('contextmenu', (e) => e.preventDefault(), o);
    addEventListener('keyup', (e) => { if (e.key === 'Shift') this.edge = false; }, o);
    addEventListener('keydown', (e) => {
      if (e.key === 'Shift') this.edge = true;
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
    if (this.down) { this.closeHand(); return; }
    this.history = [];
    this.place(e);
    if (e.button !== 0 && e.button !== 2) return;
    this.down = { id: e.pointerId, t: performance.now(), px: e.clientX, py: e.clientY, moved: false, all: e.button === 2 };
    if (!this.down.all && this.canGrab(this.x, this.y)) { this.gesture = 'pinch'; this.emit('pinchStart'); }
  }

  private release(e: PointerEvent) {
    if (!this.down || e.pointerId !== this.down.id) return;
    const tap = performance.now() - this.down.t < TAP_MS && !this.down.moved && e.type === 'pointerup';
    this.down = null;
    if (this.gesture === 'fist') {
      this.gesture = 'open';
      this.emit('fistEnd', velocity(this.history, performance.now(), 130));
      return;
    }
    if (this.gesture === 'pinch') {
      this.gesture = 'open';
      if (tap) this.emit('pinchCancel');
      else this.emit('pinchEnd', velocity(this.history, performance.now(), 130));
    }
    if (tap) this.smash();
  }

  private closeHand() {
    if (this.gesture === 'fist') return;
    this.gesture = 'fist';
    this.emit('fistStart');
  }

  smash() {
    if (this.gesture !== 'open') return;
    this.emit('slap');
  }

  sample(t: number): HandState {
    if (this.down?.all && this.gesture !== 'fist' && (this.down.moved || t - this.down.t > HOLD_ALL_MS)) this.closeHand();
    const v = velocity(this.history, t, 90);
    const free = this.present && this.gesture === 'open';
    return {
      present: this.present, gesture: this.present ? (free && this.edge ? 'blade' : this.gesture) : 'none', x: this.x, y: this.y,
      vx: v.vx, vy: v.vy, metrics: null, frame: null, anchor: { x: 0, y: 0 }, lostFor: 0,
      palm: free && !this.edge && !!this.down && !this.down.all && (this.down.moved || t - this.down.t > HOLD_ALL_MS),
    };
  }

  drain() { const e = this.events; this.events = []; return e; }

  private emit(type: GestureEvent['type'], v = { vx: 0, vy: 0 }) {
    this.events.push({ type, x: this.x, y: this.y, ...v });
  }
}
