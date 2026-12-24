import type { GestureEvent } from '../src/input/gestures.ts';
import { HandEngine } from '../src/input/gestures.ts';
import { type FrameOptions, syntheticFrame } from '../src/input/syntheticHand.ts';

/** Repeatable noise. */
export function rng(seed = 1) {
  let s = seed;
  return () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
}

export type Step = Partial<Omit<FrameOptions, 't'>> | null;

/** Plays a script of poses at a camera frame rate and collects events with their times. */
export class Player {
  engine = new HandEngine();
  t = 1000;
  events: (GestureEvent & { t: number })[] = [];
  base: Partial<FrameOptions> = {};
  random = rng(7);
  fps: number;

  constructor(base: Partial<FrameOptions> = {}, fps = 30) { this.base = base; this.fps = fps; }

  frame(step: Step) {
    this.t += 1000 / this.fps;
    this.engine.ingest(step && syntheticFrame({ fist: 0, pinch: 0, random: this.random, ...this.base, ...step, t: this.t }), this.t);
    for (const e of this.engine.drain()) this.events.push({ ...e, t: this.t });
    return this;
  }

  hold(step: Step, ms: number) {
    for (let i = 0; i < Math.round((ms * this.fps) / 1000); i++) this.frame(step);
    return this;
  }

  /** Moves every number from a to b over the given time. */
  move(a: NonNullable<Step>, b: NonNullable<Step>, ms: number) {
    const n = Math.max(1, Math.round((ms * this.fps) / 1000));
    for (let i = 1; i <= n; i++) {
      const step: Record<string, unknown> = { ...a };
      for (const [k, v] of Object.entries(b)) {
        const from = (a as Record<string, unknown>)[k] ?? (this.base as Record<string, unknown>)[k] ?? 0;
        step[k] = typeof v === 'number' ? (from as number) + (v - (from as number)) * (i / n) : v;
      }
      this.frame(step as Step);
    }
    return this;
  }

  names() { return this.events.map((e) => e.type); }
  count(type: GestureEvent['type']) { return this.events.filter((e) => e.type === type).length; }
  last(type: GestureEvent['type']) { return this.events.filter((e) => e.type === type).pop(); }
}
