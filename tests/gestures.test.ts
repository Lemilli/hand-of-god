import { describe, expect, it } from 'vitest';
import { PalmCalibrator } from '../src/input/calibration.ts';
import { DEFAULT_THRESHOLDS, reachBox, TIMING } from '../src/input/gestures.ts';
import { measureHand } from '../src/input/metrics.ts';
import { syntheticFrame } from '../src/input/syntheticHand.ts';
import { Player, rng } from './helpers.ts';

const m = (o: object) => measureHand(syntheticFrame({ t: 0, fist: 0, pinch: 0, ...o }));

describe('hand measurements', () => {
  it('separates open, pinch and fist', () => {
    expect(m({}).pinchGap).toBeGreaterThan(0.9);
    expect(m({}).fist).toBeLessThan(0.15);
    expect(m({ pinch: 1 }).pinchGap).toBeLessThan(0.2);
    expect(m({ pinch: 1 }).fist).toBeLessThan(0.45);
    expect(m({ fist: 1 }).fist).toBeGreaterThan(0.9);
  });

  it('does not depend on distance, rotation, hand side or image shape', () => {
    for (const pose of [{}, { pinch: 1 }, { fist: 1 }]) {
      const ref = m(pose);
      for (const v of [{ size: 0.08 }, { size: 0.35 }, { roll: 0.8 }, { roll: -0.8 }, { left: true }, { aspect: 0.75 }]) {
        const got = m({ ...pose, ...v });
        expect(got.pinchGap).toBeCloseTo(ref.pinchGap, 1);
        expect(got.fist).toBeCloseTo(ref.fist, 1);
      }
    }
  });

  it('does not take tips that only overlap on screen for a pinch', () => {
    const f = syntheticFrame({ t: 0, fist: 0, pinch: 1 });
    f.world[8] = { ...f.world[8], z: f.world[8].z - 0.08 };
    f.world[12] = { ...f.world[12], z: f.world[12].z - 0.08 };
    expect(measureHand(f).pinchGap).toBeGreaterThan(DEFAULT_THRESHOLDS.pinchStart);
  });
});

