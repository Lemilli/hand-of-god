import { DEFAULT_THRESHOLDS } from '../input/gestures.ts';
import { measureHand } from '../input/metrics.ts';
import { type Delegate, HandProcessor } from '../input/processor.ts';
import { packFrame, type RecordedTake, type Recording, scoreRecording, TAKES } from '../input/recording.ts';
import { Tracker } from '../input/tracker.ts';
import { poseHand } from '../input/syntheticHand.ts';
import { actorPose } from '../input/actor.ts';
import { FakeCamera, type FakePose } from './fakeCamera.ts';

/** Developer page: open /bench.html while the dev server runs. Uses a drawn hand, not a person. */
const cam = new FakeCamera();
document.body.append(cam.canvas);
const out = document.querySelector('pre')!;
const log = (s: string) => { out.textContent += `${s}\n`; };
const POSES: Record<string, Partial<FakePose>> = { open: { fist: 0, pinch: 0 }, pinch: { fist: 0, pinch: 1 }, fist: { fist: 1, pinch: 0 } };

function name(m: ReturnType<typeof measureHand>) {
  if (m.fist > DEFAULT_THRESHOLDS.fistStart) return 'fist';
  if (m.pinchGap < DEFAULT_THRESHOLDS.pinchStart) return 'pinch';
  return 'open';
}

async function accuracy(delegate: Delegate) {
  const p = await HandProcessor.create('/', delegate);
  let t = 100;
  const rows: Record<string, unknown>[] = [];
  for (const brighten of [false, true]) {
    p.brighten = brighten;
    for (const light of [1, 0.3, 0.15, 0.08, 0.05, 0.03]) {
      const row: Record<string, unknown> = { brighten, light };
      for (const [pose, set] of Object.entries(POSES)) {
        let found = 0, right = 0;
        const gaps: number[] = [], fists: number[] = [];
        const N = 24;
        for (let i = 0; i < N; i++) {
          const a = (i / N) * Math.PI * 2;
          Object.assign(cam.pose, { ...set, light, noise: light < 1 ? 0.035 : 0.01, x: 0.5 + Math.cos(a) * 0.12, y: 0.5 + Math.sin(a) * 0.08, roll: Math.sin(a * 2) * 0.3, left: i % 2 > 0 && false });
          cam.draw();
          const bmp = await createImageBitmap(cam.canvas);
          const r = p.process(bmp, 640, 480, (t += 33), false);
          bmp.close();
          if (i < 4) continue;
          if (r.frame) {
            found++;
            const m = measureHand(r.frame);
            gaps.push(m.pinchGap); fists.push(m.fist);
            if (name(m) === pose) right++;
          }
        }
        const avg = (v: number[]) => (v.length ? +(v.reduce((x, y) => x + y, 0) / v.length).toFixed(2) : null);
        row[pose] = `found ${found}/20, right ${right}/20, gap ${avg(gaps)}, fist ${avg(fists)}`;
      }
      rows.push(row);
      log(JSON.stringify(row));
    }
  }
  p.close();
  return rows;
}

/** How well small openings of the fingers are seen: real gap against measured gap, in palm lengths. */
async function openings(delegate: Delegate, light = 1, noise = 0.01) {
  const p = await HandProcessor.create('/', delegate);
  let t = 100;
  const rows: string[] = [];
  for (const others of [0, 0.7]) {
    for (const pinch of [1, 0.95, 0.9, 0.85, 0.8, 0.7, 0.5]) {
      const v: number[][] = [];
      for (let i = 0; i < 26; i++) {
        const a = (i / 26) * Math.PI * 2;
        Object.assign(cam.pose, { fist: 0, pinch, others, light, noise, x: 0.5 + Math.cos(a) * 0.05, y: 0.5 + Math.sin(a) * 0.05, roll: Math.sin(a) * 0.1, size: 0.24 });
        cam.draw();
        const bmp = await createImageBitmap(cam.canvas);
        const r = p.process(bmp, 640, 480, (t += 33), false);
        bmp.close();
        if (i < 6 || !r.frame) continue;
        const m = measureHand(r.frame);
        v.push([m.gaps[0].flat, m.gaps[0].deep, m.gaps[1].flat, m.gaps[1].deep, m.fist]);
      }
      const q = poseHand({ fist: 0, pinch, others });
      const real = Math.hypot(q[4].x - q[8].x, q[4].y - q[8].y, q[4].z - q[8].z);
      const stat = v[0]?.map((_, k) => { const c = v.map((r) => r[k]), m = c.reduce((x, y) => x + y, 0) / c.length; return `${m.toFixed(2)}±${Math.sqrt(c.reduce((x, y) => x + (y - m) ** 2, 0) / c.length).toFixed(3)}`; });
      rows.push(`others ${others} pinch ${pinch} real ${real.toFixed(2)} n${v.length}: index flat ${stat?.[0]} deep ${stat?.[1]} | middle flat ${stat?.[2]} deep ${stat?.[3]} | fist ${stat?.[4]}`);
    }
  }
  p.close();
  return rows;
}

