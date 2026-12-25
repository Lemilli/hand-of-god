import { clamp, type HandFrame, lerp } from './landmarks.ts';
import { atEdge, gapOf, type HandMetrics, measureHand } from './metrics.ts';
import { OneEuro } from './oneEuro.ts';

/** blade is the open hand turned with its edge to the camera, like raising a hand at school. */
export type Gesture = 'none' | 'open' | 'relaxed' | 'pinch' | 'fist' | 'blade';

/**
 * pinch: two fingertips together hold one creature.
 * fist: the whole hand closed, holds everyone in the circle. It may grow out of a pinch.
 * slap: the open palm pushed to the camera.
 */
export interface GestureEvent {
  type: 'found' | 'lost' | 'pinchStart' | 'pinchEnd' | 'pinchCancel' | 'fistStart' | 'fistEnd' | 'slap';
  /** Game screen position, 0..1, x right, y down. */
  x: number; y: number;
  /** Screens per second. Set for pinchEnd and fistEnd: this is the throw. */
  vx: number; vy: number;
  /** pinchEnd and fistEnd: the hand disappeared instead of opening. */
  byLoss?: boolean;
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
  /** Effort needed for a slap, 1 is normal, less is easier. */
  slap: number;
}

export const DEFAULT_THRESHOLDS: Thresholds = { pinchStart: 0.36, release: 0.12, fistStart: 0.58, fistRelease: 0.28, slap: 1 };

/**
 * Growth of the hand in the picture, as a logarithm: 0.11 is a tenth bigger, for example from 50 to
 * 45 cm. On a real hand slaps gave 0.31 to 0.62, and anything else up to 0.12, but slowly. So a light
 * push is enough as long as it is quick: the rate is growth per second.
 */
