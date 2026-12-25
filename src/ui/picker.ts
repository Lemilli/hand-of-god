import { paintHand } from '../game/handShape.ts';
import type { GestureEvent, HandState } from '../input/gestures.ts';
import { $ } from './dom.ts';

/** Seconds an open hand has to stay on a card. Long, so nobody picks while reading. */
const HOLD = 2.4;
/** Nothing can be taken in the first moment: the hand is still busy with the end of the night. */
const CALM = 0.9;

/**
 * Lets a camera hand press things on a flat screen: grab one with a pinch or a fist, or hold the
 * palm over it until the ring is full.
 */
export class HandPicker {
  onHover: (() => void) | null = null;
  private things: HTMLElement[];
  private over: HTMLElement | null = null;
  private fill = 0;
  private age = 0;
  /** Where the hand was at the start. Holding works only after it has moved: a resting hand picks nothing. */
  private start: { x: number; y: number } | null = null;
  private moved = false;
  private painted = '';
  private done = false;

  private again: HTMLElement | undefined;

  constructor(things: HTMLElement[], again?: HTMLElement) { this.things = things; this.again = again; }

  update(dt: number, s: HandState, events: GestureEvent[]) {
    this.age += dt;
    const cursor = $('cursor'), x = s.x * innerWidth, y = s.y * innerHeight;
    cursor.hidden = !s.present || this.done;
    if (cursor.hidden) { this.hover(null); this.fill = 0; return; }
    const left = s.frame?.handed === 'Left';
    if (this.painted !== String(left)) { this.painted = String(left); paintHand(cursor.querySelector('canvas')!, left, '#ffd061', '#1d2340', 22); }
    cursor.style.transform = `translate(${x}px, ${y}px)`;
    cursor.classList.toggle('shut', s.gesture === 'pinch' || s.gesture === 'fist');
    this.start ??= { x: s.x, y: s.y };
    if (Math.hypot(s.x - this.start.x, s.y - this.start.y) > 0.08) this.moved = true;

    const at = this.things.map((e) => ({ e, r: e.getBoundingClientRect() }))
      .map(({ e, r }) => ({ e, d: Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom)) }))
      .filter((o) => o.d < 26).sort((a, b) => a.d - b.d)[0]?.e ?? null;
    if (at !== this.over) this.fill = 0;
    this.hover(at);
    const ready = this.age > CALM;
    this.fill = at && ready && this.moved && s.gesture !== 'none' ? this.fill + dt / HOLD : 0;
    cursor.style.setProperty('--fill', `${Math.min(1, this.fill) * 100}%`);
    if (at && ready && (this.fill >= 1 || events.some((e) => e.type === 'pinchStart' || e.type === 'fistStart'))) {
      if (at === this.again) { this.fill = 0; this.moved = false; this.start = { x: s.x, y: s.y }; } else this.stop();
      at.click();
    }
  }

  /** Hides the cursor for good. */
  stop() { this.done = true; $('cursor').hidden = true; this.hover(null); }

  private hover(e: HTMLElement | null) {
    if (e === this.over) return;
    // Over a card the hand turns to glass, so the text stays readable.
    $('cursor').classList.toggle('on', !!e);
    this.over?.classList.remove('over');
    e?.classList.add('over');
    if (e) this.onHover?.();
    this.over = e;
  }
}
