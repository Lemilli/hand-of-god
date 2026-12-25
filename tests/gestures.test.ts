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

  // A real held pinch wobbles for up to 0.15 s, so a tiny opening needs a moment and a clear one does not.
  it.each([[0.75, 270, 'about 1.5 cm'], [0.5, 100, 'clearly']])('ends when the fingertips part (to %d, within %i ms, %s)', (open, within) => {
    for (const others of [0, 0.5, 1]) {
      for (const base of [{}, { left: true }, { roll: 0.6 }]) {
        const p = new Player({ ...base, others }).hold({}, 200).hold({ pinch: 1 }, 400);
        const t0 = p.t;
        p.hold({ pinch: open }, 300);
        expect(p.names()).toEqual(['found', 'pinchStart', 'pinchEnd']);
        expect(p.last('pinchEnd')!.t - t0).toBeLessThanOrEqual(within);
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

  it('keeps the grip through a short wobble of the fingertips', () => {
    const p = new Player({ noise: 0.02 }).hold({}, 200).hold({ pinch: 1 }, 300);
    for (let i = 0; i < 6; i++) p.hold({ pinch: 0.76 }, 100).hold({ pinch: 1 }, 300);
    expect(p.names()).toEqual(['found', 'pinchStart']);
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
    expect(p.count('slap')).toBe(0);
  });

  it('lets go when it opens only partly', () => {
    const p = new Player().hold({}, 300).hold({ fist: 1 }, 400).hold({ fist: 0.55 }, 200);
    expect(p.count('fistEnd')).toBe(1);
  });

  it('stays closed when one finger is misread for a few frames', () => {
    const p = new Player().hold({}, 300).hold({ fist: 1 }, 300);
    for (let i = 0; i < 4; i++) {
      // The index finger jumps to where it is on an open hand.
      const f = syntheticFrame({ fist: 1, pinch: 0, t: (p.t += 33) }), open = syntheticFrame({ fist: 0, pinch: 0, t: p.t });
      for (const j of [6, 7, 8]) f.world[j] = open.world[j];
      p.engine.ingest(f, p.t);
    }
    expect(p.engine.drain().map((e) => e.type)).toEqual([]);
    expect(p.engine.sample(p.t).gesture).toBe('fist');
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
    expect(p.count('slap')).toBe(0);
  });

  it('hits where the hand was aiming', () => {
    const p = new Player().hold({ x: 0.4, y: 0.4 }, 400);
    const aim = p.engine.sample(p.t);
    p.move({ x: 0.4, y: 0.4 }, { fist: 1 }, 130).hold({ x: 0.4, y: 0.4, fist: 1 }, 100);
    const e = p.last('fistStart')!;
    expect(Math.hypot(e.x - aim.x, e.y - aim.y)).toBeLessThan(0.05);
  });
});

describe('slap', () => {
  const far = { size: 0.18, y: 0.45 };
  const ready = (base = {}) => new Player({ noise: 0.02, ...far, ...base }).hold({}, 500);

  it('is an open palm pushed to the camera, aimed where the push began', () => {
    for (const ms of [100, 170, 250, 330]) {
      for (const base of [{}, { left: true }, { roll: 0.5 }, { x: 0.35 }, { others: 0.6 }]) {
        const p = ready(base);
        const aim = p.engine.sample(p.t), t0 = p.t;
        p.move(far, { size: 0.27 }, ms).hold({ size: 0.27 }, 400);
        expect(p.count('slap')).toBe(1);
        const e = p.last('slap')!;
        expect(e.t - t0).toBeLessThanOrEqual(ms + 40);
        expect(Math.hypot(e.x - aim.x, e.y - aim.y)).toBeLessThan(0.1);
        expect(p.count('pinchStart') + p.count('fistStart')).toBe(0);
      }
    }
  });

  it('works several times in a row, and pulling back is not a slap', () => {
    const p = ready();
    for (let i = 0; i < 4; i++) p.move(far, { size: 0.27 }, 170).hold({ size: 0.27 }, 100).move({ size: 0.27 }, { size: 0.18 }, 300).hold({}, 200);
    expect(p.count('slap')).toBe(4);
  });

  it('is not triggered by ordinary movements', () => {
    const cases: [string, (p: Player) => unknown][] = [
      ['leaning closer', (p) => p.move(far, { size: 0.3 }, 1300)],
      ['swing sideways', (p) => p.move({ ...far, x: 0.25 }, { x: 0.75 }, 170)],
      ['swing down', (p) => p.move({ ...far, y: 0.3 }, { y: 0.7 }, 170)],
      ['closing and opening', (p) => p.move(far, { fist: 1 }, 150).hold({ fist: 1 }, 200).move({ ...far, fist: 1 }, { fist: 0 }, 150)],
      ['pinch and throw', (p) => p.hold({ pinch: 1 }, 300).move({ ...far, pinch: 1 }, { x: 0.8 }, 170).hold({ x: 0.8 }, 200)],
      ['fist to the camera', (p) => p.hold({ fist: 1 }, 300).move({ ...far, fist: 1 }, { size: 0.28 }, 170)],
      ['reaching closer to grab', (p) => p.move(far, { size: 0.26, fist: 1 }, 250)],
      ['reaching closer slowly to grab', (p) => p.move(far, { size: 0.27, fist: 1 }, 400)],
      ['reaching closer to pinch', (p) => p.move(far, { size: 0.25, pinch: 1 }, 300)],
      ['rolling the hand', (p) => p.move(far, { roll: 0.9 }, 250)],
    ];
    for (const [name, run] of cases) {
      for (const fps of [30, 15]) {
        let slaps = 0;
        for (let seed = 1; seed <= 25; seed++) {
          const p = new Player({ noise: 0.03, ...far }, fps);
          p.random = rng(seed * 41);
          run(p.hold({}, 500));
          p.hold({}, 200);
          slaps += p.count('slap');
        }
        expect(`${name}, ${fps} fps: ${slaps}`).toBe(`${name}, ${fps} fps: 0`);
      }
    }
  });

  it('counts when the camera loses the hand in the push', () => {
    const p = ready().move(far, { size: 0.225 }, 100).hold(null, 200);
    expect(p.count('slap')).toBe(1);
  });

  it('does not fire while the hand is only appearing', () => {
    const p = new Player(far).hold(null, 200).move({ size: 0.16 }, { size: 0.2 }, 100).hold({ size: 0.2 }, 300);
    expect(p.count('slap')).toBe(0);
  });
});

describe('open palm and edge of the hand', () => {
  it('an open or relaxed hand can hold a shield, a closed or pinching one cannot', () => {
    const palm = (pose: object) => { const p = new Player().hold({}, 200).hold(pose, 400); return p.engine.sample(p.t).palm; };
    expect([{}, { others: 0.3 }, { roll: 0.5 }].map(palm)).toEqual([true, true, true]);
    expect([{ fist: 1 }, { pinch: 1 }].map(palm)).toEqual([false, false]);
  });

  it('the edge of the hand is noticed only when switched on, and does not flicker', () => {
    const off = new Player({ noise: 0.02 }).hold({}, 300).hold({ turn: 1.5 }, 400);
    expect(off.engine.sample(off.t).gesture).not.toBe('blade');
    const on = new Player({ noise: 0.02 });
    on.engine.blades = true;
    on.hold({}, 300);
    expect(on.engine.sample(on.t).gesture).toBe('open');
    on.hold({ turn: 1.5 }, 200);
    let kept = 0;
    for (let i = 0; i < 30; i++) { on.frame({ turn: 1.35 }); if (on.engine.sample(on.t).gesture === 'blade') kept++; }
    expect(kept).toBe(30);
    expect(on.count('pinchStart') + on.count('fistStart') + on.count('slap')).toBe(0);
    on.hold({}, 200);
    expect(on.engine.sample(on.t).gesture).toBe('open');
  });
});

describe('leaving the picture', () => {
  it('starts no new grab at the border', () => {
    const p = new Player().hold({ y: 0.6 }, 300).move({ y: 0.6 }, { y: 0.94 }, 200).hold({ y: 0.94, pinch: 1 }, 300).hold({ y: 0.95, fist: 1 }, 300);
    expect(p.count('pinchStart') + p.count('fistStart')).toBe(0);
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