export const SLAP = { growth: 0.11, rate: 0.85, fewFrames: 1.4, rateMs: 180, windowMs: 280, drawnIn: 0.07, gapShrink: 0.18, rearmMs: 450, quietMs: 260, afterGripMs: 350 };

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
  /**
   * The measured fingertip gap drifts while a held hand travels across the picture. The grip follows
   * a slow drift this fast and this far. Letting go is quicker, so it still stands out.
   */
  gripFollowMs: 1500,
  gripFollowMax: 0.05,
  /** Touching fingertips sometimes read as a gap of zero. Real ones are about 1 cm apart, centre to centre. */
  touching: 0.08,
  /** A small opening must last this long, because a held pinch wobbles. A clear one counts at once. */
  smallReleaseMs: 170,
  /** The 3D depth of the fingertips swings by this much while the hand travels, so only more than that counts. */
  deepSlack: 0.35,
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
  /** Palm size in picture heights, and whether the hand is open: for slaps. */
  size?: number; spread?: number; flat?: boolean; gap?: number;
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
  /** The palm is open on purpose: it can hold a shield. */
  palm: boolean;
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
  /** The game says whether something is held: then a lost hand gets more patience. */
  carrying = false;
  /** The edge-of-hand gesture is an experiment, so it has to be switched on. */
  blades = false;
  /** Live values for the playground: 1 means the gesture happens. */
  meters = { letGo: 0, closed: 0, slap: 0 };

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
  /** When the fingertips began to part. */
  private partedAt = 0;
  private slapReadyAt = 0;
  private gripEndedAt = -1e9;
  private fistEndedAt = -1e9;
  private pendingSince: Partial<Record<'pinch' | 'fist' | 'release' | 'unfist' | 'blade', number>> = {};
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
    }
    this.frame = frame;
    this.metrics = m;
    this.lastSeen = t;
    this.history.push({ t, x: raw.x, y: raw.y, size: m.size, spread: m.spread, bend: m.bend, gap: m.pinchGap, flat: looseOpen(m, this.thresholds) });
    while (this.history.length > 40) this.history.shift();
    this.x = this.fx.next(raw.x, t);
    this.y = this.fy.next(raw.y, t);
    const v = velocity(this.history, t, 90);
    this.vx = v.vx; this.vy = v.vy;

    if (!this.present) {
      this.present = true;
      // A hand that is only coming into view grows too.
      this.gripEndedAt = t;
      this.emit('found');
    }
    this.classify(m, t);
  }

  private miss(t: number) {
    if (!this.present) return;
    const lost = t - this.lastSeen;
    // A slap is fast and ends close to the camera, which often loses the hand before the end.
    if (this.state !== 'pinch' && this.state !== 'fist' && lost > 60) this.slap(this.lastSeen, true);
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
    this.emit('lost');
  }

  private classify(m: HandMetrics, t: number) {
    const th = this.thresholds;
    this.meters = { letGo: 0, closed: m.fist / th.fistStart, slap: 0 };
    const held = (key: keyof typeof this.pendingSince, on: boolean, sure: boolean) => {
      if (!on) { delete this.pendingSince[key]; return false; }
      const since = this.pendingSince[key] ??= t;
      return sure || t - since >= TIMING.confirmMs;
    };
    const throwV = () => velocity(this.history, t, TIMING.throwWindowMs + this.gap);

    if (this.state === 'fist') {
      // One finger is often misread for a few frames. A hand that opens opens at least two.
      const closed = [...m.curls].sort((a, b) => a - b)[1];
      this.tightest = Math.max(this.tightest, closed);
      const opened = this.tightest - closed;
      this.meters.letGo = opened / th.fistRelease;
      if (held('unfist', opened > th.fistRelease, false)) {
        this.fistEndedAt = this.gripEndedAt = t;
        this.state = 'relaxed';
        this.wide = this.calmGap = m.pinchGap;
        this.shut = 0;
        this.emit('fistEnd', throwV());
      }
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
      const clear = held('release', rise > th.release * 2 && !closing, rise > th.release * 4);
      if (rise <= th.release || closing) this.partedAt = 0;
      else this.partedAt ||= t;
      const waited = this.partedAt ? t - this.partedAt : 0;
      if (clear || waited >= TIMING.smallReleaseMs) {
        this.state = 'relaxed';
        this.wide = this.calmGap = m.pinchGap;
        this.gripEndedAt = t;
        this.pendingSince = {};
        // The throw happened when the fingers began to part, so look that much further back.
        this.emit('pinchEnd', velocity(this.history, t, TIMING.throwWindowMs + this.gap + waited));
      }
      return;
    }

    // Fingers often shake at the end of a slap, that is not a grab.
    // At the border of the picture a leaving hand looks like anything.
    const quiet = t < this.slapReadyAt - SLAP.rearmMs + SLAP.quietMs || atEdge(m.palm);
    if (fistNow && !quiet) { this.startFist(t); return; }
    this.calmGap += (m.pinchGap - this.calmGap) * 0.4;
    const closing = m.pinchGap < this.wide - 0.09 || this.calmGap < this.shut + 0.04;
    this.wide = Math.max(this.calmGap, this.wide - 0.004);
    const canPinch = t - this.fistEndedAt > TIMING.afterFistMs && m.fist < th.fistStart && closing && !quiet;
    if (held('pinch', canPinch && m.pinchGap < th.pinchStart, m.pinchGap < th.pinchStart * 0.75 && m.fist < 0.4)) {
      this.state = 'pinch';
      const finger = m.gaps[1].flat + m.gaps[1].deep < (m.gaps[0].flat + m.gaps[0].deep) * 0.8 ? 1 : 0;
      const { flat, deep } = m.gaps[finger];
      this.grip = { finger, flat, deep, flat0: flat, deep0: deep };
      this.shut = gapOf({ flat, deep });
      this.partedAt = 0;
      this.pendingSince = {};
      this.emit('pinchStart');
      return;
    }
    this.slap(t, false);
    // The palm looks thin from its edge. Two limits, so it does not flicker between them.
    if (this.blades && !quiet && held('blade', m.width < (this.state === 'blade' ? 0.5 : 0.36) && m.fist < 0.35 && m.curls[1] < 0.5, this.state === 'blade')) {
      this.state = 'blade';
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
      // Down in small steps, so one wrong frame cannot pull the grip far.
      if (v < g[key]) { g[key] += Math.max(-0.05, (v - g[key]) * 0.5); g[floor] = Math.min(g[floor], g[key]); }
      else g[key] = Math.min(g[floor] + TIMING.gripFollowMax, g[key] + (v - g[key]) * (1 - Math.exp(-dt / TIMING.gripFollowMs)));
    }
    const rise = Math.max(now.flat - Math.max(g.flat, TIMING.touching), now.deep - Math.max(g.deep, TIMING.touching) - TIMING.deepSlack);
    // The grip itself follows the lowest values, this is the average one.
    if (rise < this.thresholds.release) this.shut += (gapOf(now) - this.shut) * 0.25;
    return rise;
  }

  private bendBefore(t: number, ms: number) {
    return this.history.find((s) => t - s.t <= ms)?.bend ?? 9;
  }

  /**
   * An open palm pushed to the camera: the hand quickly gets bigger in the picture.
   * Nothing else does that, and an open hand never holds anything, so it cannot clash with a grab.
   */
  private slap(t: number, vanished: boolean) {
    const h = this.history, now = h[h.length - 1];
    // A hand that has just let go is still unfolding, and that looks like growing.
    if (!now?.flat || t < this.slapReadyAt || t - this.gripEndedAt < SLAP.afterGripMs) return;
    const k = this.thresholds.slap * (vanished ? 0.75 : 1);
    // Only the unbroken stretch of open-hand frames counts: opening the fingers changes the size too.
    const run: Sample[] = [];
    for (let i = h.length - 1; i >= 0 && h[i].flat && now.t - h[i].t <= SLAP.windowMs; i--) run.push(h[i]);
    if (run.length < 2 || now.t - run[run.length - 1].t < 60) return;
    const small = run.reduce((a, b) => (b.spread! < a.spread! ? b : a));
    // Reaching forward while the fingers draw in is the start of a grab.
    const drawnIn = now.bend! - small.bend! > SLAP.drawnIn || small.gap! - now.gap! > SLAP.gapShrink;
    const growth = Math.log(now.spread! / small.spread!);
    const rate = slope(run.filter((s) => now.t - s.t <= SLAP.rateMs || s === run[1]));
    // A slow camera gives few frames, and then noise weighs more.
    const need = SLAP.growth * k * (run.length < 6 ? SLAP.fewFrames : 1);
    this.meters.slap = drawnIn ? 0 : Math.max(0, growth) / need;
    if (drawnIn || growth < need || rate < SLAP.rate * k) return;
    this.slapReadyAt = t + SLAP.rearmMs;
    // Aim where the push began: the push itself drags the cursor away from the target.
    this.events.push({ type: 'slap', x: small.x, y: small.y, vx: 0, vy: 0 });
  }

  private startFist(t: number) {
    // Curling the fingers drags the cursor, so aim where the hand was just before.
    const before = this.history.filter((s) => t - s.t >= 90 && t - s.t < 260).pop();
    this.state = 'fist';
    this.tightest = 0;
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
      palm: this.present && (this.state === 'open' || this.state === 'relaxed') && !!this.metrics && looseOpen(this.metrics, this.thresholds),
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

/** Growth per second: a straight line through the logarithm of the size, steadier than two points. */
function slope(v: Sample[]) {
  const n = v.length, mt = v.reduce((a, s) => a + s.t, 0) / n, ms = v.reduce((a, s) => a + Math.log(s.spread!), 0) / n;
  let up = 0, down = 0;
  for (const s of v) { up += (s.t - mt) * (Math.log(s.spread!) - ms); down += (s.t - mt) ** 2; }
  return down ? (up / down) * 1000 : 0;
}

/** Open enough for a slap: not a pinch and not closing. Relaxed, half bent fingers are fine. */
const looseOpen = (m: HandMetrics, th: Thresholds) => m.curls[0] < 0.5 && m.fist < 0.35 && m.pinchGap > th.pinchStart + 0.08;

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
