import { describe, expect, it } from 'vitest';
import { measureHand } from '../src/input/metrics.ts';
import { PushSensor } from '../src/input/push.ts';
import { syntheticFrame } from '../src/input/syntheticHand.ts';
import { rng } from './helpers.ts';

/** Two (or one) shaky hands that follow a size script: [ms, size]. */
function play(script: [number, number][], o: { hands?: number; fps?: number; noise?: number; seed?: number } = {}) {
  const { hands = 2, fps = 30, noise = 0.025, seed = 3 } = o, random = rng(seed), sensor = new PushSensor(), pushes = [];
  let t = 1000, size = script[0][1], best = 0;
  for (const [ms, to] of script) {
    const from = size, n = Math.max(1, Math.round((ms * fps) / 1000));
    for (let i = 1; i <= n; i++) {
      t += 1000 / fps;
      size = from + (to - from) * (i / n);
      const hand = (left: boolean) => measureHand(syntheticFrame({ t, fist: 0, pinch: 0, x: left ? 0.3 : 0.7, y: 0.5, size, left, noise, random }));
      sensor.feed(t, [hand(false), hands > 1 ? hand(true) : null]);
      best = Math.max(best, sensor.charge);
      for (const p of sensor.drain()) pushes.push({ ...p, t });
    }
  }
  return { pushes, best };
}
/** Pull back by a fifth, push forward, return to the middle. */
const pump: [number, number][] = [[350, 0.15], [180, 0.2], [350, 0.18]];

describe('pumping with the hands', () => {
  it.each([[2, 30], [2, 15], [1, 30], [1, 15]])('counts every push, %i hands at %i fps', (hands, fps) => {
    let right = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const { pushes } = play([[600, 0.18], ...pump, ...pump, ...pump, [400, 0.18]], { hands, fps, seed });
      if (pushes.length === 3 && pushes.every((p) => p.two === hands > 1)) right++;
    }
    expect(right).toBeGreaterThanOrEqual(11);
  });

  it('feels the wind-up and tells a charged push from a plain one', () => {
    const charged = play([[600, 0.18], [350, 0.145], [170, 0.2], [300, 0.2]]), plain = play([[600, 0.18], [170, 0.21], [300, 0.21]]);
    expect(charged.best).toBeGreaterThan(0.8);
    expect(charged.pushes).toHaveLength(1);
    expect(plain.pushes).toHaveLength(1);
    expect(charged.pushes[0].charge).toBeGreaterThan(plain.pushes[0].charge + 0.4);
  });

  it('is enough to move a hand by a few centimetres', () => {
    // From 50 to 45 cm and back.
    expect(play([[600, 0.18], [160, 0.2], [400, 0.18], [160, 0.2], [300, 0.2]]).pushes).toHaveLength(2);
  });

  it('ignores hands that are held still or drift slowly', () => {
    // Two minutes of a shaky picture. A rare false push only helps the player, and only during the fight.
    let wrong = 0;
    for (let seed = 1; seed <= 15; seed++) wrong += play([[4000, 0.18]], { seed }).pushes.length + play([[500, 0.16], [2500, 0.21]], { seed }).pushes.length;
    expect(wrong).toBeLessThanOrEqual(2);
  });
});