describe('pinch', () => {
  it('starts and ends once', () => {
    const p = new Player().hold({}, 300).move({}, { pinch: 1 }, 130).hold({ pinch: 1 }, 500).move({ pinch: 1 }, { pinch: 0 }, 130).hold({}, 200);
    expect(p.names()).toEqual(['found', 'pinchStart', 'pinchEnd']);
  });

  it('works for a left hand and a rotated hand', () => {
    for (const base of [{ left: true }, { roll: 0.7 }, { left: true, roll: -0.6 }]) {
      const p = new Player(base).hold({}, 200).hold({ pinch: 1 }, 300).hold({}, 200);
      expect(p.names()).toEqual(['found', 'pinchStart', 'pinchEnd']);
    }
  });

  it('ends when the fingertips part by about a centimetre and a half', () => {
    for (const others of [0, 0.5, 1]) {
      for (const base of [{}, { left: true }, { roll: 0.6 }]) {
        const p = new Player({ ...base, others }).hold({}, 200).hold({ pinch: 1 }, 400);
        const t0 = p.t;
        p.hold({ pinch: 0.75 }, 300);
        expect(p.names()).toEqual(['found', 'pinchStart', 'pinchEnd']);
        expect(p.last('pinchEnd')!.t - t0).toBeLessThanOrEqual(100);
      }
    }
  });

  it('does not grab again while the fingers stay slightly open, but does after closing', () => {
    const p = new Player({ noise: 0.02 }).hold({}, 200).hold({ pinch: 1 }, 300).hold({ pinch: 0.75 }, 1500);
    expect(p.count('pinchStart')).toBe(1);
    p.hold({ pinch: 1 }, 200);
    expect(p.count('pinchStart')).toBe(2);
  });

  it('grabs again right after a small release, even with a shaky picture', () => {
    let again = 0, whileOpen = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const p = new Player({ noise: 0.04, others: 0.3 });
      p.random = rng(seed * 17);
      p.hold({}, 300).hold({ pinch: 1 }, 400).hold({ pinch: 0.75 }, 300);
      whileOpen += p.count('pinchStart') - 1;
      p.hold({ pinch: 1 }, 300);
      if (p.engine.sample(p.t).gesture === 'pinch') again++;
    }
    expect(again).toBeGreaterThanOrEqual(58);
    // A trade: this noise is stronger than measured (0.03), and a missed grab annoys more than a rare extra one.
    expect(whileOpen).toBeLessThanOrEqual(10);
  });

  it('does not drop anything on a long shaky carry', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const p = new Player({ noise: 0.03 });
      p.random = rng(seed * 97);
      p.hold({}, 200).hold({ pinch: 1 }, 5000);
      expect(p.names()).toEqual(['found', 'pinchStart']);
    }
  });

  it('closing the hand through a pinch, at any speed, is one grab and never a let go', () => {
    const paths = [null, { pinch: 0.9, fist: 0.15 }, { pinch: 0.7, fist: 0.35 }];
    for (const mid of paths) {
      for (const ms of [130, 250, 400, 700]) {
        for (let seed = 1; seed <= 10; seed++) {
          const p = new Player({ noise: 0.02, others: 0.2 });
          p.random = rng(seed * 13);
          p.hold({}, 300);
          if (mid) p.move({}, mid, ms / 2).move(mid, { pinch: 0, fist: 1 }, ms / 2); else p.move({}, { fist: 1 }, ms);
          p.hold({ fist: 1 }, 500);
          expect([p.count('fistStart'), p.count('pinchEnd'), p.count('fistEnd')]).toEqual([1, 0, 0]);
        }
      }
    }
  });

  it('is not confused by folded other fingers', () => {
    const p = new Player({ others: 1 }).hold({}, 200).hold({ pinch: 1 }, 800).hold({ pinch: 0 }, 300);
    expect(p.count('fistStart')).toBe(0);
    expect(p.count('pinchEnd')).toBe(1);
  });

  it('ignores a single bad open frame while carrying', () => {
    const p = new Player().hold({}, 200).hold({ pinch: 1 }, 200).frame({ pinch: 0.68 }).hold({ pinch: 1 }, 300);
    expect(p.names()).toEqual(['found', 'pinchStart']);
  });

  it('reacts within two camera frames', () => {
    const p = new Player().hold({}, 300);
    const t0 = p.t;
    p.hold({ pinch: 1 }, 200);
    expect(p.last('pinchStart')!.t - t0).toBeLessThanOrEqual(70);
  });

  it('grows into a whole-hand grab when the player squeezes', () => {
    const p = new Player().hold({}, 200).hold({ pinch: 1 }, 500).move({ pinch: 1 }, { pinch: 0.5, fist: 1 }, 200).hold({ fist: 1 }, 400);
    expect(p.count('fistStart')).toBe(1);
    expect(p.last('fistStart')).toBeDefined();
    expect(p.count('fistEnd')).toBe(0);
  });
});

describe('throw', () => {
  const swing = (ms: number, fps = 30) => new Player({}, fps)
    .hold({ x: 0.35 }, 200).hold({ x: 0.35, pinch: 1 }, 300)
    .move({ x: 0.35, pinch: 1 }, { x: 0.65 }, ms).move({ x: 0.65, pinch: 1 }, { x: 0.68, pinch: 0 }, 70).hold({ x: 0.68 }, 200);

  it('is stronger for a faster hand and keeps its direction', () => {
    const slow = swing(700).last('pinchEnd')!, fast = swing(170).last('pinchEnd')!;
    expect(Math.abs(fast.vx)).toBeGreaterThan(Math.abs(slow.vx) * 2);
    // The picture is mirrored: moving right in the image is moving left on screen.
    expect(fast.vx).toBeLessThan(0);
    expect(Math.abs(fast.vy)).toBeLessThan(Math.abs(fast.vx) * 0.35);
  });

  it('is a gentle drop when the hand stands still', () => {
    const p = new Player({ noise: 0.02 }).hold({}, 200).hold({ pinch: 1 }, 500).hold({}, 200);
    const e = p.last('pinchEnd')!;
    expect(Math.hypot(e.vx, e.vy)).toBeLessThan(0.35);
  });

  it('is similar at 15 and 30 camera frames per second', () => {
    const a = swing(270, 15).last('pinchEnd')!, b = swing(270, 30).last('pinchEnd')!;
    expect(Math.abs(a.vx / b.vx)).toBeGreaterThan(0.7);
    expect(Math.abs(a.vx / b.vx)).toBeLessThan(1.4);
  });
});

