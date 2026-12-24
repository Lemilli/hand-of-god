import { clamp, type HandFrame, lerp } from './landmarks.ts';
import { type HandMetrics, measureHand } from './metrics.ts';
import { OneEuro } from './oneEuro.ts';

export type Gesture = 'none' | 'open' | 'relaxed' | 'pinch' | 'fist';

export interface GestureEvent {
  type: 'found' | 'lost' | 'pinchStart' | 'pinchEnd' | 'pinchCancel' | 'fistStart' | 'fistEnd';
  /** Game screen position, 0..1, x right, y down. */
  x: number; y: number;
  /** Screens per second. Set for pinchEnd: this is the throw. */
  vx: number; vy: number;
  /** pinchEnd only: the hand disappeared instead of opening. */
  byLoss?: boolean;
}

/** Thresholds are separate for start and end, so a gesture does not flicker on the border. */
export interface Thresholds { pinchStart: number; pinchEnd: number; fistStart: number; fistEnd: number }

export const DEFAULT_THRESHOLDS: Thresholds = { pinchStart: 0.36, pinchEnd: 0.56, fistStart: 0.7, fistEnd: 0.45 };

export const TIMING = {
  /** A borderline gesture must repeat for this long. A clear one starts at once. */
  confirmMs: 28,
  /** Closing into a fist passes through a pinch: within this time the pinch becomes a fist. */
  pinchToFistMs: 220,
  /** After a fist opens, ignore pinches for a moment. */
  afterFistMs: 140,
  /** How long the hand may vanish before it counts as lost. */
  graceMs: 300,
  /** Same while something is held: longer, so a bad frame never drops it. */
  graceHoldingMs: 520,
  /** Movement window used for the throw. */
  throwWindowMs: 170,
  /** Losing the hand faster than this (screens/s) counts as a throw, not a drop. */
  fastLoss: 1.1,
};

export interface Calibration {
  /** Palm length in image heights. */
  size: number;
  /** Comfortable centre of the hand in the camera image, 0..1, not mirrored. */
  cx: number; cy: number;
  /** From the palm centre to the cursor point in the image, 0..1: the thumb side is not the middle. */
  ox: number; oy: number;
}

/** Part of the camera image that maps to the whole game screen. */
export interface Reach { x0: number; x1: number; y0: number; y1: number }

/**
 * The palm must stay in frame even when the cursor is at the screen edge, so the box has margins
 * that grow with the hand. It is also limited to about 50 x 35 cm of real movement, which keeps
 * the arm from getting tired when the player sits far from the camera. Below a third of the
 * picture the camera noise would be magnified too much, so the box never gets smaller than that.
 */
export function reachBox(cal: Calibration, aspect: number): Reach {
  const s = clamp(cal.size, 0.06, 0.34);
  // Where the palm centre may go, then the same range for the cursor point.
  const side = Math.min(0.24, (0.6 * s) / aspect + 0.02);
  const top = Math.min(0.3, 0.85 * s + 0.02), bottom = Math.min(0.24, 0.65 * s + 0.02);
  const w = Math.min(1 - 2 * side, Math.max(0.34, (5.5 * s) / aspect));
  const h = Math.min(1 - top - bottom, Math.max(0.3, 3.8 * s));
  const x0 = clamp(cal.cx - w / 2, side + cal.ox, 1 - side + cal.ox - w);
  const y0 = clamp(cal.cy - h / 2, top + cal.oy, 1 - bottom + cal.oy - h);
  return { x0, x1: x0 + w, y0, y1: y0 + h };
}

interface Sample { t: number; x: number; y: number }

export interface HandState {
  present: boolean;
  gesture: Gesture;
  x: number; y: number;
  vx: number; vy: number;
  metrics: HandMetrics | null;
  frame: HandFrame | null;
  /** Cursor point inside the camera image, 0..1, not mirrored. */
  anchor: { x: number; y: number };
  /** ms since the last frame with a hand. */
  lostFor: number;
}

/**
 * Turns noisy landmarks into a stable cursor and clean gesture events.
 * Pure logic: no camera, no DOM. Time always comes from the caller.
 */
export class HandEngine {
  thresholds: Thresholds = { ...DEFAULT_THRESHOLDS };
  mirror = true;
  calibration: Calibration | null = null;
  events: GestureEvent[] = [];

