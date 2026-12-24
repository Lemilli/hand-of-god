import type { Calibration, Thresholds } from './gestures.ts';
import { DEFAULT_THRESHOLDS } from './gestures.ts';
import { clamp } from './landmarks.ts';
import type { HandMetrics } from './metrics.ts';

const median = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];

/** Collects a steady open palm: about 0.8 s is enough for size, distance and centre. */
export class PalmCalibrator {
  private samples: HandMetrics[] = [];
  private firstT = 0;
  progress = 0;

  private needMs: number;

  constructor(needMs = 800) { this.needMs = needMs; }

  add(m: HandMetrics | null, t: number): Calibration | null {
    const last = this.samples[this.samples.length - 1];
    const steady = m && (!last || (Math.hypot(m.palm.x - last.palm.x, m.palm.y - last.palm.y) < 0.035
      && Math.abs(m.size / last.size - 1) < 0.2));
    const open = m && Math.max(...m.curls) < 0.5 && m.pinchGap > 0.5;
    if (!m || !steady || !open) { this.samples = []; this.progress = 0; return null; }
    if (!this.samples.length) this.firstT = t;
    this.samples.push(m);
    this.progress = clamp((t - this.firstT) / this.needMs, 0, 1);
    if (this.progress < 1 || this.samples.length < 6) return null;
    return {
      size: median(this.samples.map((s) => s.size)),
      cx: median(this.samples.map((s) => s.pinchPoint.x)),
      cy: median(this.samples.map((s) => s.pinchPoint.y)),
      ox: median(this.samples.map((s) => s.pinchPoint.x - s.palm.x)),
      oy: median(this.samples.map((s) => s.pinchPoint.y - s.palm.y)),
    };
  }

  get openGap() { return this.samples.length ? median(this.samples.map((s) => s.pinchGap)) : 1; }
}

/**
 * Personal thresholds from what this hand really does. Results are kept near the defaults,
 * so one bad measurement cannot break the controls.
 */
export function personalThresholds(openGap: number, closedGap: number, fistPeak: number): Thresholds {
  const d = DEFAULT_THRESHOLDS;
  const span = Math.max(0.25, openGap - closedGap);
  const pinchStart = clamp(closedGap + span * 0.22, 0.28, 0.46);
  const pinchEnd = clamp(closedGap + span * 0.45, pinchStart + 0.14, 0.72);
  const fistStart = clamp(fistPeak * 0.75, 0.55, d.fistStart);
  return { pinchStart, pinchEnd, fistStart, fistEnd: Math.min(d.fistEnd, fistStart - 0.18) };
}