describe('whole hand', () => {
  it('grabs once and lets go once', () => {
    const p = new Player().hold({}, 300).move({}, { fist: 1 }, 150).hold({ fist: 1 }, 400).move({ fist: 1 }, { fist: 0 }, 150).hold({}, 300);
    expect(p.count('fistStart')).toBe(1);
    expect(p.count('fistEnd')).toBe(1);
    expect(p.count('punch')).toBe(0);
  });

  it('lets go when it opens only partly', () => {
    const p = new Player().hold({}, 300).hold({ fist: 1 }, 400).hold({ fist: 0.55 }, 200);
    expect(p.count('fistEnd')).toBe(1);
  });

  it('stays closed when the measurement shakes', () => {
    const p = new Player({ noise: 0.03 }).hold({}, 300).hold({ fist: 1 }, 5000);
    expect(p.names()).toEqual(['found', 'fistStart']);
  });

  it('throws with the speed of the hand', () => {
    const p = new Player().hold({ x: 0.35 }, 300).hold({ x: 0.35, fist: 1 }, 300);
    p.engine.carrying = true;
    p.move({ x: 0.35, fist: 1 }, { x: 0.65 }, 200).move({ x: 0.65, fist: 1 }, { x: 0.68, fist: 0 }, 80).hold({ x: 0.68 }, 200);
    expect(Math.abs(p.last('fistEnd')!.vx)).toBeGreaterThan(1);
    expect(p.count('punch')).toBe(0);
  });

  it('hits where the hand was aiming', () => {
    const p = new Player().hold({ x: 0.4, y: 0.4 }, 400);
    const aim = p.engine.sample(p.t);
    p.move({ x: 0.4, y: 0.4 }, { fist: 1 }, 130).hold({ x: 0.4, y: 0.4, fist: 1 }, 100);
    const e = p.last('fistStart')!;
    expect(Math.hypot(e.x - aim.x, e.y - aim.y)).toBeLessThan(0.05);
  });
});