/**
 * Candidate strikes against ordinary movements, at 30 frames per second.
 * growth: largest size change in 230 ms. opening: fastest parting of the fingertips, palms per second.
 */
async function strikes() {
  const p = await HandProcessor.create('/', 'GPU');
  let t = 100;
  const base = { fist: 0, pinch: 0, others: 0, light: 0.5, noise: 0.03, x: 0.5, y: 0.5, roll: 0, size: 0.18, tilt: 0 };
  const ease = (k: number) => k * k * (3 - 2 * k);
  const cases: Record<string, (k: number) => Partial<FakePose>> = {
    'PUSH open palm': (k) => ({ size: 0.18 + 0.12 * k }),
    'push, fist': (k) => ({ size: 0.18 + 0.12 * k, fist: 1 }),
    'swing sideways': (k) => ({ x: 0.3 + 0.4 * k }),
    'swing down': (k) => ({ y: 0.35 + 0.35 * k }),
    'tilt the palm': (k) => ({ tilt: 0.7 * k }),
    'close the hand': (k) => ({ fist: k }),
    'open the hand': (k) => ({ fist: 1 - k }),
    'open a pinch': (k) => ({ pinch: 1 - k }),
  };
  const rows: string[] = [];
  for (const [label, f] of Object.entries(cases)) {
    for (const ms of [60, 130, 200, 300, 500]) {
      const s: { t: number; size: number; gap: number; curl: number }[] = [];
      let lost = 0;
      for (let i = 0; i < 40; i++) {
        const k = Math.min(1, Math.max(0, (i * 33.3 - 400) / ms));
        Object.assign(cam.pose, base, f(ease(k)));
        cam.draw();
        const bmp = await createImageBitmap(cam.canvas);
        const r = p.process(bmp, 640, 480, (t += 33.3), false);
        bmp.close();
        if (!r.frame) { if (i > 5) lost++; continue; }
        const m = measureHand(r.frame);
        if (i > 5) s.push({ t: i * 33.3, size: m.size, gap: m.gaps[0].flat, curl: Math.max(...m.curls) });
      }
      let growth = 0, opening = 0, curl = 0;
      for (const a of s) for (const b of s) {
        const dt = b.t - a.t;
        if (dt > 0 && dt <= 235 && Math.log(b.size / a.size) > growth) { growth = Math.log(b.size / a.size); curl = Math.max(a.curl, b.curl); }
        if (dt > 0 && dt <= 70) opening = Math.max(opening, ((b.gap - a.gap) / dt) * 1000);
      }
      rows.push(`${label} ${ms}ms: growth ${growth.toFixed(2)} (curl ${curl.toFixed(2)}), opening ${opening.toFixed(1)}, lost ${lost}`);
    }
  }
  p.close();
  return rows;
}

/** The whole recorder script played by the drawn hand on a virtual clock, so a slow page cannot spoil it. */
async function playScript(light = 0.35, noise = 0.03, look: Partial<FakePose> = {}, only?: string[]) {
  const p = await HandProcessor.create('/', 'GPU');
  let clock = 100, luma = 0;
  const takes: RecordedTake[] = [];
  for (const s of TAKES.filter((x) => !only || only.includes(x.id))) {
    const frames: RecordedTake['frames'] = [];
    const late = 180 + Math.random() * 150;
    for (let t = 0; t < s.ms; t += 33.3) {
      Object.assign(cam.pose, { others: 0.3, light, noise }, actorPose(s.id, s.cues, t, late), look);
      cam.draw();
      const bmp = await createImageBitmap(cam.canvas);
      const r = p.process(bmp, 640, 480, (clock += 33.3), false);
      bmp.close();
      luma = r.luma;
      frames.push(packFrame(r.frame && { ...r.frame, t }, t));
    }
    takes.push({ id: s.id, cues: s.cues, frames });
  }
  p.close();
  const rec: Recording = { id: '2000-01-01-00-00-00', version: 1, date: '', aspect: 4 / 3, mirror: true, light: luma, camera: 'drawn hand', calibration: null, thresholds: { ...DEFAULT_THRESHOLDS }, takes };
  return { rec, score: scoreRecording(rec) };
}

