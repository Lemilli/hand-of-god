import type { HandMetrics } from './metrics.ts';

export interface PushEvent {
  /** 0..1, how far the hands were pulled back before. */
  charge: number;
  /** Both hands pushed. */
  two: boolean;
}

interface Point { t: number; v: number }

/** Lighter than a slap: while the giant hangs on the shield there is nothing else to confuse it with. */
export const PUSH = { growth: 0.082, rate: 0.35, windowMs: 340, charge: 0.13, memoryMs: 1500, againMs: 380 };

/**
 * Feels hands moving towards the camera and back, like pumping something heavy. It looks at how the
 * hands grow and shrink in the picture, never at how close they are, so nobody has to lean into the
 * lens. Pure logic, one instance per fight.
 */
export class PushSensor {
  /** 0..1, the wind-up right now: hands pulled back from where they were. */
  charge = 0;
  private hands: Point[][] = [[], []];
  private lastPush = -1e9;
  private pushed: PushEvent[] = [];

  /** @param seen the main hand and the second one, null when it is not visible */
  feed(t: number, seen: (HandMetrics | null)[]) {
    this.hands.forEach((h, i) => {
      const m = seen[i];
      // A hand that was away starts from scratch, coming into view is not a push.
      if (h.length && t - h[h.length - 1].t > 400) h.length = 0;
      if (m && m.fist < 0.4) h.push({ t, v: Math.log(m.spread) });
      while (h.length && t - h[0].t > PUSH.memoryMs) h.shift();
    });
    const live = this.hands.filter((h) => h.length > 2 && t - h[h.length - 1].t < 200);
    if (!live.length) { this.charge = 0; return; }
    const read = live.map((h) => this.look(h, t));
    const mean = (k: 'growth' | 'rate' | 'back' | 'wound') => read.reduce((a, r) => a + r[k], 0) / read.length;
    this.charge = Math.min(1, Math.max(0, mean('back') / PUSH.charge));
    if (t - this.lastPush < PUSH.againMs) return;
    if (mean('growth') < PUSH.growth || mean('rate') < PUSH.rate) return;
    this.lastPush = t;
    this.pushed.push({ charge: Math.min(1, Math.max(0, mean('wound') / PUSH.charge)), two: live.length > 1 });
    // The next push has to start again from here.
    for (const h of this.hands) h.splice(0, Math.max(0, h.length - 1));
  }

  drain() { const p = this.pushed; this.pushed = []; return p; }

  private look(h: Point[], t: number) {
    const now = h[h.length - 1], recent = h.filter((p) => t - p.t <= PUSH.windowMs);
    const low = recent.reduce((a, b) => (b.v < a.v ? b : a));
    // The highest point before the lowest one: how far it was pulled back first.
    const before = h.filter((p) => p.t <= low.t), top = Math.max(...before.map((p) => p.v)), peak = Math.max(...h.map((p) => p.v));
    // Speed counts from the turning point, otherwise the way back would slow it down.
    const run = h.filter((p) => p.t >= low.t);
    return { growth: now.v - low.v, rate: now.t - low.t > 45 ? slope(run) : 0, back: peak - now.v, wound: top - low.v };
  }
}

/** Growth per second, a straight line through the points. */
function slope(v: Point[]) {
  if (v.length < 2) return 0;
  const mt = v.reduce((a, p) => a + p.t, 0) / v.length, mv = v.reduce((a, p) => a + p.v, 0) / v.length;
  let up = 0, down = 0;
  for (const p of v) { up += (p.t - mt) * (p.v - mv); down += (p.t - mt) ** 2; }
  return down ? (up / down) * 1000 : 0;
}