describe('punch', () => {
  const fist = { fist: 1, y: 0.35, size: 0.2 };
  const ready = (carrying = false) => {
    const p = new Player().hold({ y: 0.35, size: 0.2 }, 300).hold(fist, 500);
    p.engine.carrying = carrying;
    return p;
  };

  it('is a fast swing down, aimed where the swing began', () => {
    const p = ready();
    const aim = p.engine.sample(p.t), t0 = p.t;
    p.move(fist, { y: 0.65 }, 170).hold({ ...fist, y: 0.65 }, 400);
    const e = p.last('punch')!;
    expect(p.count('punch')).toBe(1);
    expect(e.way).toBe('down');
    expect(e.t - t0).toBeLessThan(150);
    expect(Math.hypot(e.x - aim.x, e.y - aim.y)).toBeLessThan(0.08);
  });

  it('is a fast push towards the camera', () => {
    const p = ready().move(fist, { size: 0.3 }, 200).hold({ ...fist, size: 0.3 }, 400);
    expect(p.count('punch')).toBe(1);
    expect(p.last('punch')!.way).toBe('camera');
  });

  it('works again after the hand comes back, and the way back is not a punch', () => {
    const p = ready();
    for (let i = 0; i < 3; i++) p.move(fist, { y: 0.65 }, 170).hold({ ...fist, y: 0.65 }, 150).move({ ...fist, y: 0.65 }, { y: 0.35 }, 250).hold(fist, 200);
    expect(p.count('punch')).toBe(3);
  });

  it('ignores calm movement, sideways swings and an open hand', () => {
    const calm = ready().move(fist, { y: 0.65 }, 900).move({ ...fist, y: 0.65 }, { size: 0.3 }, 1200);
    const side = ready().move(fist, { x: 0.75 }, 170);
    const open = new Player().hold({ y: 0.35 }, 300).move({ y: 0.35 }, { y: 0.65 }, 170).hold({ y: 0.65 }, 200);
    expect([calm, side, open].map((p) => p.count('punch'))).toEqual([0, 0, 0]);
  });

  it('is not triggered by closing the hand or by noise', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const p = new Player({ noise: 0.03, size: 0.2 });
      p.random = rng(seed * 31);
      p.hold({}, 300).move({}, { fist: 1 }, 130).hold({ fist: 1 }, 2000);
      expect(p.count('punch')).toBe(0);
    }
  });

  it('with a full hand waits for the end of the swing', () => {
    const p = ready(true).move(fist, { y: 0.7 }, 200);
    expect(p.count('punch')).toBe(0);
    p.hold({ ...fist, y: 0.7 }, 200);
    expect(p.count('punch')).toBe(1);
  });

  it('with a full hand becomes a throw when the hand opens in the swing', () => {
    const p = ready(true).move(fist, { y: 0.6 }, 170).move({ ...fist, y: 0.6 }, { y: 0.68, fist: 0 }, 70).hold({ y: 0.68, size: 0.2 }, 300);
    expect(p.count('punch')).toBe(0);
    expect(p.last('fistEnd')!.vy).toBeGreaterThan(1);
  });

  it('counts when the camera loses the fist in the swing', () => {
    const p = ready().move(fist, { y: 0.52 }, 100).hold(null, 200);
    expect(p.count('punch')).toBe(1);
  });
});

describe('losing the hand', () => {
  it('survives short gaps while carrying', () => {
    const p = new Player().hold({}, 200).hold({ pinch: 1 }, 300).hold(null, 400).hold({ pinch: 1 }, 300);
    expect(p.names()).toEqual(['found', 'pinchStart']);
  });

  it('drops gently after a long gap when the hand was still', () => {
    const p = new Player().hold({}, 200).hold({ pinch: 1 }, 300).hold(null, 800);
    const e = p.last('pinchEnd')!;
    expect(e.byLoss).toBe(true);
    expect(Math.hypot(e.vx, e.vy)).toBe(0);
    expect(p.names().slice(-2)).toEqual(['pinchEnd', 'lost']);
    expect(p.last('lost')!.t - p.last('pinchStart')!.t).toBeGreaterThan(TIMING.graceHoldingMs);
  });

  it('finishes the throw when a fast hand blurs out', () => {
    const p = new Player().hold({ x: 0.35 }, 200).hold({ x: 0.35, pinch: 1 }, 300)
      .move({ x: 0.35, pinch: 1 }, { x: 0.6 }, 130).hold(null, 700);
    expect(Math.abs(p.last('pinchEnd')!.vx)).toBeGreaterThan(TIMING.fastLoss);
  });

  it('throws when the hand comes back open after a gap', () => {
    const p = new Player().hold({ x: 0.35 }, 200).hold({ x: 0.35, pinch: 1 }, 300)
      .move({ x: 0.35, pinch: 1 }, { x: 0.55 }, 130).hold(null, 130).hold({ x: 0.7 }, 100);
    const e = p.last('pinchEnd')!;
    expect(e.byLoss).toBeUndefined();
    expect(Math.abs(e.vx)).toBeGreaterThan(1);
  });

  it('ignores one teleporting false detection', () => {
    const p = new Player().hold({ x: 0.3 }, 300);
    const before = p.engine.sample(p.t).x;
    p.frame({ x: 0.75, y: 0.7 });
    expect(p.engine.sample(p.t).x).toBeCloseTo(before, 1);
    p.hold({ x: 0.3 }, 100);
    expect(p.names()).toEqual(['found']);
  });

  it('follows a hand that really moved to another place', () => {
    const p = new Player().hold({ x: 0.3 }, 300).hold({ x: 0.7 }, 300);
    expect(p.engine.sample(p.t).x).toBeLessThan(0.4);
  });
});

