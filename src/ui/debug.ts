import type { HandEngine, HandState } from '../input/gestures.ts';
import type { ProcessResult } from '../input/processor.ts';
import type { Tracker } from '../input/tracker.ts';
import { $ } from './dom.ts';

const bar = (v: number, mark: number[]) => {
  const n = 20, on = Math.round(Math.min(1, Math.max(0, v)) * n);
  return Array.from({ length: n }, (_, i) => (mark.some((m) => Math.round(m * n) === i) ? '|' : i < on ? '#' : '.')).join('');
};
const f = (v: number, d = 0) => (Number.isFinite(v) ? v.toFixed(d) : '-');

/** Frame counter and the text of the debug panel. */
export class Debug {
  fps = 60;
  frameMs = 0;
  worstMs = 0;
  drops = 0;
  losses = 0;
  private nextAt = 0;

  frame(dtMs: number, workMs: number) {
    this.fps += (1000 / Math.max(1, dtMs) - this.fps) * 0.05;
    this.frameMs += (workMs - this.frameMs) * 0.05;
    this.worstMs = Math.max(this.worstMs * 0.995, dtMs);
  }

  text(mode: string, s: HandState, e: HandEngine, t: Tracker, last: ProcessResult | null, cameraInfo: string): string {
    const q = t.stats, m = s.metrics, th = e.thresholds;
    const rows = [`game        ${f(this.fps)} fps, ${f(this.frameMs, 1)} ms work, worst ${f(this.worstMs)} ms`, `control     ${mode}, gesture ${s.gesture}`];
    if (mode === 'camera') rows.push(
      `camera      ${cameraInfo}, ${f(q.cameraFps)} fps`,
      `recognition ${q.running}${q.twoHands ? ', two hands ready' : ', one hand only'}: ${f(q.inferMs, 1)} ms (+${f(q.totalMs - q.inferMs, 1)} prep), ${f(q.resultFps)} per s`,
      `delay       ${f(q.latencyMs)} ms from camera frame to game`,
      `hand        ${s.present ? `${s.frame?.handed ?? '-'}, handedness score ${f(s.frame?.score ?? 0, 2)}` : 'not visible'}`,
      `size        ${m ? f(m.size, 2) : '-'} of picture height${e.calibration ? `, calibrated ${f(e.calibration.size, 2)}` : ', not calibrated'}`,
      `light       ${last ? `${f(last.luma * 100)}% ${last.light}, brighten x${f(last.lift, 1)}` : '-'}`,
      `pinch gap   ${m ? f(m.pinchGap, 2) : '-'}  ${bar(m?.pinchGap ?? 0, [th.pinchStart])}`,
      `hand closed ${m ? f(m.fist, 2) : '-'}  ${bar(m?.fist ?? 0, [th.fistStart])}`,
      `hand seen   ${q.frames ? f((q.framesWithHand / q.frames) * 100, 1) : '-'}% of ${q.frames} frames, skipped ${q.skipped}`,
      `hand lost   ${this.losses} times, item dropped by loss ${this.drops} times`,
    );
    if (q.lastError) rows.push(`error       ${q.lastError}`);
    return rows.join('\n');
  }

  show(now: number, text: () => string) {
    if ($('debug').hidden || now < this.nextAt) return;
    this.nextAt = now + 150;
    $('debugText').textContent = text();
  }

  reset(t: Tracker) { this.drops = this.losses = this.worstMs = 0; t.resetStats(); }
}