/** Cost of looking for two hands, with one and with two in the picture. */
async function twoHands() {
  const rows: string[] = [];
  for (const hands of [1, 2]) {
    const p = await HandProcessor.create('/', 'GPU', hands);
    for (const second of [false, true]) {
      let t = 100, ms = 0, n = 0, found = 0;
      for (let i = 0; i < 60; i++) {
        Object.assign(cam.pose, { fist: 0, pinch: 0, others: 0, light: 0.6, noise: 0.02, x: 0.27 + Math.sin(i / 9) * 0.03, y: 0.5, roll: 0, size: 0.17, tilt: 0, turn: 0, second });
        cam.draw();
        const bmp = await createImageBitmap(cam.canvas);
        const r = p.process(bmp, 640, 480, (t += 33), false);
        bmp.close();
        if (i < 15) continue;
        n++; ms += r.totalMs; found += (r.frame ? 1 : 0) + (r.second ? 1 : 0);
      }
      rows.push(`looking for ${hands}, ${second ? 2 : 1} in the picture: ${(ms / n).toFixed(1)} ms, found ${(found / n).toFixed(2)}`);
    }
    p.close();
  }
  cam.pose.second = false;
  return rows;
}

/** How the hand reads while it turns around the forearm, from the palm to its edge. */
async function edgeOn() {
  const p = await HandProcessor.create('/', 'GPU');
  const rows: string[] = [];
  let t = 100;
  for (const pose of [{ fist: 0, pinch: 0 }, { fist: 1, pinch: 0 }, { fist: 0, pinch: 1 }]) {
    for (const turn of [0, 0.4, 0.8, 1.1, 1.35, 1.57, -0.8, -1.35, -1.57]) {
      const v: number[][] = [];
      for (let i = 0; i < 24; i++) {
        Object.assign(cam.pose, { ...pose, others: 0, light: 0.6, noise: 0.02, x: 0.5 + Math.sin(i / 5) * 0.06, y: 0.5, roll: 0, size: 0.2, tilt: 0, turn, second: false });
        cam.draw();
        const bmp = await createImageBitmap(cam.canvas);
        const r = p.process(bmp, 640, 480, (t += 33), false);
        bmp.close();
        if (i < 8 || !r.frame) continue;
        const { lm, aspect } = r.frame, m = measureHand(r.frame), d = (a: number, b: number) => Math.hypot((lm[a].x - lm[b].x) * aspect, lm[a].y - lm[b].y);
        v.push([d(5, 17) / d(0, 9), Math.max(...m.curls), m.fist, m.pinchGap]);
      }
      const avg = (k: number) => (v.length ? (v.reduce((a, r) => a + r[k], 0) / v.length).toFixed(2) : '-');
      rows.push(`${pose.fist ? 'fist' : pose.pinch ? 'pinch' : 'open'} turn ${turn}: seen ${v.length}/16, width ${avg(0)}, max curl ${avg(1)}, fist ${avg(2)}, gap ${avg(3)}`);
    }
  }
  p.close();
  cam.pose.turn = 0;
  return rows;
}

async function speed(thread: 'worker' | 'page', delegate: Delegate) {
  Object.assign(cam.pose, { ...POSES.open, light: 1, noise: 0.01, x: 0.5, y: 0.5, roll: 0 });
  const tr = new Tracker();
  await tr.init({ thread, delegate });
  const v = document.createElement('video');
  v.muted = true; v.srcObject = cam.canvas.captureStream(30);
  // captureStream only sends a frame when the canvas is drawn.
  const kick = setInterval(() => cam.draw(), 33);
  await v.play();
  clearInterval(kick);
  let worst = 0, last = performance.now(), slow = 0, n = 0;
  const stop = performance.now() + 5000;
  tr.attach(v);
  await new Promise<void>((done) => {
    const loop = () => {
      const now = performance.now();
      worst = Math.max(worst, now - last); if (now - last > 20) slow++; n++; last = now;
      cam.draw();
      if (now > stop) done(); else requestAnimationFrame(loop);
    };
    loop();
  });
  tr.detach();
  const { inferMs, totalMs, latencyMs, cameraFps, resultFps, frames, framesWithHand } = tr.stats;
  const r = { thread, delegate, inferMs, totalMs, latencyMs, cameraFps, resultFps, frames, framesWithHand, pageFrames: n, slowPageFrames: slow, worstPageFrameMs: worst };
  log(JSON.stringify(r, (_, x) => (typeof x === 'number' ? +x.toFixed(1) : x)));
  return r;
}

Object.assign(window, { bench: { cam, accuracy, openings, strikes, twoHands, edgeOn, perform: playScript, speed, HandProcessor, measureHand } });
log('ready');