  private fx = new OneEuro();
  private fy = new OneEuro();
  private state: Gesture = 'none';
  private present = false;
  private frame: HandFrame | null = null;
  private metrics: HandMetrics | null = null;
  private lastSeen = -1e9;
  private x = 0.5;
  private y = 0.5;
  private vx = 0;
  private vy = 0;
  /** From palm centre to the pinch point, in palm lengths. Slow on purpose: see anchor(). */
  private offset: { x: number; y: number } | null = null;
  private history: Sample[] = [];
  private gap = 0;
  private pinchSince = 0;
  private fistEndedAt = -1e9;
  private pendingSince: Partial<Record<'pinch' | 'fist' | 'release' | 'unfist', number>> = {};
  private jump: Sample | null = null;
  private autoSize = 0;
  private anchor = { x: 0.5, y: 0.5 };

  /** Feed every camera result. Pass null when no hand was found. */
  ingest(frame: HandFrame | null, t: number) {
    if (!frame) { this.miss(t); return; }
    const m = measureHand(frame);
    this.gap = this.present ? t - this.lastSeen : 0;
    const raw = this.toScreen(frame, m);

    // One frame that teleports is a false detection. Two in a row at the same place are real.
    if (this.present) {
      const last = this.history[this.history.length - 1];
      const dt = Math.max(0.016, (t - (last?.t ?? t)) / 1000);
      const far = last && Math.hypot(raw.x - last.x, raw.y - last.y) > Math.max(0.3, 14 * dt);
      if (far && !(this.jump && Math.hypot(raw.x - this.jump.x, raw.y - this.jump.y) < 0.3)) {
        this.jump = { t, x: raw.x, y: raw.y };
        this.miss(t);
        return;
      }
      if (far) { this.fx.reset(); this.fy.reset(); this.history = []; }
    }
    this.jump = null;

    if (!this.present) {
      this.fx.reset(); this.fy.reset(); this.history = [];
      this.pendingSince = {};
      this.state = 'relaxed';
    }
    this.frame = frame;
    this.metrics = m;
    this.lastSeen = t;
    this.history.push({ t, x: raw.x, y: raw.y });
    while (this.history.length > 40) this.history.shift();
    this.x = this.fx.next(raw.x, t);
    this.y = this.fy.next(raw.y, t);
    const v = velocity(this.history, t, 90);
    this.vx = v.vx; this.vy = v.vy;

    if (!this.present) { this.present = true; this.emit('found'); }
    this.classify(m, t);
  }

  private miss(t: number) {
    if (!this.present) return;
    const lost = t - this.lastSeen;
    const holding = this.state === 'pinch';
    if (lost < (holding ? TIMING.graceHoldingMs : TIMING.graceMs)) return;
    if (holding) {
      // Fast hands blur and vanish exactly at the throw, so finish the throw the player started.
      const v = velocity(this.history, this.lastSeen, TIMING.throwWindowMs);
      const fast = Math.hypot(v.vx, v.vy) > TIMING.fastLoss;
      this.emit('pinchEnd', fast ? v : { vx: 0, vy: 0 }, true);
    } else if (this.state === 'fist') {
      this.emit('fistEnd');
    }
    this.state = 'none';
    this.present = false;
    this.vx = this.vy = 0;
    this.offset = null;
    this.emit('lost');
  }

  private classify(m: HandMetrics, t: number) {
    const th = this.thresholds;
    const held = (key: keyof typeof this.pendingSince, on: boolean, sure: boolean) => {
      if (!on) { delete this.pendingSince[key]; return false; }
      const since = this.pendingSince[key] ??= t;
      return sure || t - since >= TIMING.confirmMs;
    };

    const fistNow = held('fist', m.fist > th.fistStart, m.fist > lerp(th.fistStart, 1, 0.5));

    if (this.state === 'fist') {
      if (held('unfist', m.fist < th.fistEnd, m.fist < th.fistEnd * 0.6)) {
        this.fistEndedAt = t;
        this.state = 'relaxed';
        this.emit('fistEnd');
      }
      return;
    }

    if (this.state === 'pinch') {
      if (fistNow && t - this.pinchSince < TIMING.pinchToFistMs) {
        this.emit('pinchCancel');
        this.startFist(t);
        return;
      }
      // Squeezing harder turns a pinch into a fist shape: that is still a grip.
      const gripping = m.pinchGap < th.pinchEnd || m.fist > th.fistEnd;
      if (held('release', !gripping, m.pinchGap > th.pinchEnd * 1.3)) {
        const v = velocity(this.history, t, TIMING.throwWindowMs + this.gap);
        this.state = 'relaxed';
        this.emit('pinchEnd', v);
      }
      return;
    }

    if (fistNow) { this.startFist(t); return; }
    const canPinch = t - this.fistEndedAt > TIMING.afterFistMs && m.fist < th.fistStart;
    if (held('pinch', canPinch && m.pinchGap < th.pinchStart, m.pinchGap < th.pinchStart * 0.75 && m.fist < 0.4)) {
      this.state = 'pinch';
      this.pinchSince = t;
      this.pendingSince = {};
      this.emit('pinchStart');
      return;
    }
    const flat = Math.max(...m.curls) < 0.35 && m.pinchGap > th.pinchEnd;
    this.state = flat ? 'open' : 'relaxed';
  }

