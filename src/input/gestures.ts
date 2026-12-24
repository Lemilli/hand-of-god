import { clamp, type HandFrame, lerp } from './landmarks.ts';
import { type HandMetrics, measureHand } from './metrics.ts';
import { OneEuro } from './oneEuro.ts';

export type Gesture = 'none' | 'open' | 'relaxed' | 'pinch' | 'fist';

/**
 * pinch: two fingertips together hold one creature.
 * fist: the whole hand closed, holds everyone in the circle. It may grow out of a pinch.
 * punch: a closed hand swung down or pushed to the camera.
 */
export interface GestureEvent {
  type: 'found' | 'lost' | 'pinchStart' | 'pinchEnd' | 'pinchCancel' | 'fistStart' | 'fistEnd' | 'punch';
  /** Game screen position, 0..1, x right, y down. */
  x: number; y: number;
  /** Screens per second. Set for pinchEnd and fistEnd: this is the throw. */
  vx: number; vy: number;
  /** pinchEnd and fistEnd: the hand disappeared instead of opening. */
  byLoss?: boolean;
  /** punch only. */
  way?: 'down' | 'camera';
}

export interface Thresholds {
  /** Fingertip gap that starts a pinch, in palm lengths. */
  pinchStart: number;
  /**
   * A pinch ends when the fingertips part by this much from where they were while holding.
   * It is relative, because "touching" reads differently for every hand and camera angle.
   * 0.12 of a palm is about 1 cm.
   */
  release: number;
  /** How closed the hand must be to grab everyone. */
  fistStart: number;
  /** The hand counts as open when it opens by this much from its tightest point. */
  fistRelease: number;
  /** Effort needed for a punch, 1 is normal, less is easier. */
  punch: number;
}

export const DEFAULT_THRESHOLDS: Thresholds = { pinchStart: 0.36, release: 0.12, fistStart: 0.58, fistRelease: 0.28, punch: 1 };

/** Punch speeds, in palm lengths per second (a palm is about 9 cm) and in growth of the hand. */
const PUNCH = { down: 7, travel: 0.5, growth: 0.2, growthRate: 1.2, rearmMs: 260 };