describe('cursor', () => {
  it('is steady when the hand is still', () => {
    const p = new Player({ noise: 0.03 }).hold({}, 500);
    const xs: number[] = [];
    for (let i = 0; i < 60; i++) { p.frame({}); xs.push(p.engine.sample(p.t).x); }
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(0.02);
  });

  it('lags less than 40 ms behind a moving hand', () => {
    const p = new Player().hold({ x: 0.3 }, 300).move({ x: 0.3 }, { x: 0.7 }, 800);
    const truth = new Player().hold({ x: 0.7 }, 300);
    const lag = Math.abs(p.engine.sample(p.t).x - truth.engine.sample(truth.t).x);
    const speed = Math.abs(p.engine.sample(p.t).vx);
    expect((lag / speed) * 1000).toBeLessThan(40);
  });

  it('does not shift when the fingers open or close', () => {
    const p = new Player().hold({}, 500);
    const open = p.engine.sample(p.t);
    p.hold({ pinch: 1 }, 400);
    const pinch = p.engine.sample(p.t);
    expect(Math.hypot(open.x - pinch.x, open.y - pinch.y)).toBeLessThan(0.05);
  });

  it('reaches every screen edge while the palm stays in the picture, for both hands', () => {
    for (const size of [0.08, 0.15, 0.25, 0.32]) {
      for (const aspect of [4 / 3, 16 / 9, 3 / 4]) {
        for (const left of [false, true]) {
          const base = { size, aspect, left };
          const cal = new PalmCalibrator();
          let result = null;
          for (let t = 0; t < 1200 && !result; t += 33) result = cal.add(measureHand(syntheticFrame({ t, fist: 0, pinch: 0, ...base })), t);
          const box = reachBox(result!, aspect);
          // Palm centre when the cursor is exactly at each edge.
          expect(box.x0 - result!.ox).toBeGreaterThan(0.05);
          expect(box.x1 - result!.ox).toBeLessThan(0.95);
          expect(box.y0 - result!.oy).toBeGreaterThan(0.05);
          expect(box.y1 - result!.oy).toBeLessThan(0.95);
          expect(box.x1 - box.x0).toBeGreaterThan(0.3);
          expect(box.y1 - box.y0).toBeGreaterThan(0.29);
          for (const [x, y, sx, sy] of [[0.05, 0.5, 1, null], [0.95, 0.5, 0, null], [0.5, 0.04, null, 0], [0.5, 0.96, null, 1]] as const) {
            const p = new Player(base);
            p.engine.calibration = result;
            p.hold({}, 200).move({}, { x, y }, 600).hold({ x, y }, 200);
            const s = p.engine.sample(p.t);
            if (sx !== null) expect(Math.abs(s.x - sx)).toBeLessThan(0.1);
            if (sy !== null) expect(Math.abs(s.y - sy)).toBeLessThan(0.1);
          }
        }
      }
    }
  });

  it('is mirrored for the front camera and direct for the rear one', () => {
    const front = new Player().hold({ x: 0.7 }, 200);
    const rear = new Player();
    rear.engine.mirror = false;
    rear.hold({ x: 0.7 }, 200);
    expect(front.engine.sample(front.t).x).toBeLessThan(0.5);
    expect(rear.engine.sample(rear.t).x).toBeGreaterThan(0.5);
  });
});
