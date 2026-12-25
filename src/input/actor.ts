import type { Cue } from './recording.ts';

export interface ActorPose { fist: number; pinch: number; x: number; y: number; size: number; roll: number; tilt: number }

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/**
 * An imaginary person who follows the requests of the recorder: what the hand looks like at time t.
 * Shown to the player as the example to follow, and used by the tests and the bench page.
 * @param late reaction time, ms
 * @param skip index of a request to ignore
 */
export function actorPose(take: string, cues: Cue[], t: number, late: number, skip = -1): ActorPose {
  const p: ActorPose = { fist: 0, pinch: 0, x: 0.5, y: 0.5, size: 0.18, roll: 0, tilt: 0 };
  const s = t / 1000;
  cues.forEach((c, i) => {
    const since = t - c.t - late;
    if (i === skip || since < 0) return;
    const k = clamp01(since / 150);
    if (c.do === 'pinch') p.pinch = k;
    if (c.do === 'close') p.fist = clamp01(since / 260);
    if (c.do === 'open') {
      if (p.fist) { p.fist = 1 - k; p.pinch = 0; }
      // Only slightly at first, wide open later.
      else p.pinch = since > 500 ? 0 : p.pinch * (1 - 0.3 * k);
    }
    if (c.do === 'throw') {
      const dir = i % 4 === 1 ? 1 : -1;
      p.pinch = 1 - clamp01((since - 110) / 60);
      p.x = 0.5 + dir * 0.22 * clamp01(since / 190) * (since < 800 ? 1 : 1 - clamp01((since - 800) / 300));
    }
    if (c.do === 'slap') p.size = 0.18 + 0.09 * clamp01(since / 170) * (1 - clamp01((since - 350) / 300));
  });
  if (take === 'reach') p.size = 0.18 + 0.08 * p.fist;
  if (take.startsWith('carry') && t > cues[0].t + 600 && t < cues[1].t) { const c = s - (cues[0].t + 600) / 1000; p.x = 0.5 + Math.sin(c * 2.6) * 0.17; p.y = 0.5 + Math.sin(c * 1.9) * 0.11; }
  if (take === 'move') { p.x = 0.5 + Math.sin(s * 3.1) * 0.28; p.y = 0.5 + Math.cos(s * 2.3) * 0.15; p.roll = Math.sin(s * 1.7) * 0.5; }
  if (take === 'lean') { p.size = 0.18 + 0.045 * (1 - Math.cos(s * 1.3)); p.roll = Math.sin(s) * 0.3; p.tilt = Math.sin(s * 0.8) * 0.4; }
  return p;
}
