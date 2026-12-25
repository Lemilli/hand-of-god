import { expect, it } from 'vitest';
import { scoreRecording } from '../src/input/recording.ts';
import { record } from './performer.ts';

// A dark room slows the camera down. In a file of its own, so it runs next to the other tests.
it.each([[20, 0.99], [15, 0.97], [10, 0.9]])('gestures work at %i camera frames per second', (fps, atLeast) => {
  let right = 0, total = 0, extras = 0;
  for (let late = 100; late < 400; late += 50) {
    const s = scoreRecording(record(late, undefined, fps));
    for (const r of s.rows) { right += r.right; total += r.total; }
    extras += s.extras.length;
  }
  expect(right / total).toBeGreaterThanOrEqual(atLeast);
  expect(extras / 6).toBeLessThanOrEqual(1);
}, 20000);