export const TIMING = {
  /** A borderline gesture must repeat for this long. A clear one starts at once. */
  confirmMs: 28,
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

interface Sample {
  t: number; x: number; y: number;
  /** Palm centre and size in the picture, for punches. Units are picture heights. */
  px?: number; py?: number; size?: number;
  bend?: number;
}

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
  /** The game says whether something is held: then a punch waits for the end of the swing. */
  carrying = false;
  /** Live values for the playground: 1 means the gesture happens. */
  meters = { letGo: 0, closed: 0, punch: 0 };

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
  /** What "closed" looks like in the current pinch, and which finger holds. */
  private grip = { finger: 0, flat: 0, deep: 0, flat0: 0, deep0: 0 };
  /** Widest gap since the last pinch: fingers must close again before the next one. */
  private wide = 1;
  /** Gap of the last pinch while it held. Coming back to it is a new pinch. */
  private shut = 0;
  /** Gap averaged over a few frames, for that comparison. */
  private calmGap = 1;
  private tightest = 0;
  private fistSince = 0;
  private swing: { way: 'down' | 'camera'; x: number; y: number; peak: number; firedAt: number } | null = null;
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
      this.wide = this.calmGap = 1;
      this.shut = 0;
      this.swing = null;
    }
    this.frame = frame;
    this.metrics = m;
    this.lastSeen = t;
    this.history.push({ t, x: raw.x, y: raw.y, px: m.palm.x * frame.aspect, py: m.palm.y, size: m.size, bend: m.bend });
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
    // A punch is fast, so the camera often loses the hand before the end of it.
    if (this.state === 'fist' && lost > 90) this.punch(this.lastSeen, true);
    const holding = this.state === 'pinch' || (this.state === 'fist' && this.carrying);
    if (lost < (holding ? TIMING.graceHoldingMs : TIMING.graceMs)) return;
    if (this.state === 'pinch' || this.state === 'fist') {
      // Fast hands blur and vanish exactly at the throw, so finish the throw the player started.
      const v = velocity(this.history, this.lastSeen, TIMING.throwWindowMs);
      const fast = Math.hypot(v.vx, v.vy) > TIMING.fastLoss;
      this.emit(this.state === 'pinch' ? 'pinchEnd' : 'fistEnd', fast ? v : { vx: 0, vy: 0 }, true);
    }
    this.state = 'none';
    this.present = false;
    this.vx = this.vy = 0;
    this.offset = null;
    this.swing = null;
    this.emit('lost');
  }

  private classify(m: HandMetrics, t: number) {
    const th = this.thresholds;
    this.meters = { letGo: 0, closed: m.fist / th.fistStart, punch: 0 };
    const held = (key: keyof typeof this.pendingSince, on: boolean, sure: boolean) => {
      if (!on) { delete this.pendingSince[key]; return false; }
      const since = this.pendingSince[key] ??= t;
      return sure || t - since >= TIMING.confirmMs;
    };
    const throwV = () => velocity(this.history, t, TIMING.throwWindowMs + this.gap);

    if (this.state === 'fist') {
      this.tightest = Math.max(this.tightest, m.fist);
      const opened = this.tightest - m.fist;
      this.meters.letGo = opened / th.fistRelease;
      if (held('unfist', opened > th.fistRelease, opened > th.fistRelease * 1.7)) {
        this.fistEndedAt = t;
        this.state = 'relaxed';
        this.wide = this.calmGap = m.pinchGap;
        this.shut = 0;
        this.swing = null;
        this.emit('fistEnd', throwV());
        return;
      }
      this.punch(t, false);
      return;
    }

    // Always two frames: recognition sometimes shows a tight pinch as a fist for one frame.
    const fistNow = held('fist', m.fist > th.fistStart, false);

    if (this.state === 'pinch') {
      // Squeezing the whole hand turns "hold one" into "hold everyone near".
      if (fistNow) { this.startFist(t); return; }
      const rise = this.gripRise(m, t);
      this.meters.letGo = rise / th.release;
      // On the way to a fist the fingertips slide apart too. That is closing, not letting go.
      const closing = m.bend - this.bendBefore(t, 170) > 0.05;
      if (held('release', rise > th.release && !closing, rise > th.release * 2.5)) {
        this.state = 'relaxed';
        this.wide = this.calmGap = m.pinchGap;
        this.pendingSince = {};
        this.emit('pinchEnd', throwV());
      }
      return;
    }

    if (fistNow) { this.startFist(t); return; }
    this.calmGap += (m.pinchGap - this.calmGap) * 0.4;
    const closing = m.pinchGap < this.wide - 0.09 || this.calmGap < this.shut + 0.04;
    this.wide = Math.max(this.calmGap, this.wide - 0.004);
    const canPinch = t - this.fistEndedAt > TIMING.afterFistMs && m.fist < th.fistStart && closing;
    if (held('pinch', canPinch && m.pinchGap < th.pinchStart, m.pinchGap < th.pinchStart * 0.75 && m.fist < 0.4)) {
      this.state = 'pinch';
      const finger = m.gaps[1].flat + m.gaps[1].deep < (m.gaps[0].flat + m.gaps[0].deep) * 0.8 ? 1 : 0;
      const { flat, deep } = m.gaps[finger];
      this.grip = { finger, flat, deep, flat0: flat, deep0: deep };
      this.shut = 0.5 * (flat + deep);
      this.pendingSince = {};
      this.emit('pinchStart');
      return;
    }
    const flat = Math.max(...m.curls) < 0.35 && m.pinchGap > th.pinchStart + 0.2;
    this.state = flat ? 'open' : 'relaxed';
  }

  /**
   * How far the fingertips have parted since they were together. The picture sees a sideways
   * opening, 3D sees one towards the camera, so the larger of the two counts.
   */
  private gripRise(m: HandMetrics, t: number): number {
    const g = this.grip, now = m.gaps[g.finger];
    const dt = Math.min(100, t - (this.history[this.history.length - 2]?.t ?? t));
    for (const [key, floor] of [['flat', 'flat0'], ['deep', 'deep0']] as const) {
      const v = now[key];
      if (v < g[key]) { g[key] += (v - g[key]) * 0.5; g[floor] = Math.min(g[floor], g[key]); }
      // Fingers relax a little on a long carry. Follow that slowly, and only a little.
      else g[key] = Math.min(g[floor] + 0.05, g[key] + (v - g[key]) * (1 - Math.exp(-dt / 1500)));
    }
    const rise = Math.max(now.flat - g.flat, now.deep - g.deep);
    // The grip itself follows the lowest values, this is the average one.
    if (rise < this.thresholds.release) this.shut += (0.5 * (now.flat + now.deep) - this.shut) * 0.25;
    return rise;
  }

  private bendBefore(t: number, ms: number) {
    return this.history.find((s) => t - s.t <= ms)?.bend ?? 9;
  }

  /** Looks for a closed hand swung down or pushed to the camera. */
  private punch(t: number, vanished: boolean) {
    const h = this.history, now = h[h.length - 1];
    if (!now?.size || now.py === undefined || now.px === undefined) return;
    const k = this.thresholds.punch * (vanished ? 0.75 : 1);
    const recent = h.filter((s) => now.t - s.t <= 230);
    const back = recent.filter((s) => now.t - s.t >= 60 && now.t - s.t <= 135)[0];
    if (!back) return;
    const dt = (now.t - back.t) / 1000;
    const down = (now.py - back.py!) / now.size / dt, side = Math.abs(now.px - back.px!) / now.size / dt;
    const top = recent.reduce((a, b) => (b.py! < a.py! ? b : a));
    // The palm changes its shape while the hand closes, so size counts only after that.
    const shut = recent.filter((s) => s.t >= this.fistSince + 60);
    const small = shut.length ? shut.reduce((a, b) => (b.size! < a.size! ? b : a)) : now;
    const rate = back.t >= this.fistSince + 60 ? Math.log(now.size / back.size!) / dt : 0;

    this.meters.punch = Math.max(down / PUNCH.down, Math.log(now.size / small.size!) / PUNCH.growth, 0) / k;
    if (this.swing) {
      const s = this.swing, speed = s.way === 'down' ? down : rate, need = s.way === 'down' ? PUNCH.down : PUNCH.growthRate;
      s.peak = Math.max(s.peak, speed);
      if (!s.firedAt && (vanished || speed < s.peak * 0.45)) this.firePunch(t);
      else if (s.firedAt && speed < need * 0.3 && t - s.firedAt > PUNCH.rearmMs) this.swing = null;
      return;
    }
    const isDown = down > PUNCH.down * k && down > side * 1.2 && (now.py - top.py!) / now.size > PUNCH.travel * k;
    const isPush = Math.log(now.size / small.size!) > PUNCH.growth * k && rate > PUNCH.growthRate * k;
    if (!isDown && !isPush) return;
    // Aim where the swing began: the swing itself drags the cursor away from the target.
    const from = isDown ? top : small;
    this.swing = { way: isDown ? 'down' : 'camera', x: from.x, y: from.y, peak: isDown ? down : rate, firedAt: 0 };
    // An empty fist hits at once. A full one waits, because opening it now would be a throw.
    if (!this.carrying || vanished) this.firePunch(t);
  }

  private firePunch(t: number) {
    const s = this.swing!;
    s.firedAt = t;
    this.events.push({ type: 'punch', x: s.x, y: s.y, vx: 0, vy: 0, way: s.way });
  }

  private startFist(t: number) {
    // Curling the fingers drags the cursor, so aim where the hand was just before.
    const before = this.history.filter((s) => t - s.t >= 90 && t - s.t < 260).pop();
    this.state = 'fist';
    this.fistSince = t;
    this.tightest = 0;
    this.swing = null;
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
