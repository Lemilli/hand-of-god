import { describe, expect, it } from 'vitest';
import { PalmCalibrator, personalThresholds } from '../src/input/calibration.ts';
import { HandEngine } from '../src/input/gestures.ts';
import { cameraHint } from '../src/input/hints.ts';
import { applyLift, liftFor, LightMeter, lumaStats } from '../src/input/light.ts';
import { measureHand } from '../src/input/metrics.ts';
import { syntheticFrame } from '../src/input/syntheticHand.ts';

const flat = (v: number, w = 8, h = 8) => new Uint8ClampedArray(w * h * 4).fill(v);

describe('light', () => {
  it('measures brightness of the picture and of the hand', () => {
    const img = flat(200);
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) img.fill(20, (y * 8 + x) * 4, (y * 8 + x) * 4 + 3);
    const s = lumaStats(img, 8, 8, { x0: 0, y0: 0, x1: 0.5, y1: 0.5 });
    expect(s.hand).toBeCloseTo(20 / 255, 2);
    expect(s.mean).toBeGreaterThan(0.5);
  });

  it('does not touch a bright frame and lifts a dark one without burning it', () => {
    expect(liftFor(0.5)).toBe(0);
    for (const l of [0.04, 0.08, 0.15, 0.25]) {
      const out = applyLift(l, liftFor(l));
      expect(out).toBeGreaterThan(l * 1.3);
      expect(out).toBeLessThan(0.62);
    }
  });

  it('names the level without blinking on the border', () => {
    const meter = new LightMeter();
    const seen: string[] = [];
    for (let i = 0; i < 200; i++) {
      const level = meter.update({ mean: 0.2 + (i % 2 ? 0.012 : -0.012), hand: null });
      if (seen[seen.length - 1] !== level) seen.push(level);
    }
    expect(seen.length).toBeLessThanOrEqual(2);
  });

  it('notices a dark hand in front of a window', () => {
    expect(new LightMeter().update({ mean: 0.6, hand: 0.12 })).toBe('backlit');
  });
});

describe('hints', () => {
  const state = (o: object | null) => {
    const e = new HandEngine();
    e.ingest(o && syntheticFrame({ t: 0, fist: 0, pinch: 0, ...o }), 0);
    return e.sample(0);
  };
  it('tells what is wrong', () => {
    expect(cameraHint(state({}), 'good')).toBeNull();
    expect(cameraHint(state(null), 'good')!.id).toBe('lost');
    expect(cameraHint(state(null), 'dark')!.id).toBe('dark');
    expect(cameraHint(state({ size: 0.5 }), 'good')!.id).toBe('close');
    expect(cameraHint(state({ size: 0.05 }), 'good')!.id).toBe('far');
    expect(cameraHint(state({ x: 0.03 }), 'good')!.id).toBe('edge');
  });
});

describe('calibration', () => {
  it('needs a steady open palm and returns its size', () => {
    const c = new PalmCalibrator();
    let result = null;
    for (let t = 0; t <= 1200 && !result; t += 33) result = c.add(measureHand(syntheticFrame({ t, fist: 0, pinch: 0, size: 0.17 })), t);
    expect(result!.size).toBeCloseTo(0.17, 2);
  });

  it('starts over when the hand moves or closes', () => {
    const c = new PalmCalibrator();
    for (let t = 0; t < 700; t += 33) c.add(measureHand(syntheticFrame({ t, fist: 0, pinch: 0 })), t);
    expect(c.progress).toBeGreaterThan(0.5);
    c.add(measureHand(syntheticFrame({ t: 700, fist: 1, pinch: 0 })), 700);
    expect(c.progress).toBe(0);
  });

  it('never produces unusable thresholds', () => {
    for (const [o, c, f] of [[1, 0.2, 1], [0.3, 0.29, 0.1], [2, 0.9, 0.5], [0, 1, 0]]) {
      const t = personalThresholds(o, c, f);
      expect(t.pinchStart).toBeGreaterThanOrEqual(0.28);
      expect(t.pinchStart).toBeLessThanOrEqual(0.42);
      expect(t.fistStart).toBeGreaterThanOrEqual(0.48);
      expect(t.fistStart).toBeLessThanOrEqual(0.58);
      // The next pinch needs a real closing, so release never has to be above start.
      expect(t.release).toBeGreaterThan(0.05);
    }
  });
});