  private startFist(t: number) {
    // Curling the fingers drags the cursor, so aim where the hand was just before.
    const before = this.history.filter((s) => t - s.t >= 90 && t - s.t < 260).pop();
    this.state = 'fist';
    this.pendingSince = {};
    this.events.push({ type: 'fistStart', x: before?.x ?? this.x, y: before?.y ?? this.y, vx: 0, vy: 0 });
  }

  /**
   * Cursor = palm centre + slow offset to the fingertips. The palm is the steadiest part of the
   * hand, and opening the fingers to throw does not shift it.
   */
  private toScreen(f: HandFrame, m: HandMetrics) {
    const want = {
      x: ((m.pinchPoint.x - m.palm.x) * f.aspect) / m.size,
      y: (m.pinchPoint.y - m.palm.y) / m.size,
    };
    if (!this.offset) this.offset = want;
    else if (this.state !== 'pinch' && this.state !== 'fist' && m.fist < 0.35) {
      const k = 1 - Math.exp(-Math.min(100, f.t - (this.frame?.t ?? f.t)) / 250);
      this.offset = { x: lerp(this.offset.x, want.x, k), y: lerp(this.offset.y, want.y, k) };
    }
    this.autoSize = this.autoSize ? lerp(this.autoSize, m.size, 0.02) : m.size;
    const ox = (this.offset.x * this.autoSize) / f.aspect, oy = this.offset.y * this.autoSize;
    const cal = this.calibration ?? { size: this.autoSize, cx: 0.5 + ox, cy: 0.5 + oy, ox, oy };
    const box = reachBox(cal, f.aspect);
    const ix = m.palm.x + (this.offset.x * m.size) / f.aspect;
    const iy = m.palm.y + this.offset.y * m.size;
    this.anchor = { x: ix, y: iy };
    const u = (ix - box.x0) / (box.x1 - box.x0);
    const v = (iy - box.y0) / (box.y1 - box.y0);
    return { x: clamp(this.mirror ? 1 - u : u, -0.05, 1.05), y: clamp(v, -0.05, 1.05) };
  }

  /** Cursor for drawing at time t: slightly predicted to hide camera and recognition delay. */
  sample(t: number): HandState {
    const age = clamp(t - this.lastSeen, 0, 1e6);
    const lead = Math.min(age, 60) / 1000;
    const speed = Math.hypot(this.vx, this.vy);
    const trust = clamp((speed - 0.15) / 0.5, 0, 1);
    return {
      present: this.present,
      gesture: this.present ? this.state : 'none',
      x: clamp(this.x + this.vx * lead * trust, -0.05, 1.05),
      y: clamp(this.y + this.vy * lead * trust, -0.05, 1.05),
      vx: this.vx, vy: this.vy,
      metrics: this.metrics, frame: this.frame, anchor: this.anchor,
      lostFor: this.present ? age : Infinity,
    };
  }

  drain(): GestureEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  private emit(type: GestureEvent['type'], v = { vx: this.vx, vy: this.vy }, byLoss = false) {
    this.events.push({ type, x: this.x, y: this.y, ...v, ...(byLoss ? { byLoss } : {}) });
  }
}

/** Fastest steady movement inside the window, so a hand that brakes on release still throws. */
export function velocity(history: Sample[], now: number, windowMs: number): { vx: number; vy: number } {
  const pts = history.filter((s) => now - s.t <= windowMs);
  let best = { vx: 0, vy: 0 }, bestSpeed = 0;
  for (let i = 0; i < pts.length; i++) {
    for (let j = i + 1; j < pts.length; j++) {
      const dt = (pts[j].t - pts[i].t) / 1000;
      // Spans under 45 ms are mostly noise.
      if (dt < 0.045) continue;
      const vx = (pts[j].x - pts[i].x) / dt, vy = (pts[j].y - pts[i].y) / dt;
      const speed = Math.hypot(vx, vy);
      if (speed > bestSpeed) { bestSpeed = speed; best = { vx, vy }; }
      break;
    }
  }
  return best;
}
