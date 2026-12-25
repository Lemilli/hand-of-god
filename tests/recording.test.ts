import { describe, expect, it } from 'vitest';
import { actorPose } from '../src/input/actor.ts';
import { DEFAULT_THRESHOLDS } from '../src/input/gestures.ts';
import { type Cue, packFrame, type Recording, scoreRecording, TAKES } from '../src/input/recording.ts';
import { syntheticFrame } from '../src/input/syntheticHand.ts';
import { rng } from './helpers.ts';

/** Follows the requests a bit late, with a shaky camera. */
function perform(take: string, cues: Cue[], ms: number, late: number, skip = -1, fps = 30) {
  const random = rng(late + ms), frames = [];
  // Frames of a real camera are not perfectly even.
  for (let t = random() * 30; t < ms; t += (1000 / fps) * (0.85 + random() * 0.3)) frames.push(packFrame(syntheticFrame({ ...actorPose(take, cues, t, late, skip), t, noise: 0.02, random }), t));
  return frames;
}

const record = (late: number, skipIn?: string, fps = 30): Recording => ({
  id: '2026-12-25-00-00-00', version: 1, date: '', aspect: 4 / 3, mirror: true, light: 0.5, camera: 'test', calibration: null, thresholds: DEFAULT_THRESHOLDS,
  takes: TAKES.map((s) => ({ id: s.id, cues: s.cues, frames: perform(s.id, s.cues, s.ms, late, s.id === skipIn ? 0 : -1, fps) })),
});

describe('recording', () => {
  it('scores a person who does everything right', () => {
    for (const late of [0, 250, 500]) {
      const s = scoreRecording(record(late));
      expect(s.rows.map((r) => `${r.name} ${r.right}/${r.total}`)).toEqual(['Pinch 9/9', 'Let go 13/13', 'Throw 4/4', 'Grab all 8/8', 'Slap 5/5']);
      expect(s.extras).toEqual([]);
      expect(s.seen).toBe(1);
      expect(s.stalls).toBe(0);
    }
  });

  it('still works when a dark room slows the camera down', () => {
    for (const [fps, atLeast] of [[20, 0.99], [15, 0.97], [10, 0.9]]) {
      let right = 0, total = 0, extras = 0;
      for (let late = 100; late < 400; late += 25) {
        const s = scoreRecording(record(late, undefined, fps));
        for (const r of s.rows) { right += r.right; total += r.total; }
        extras += s.extras.length;
      }
      expect(right / total, `${fps} fps`).toBeGreaterThanOrEqual(atLeast);
      expect(extras / 12, `${fps} fps, extra per recording`).toBeLessThanOrEqual(1);
    }
  });

  it('notices a missed gesture', () => {
    const s = scoreRecording(record(200, 'slap'));
    expect(s.rows.find((r) => r.name === 'Slap')).toMatchObject({ right: 4, total: 5 });
  });

  it('notices gestures nobody asked for', () => {
    const rec = record(200), slaps = rec.takes.find((t) => t.id === 'slap')!;
    rec.takes.find((t) => t.id === 'move')!.frames = slaps.frames;
    const s = scoreRecording(rec);
    expect(s.extras.length).toBe(5);
    expect(s.extras.every((e) => e.take === 'move' && e.type === 'slap')).toBe(true);
  });

  it('survives frames without a hand and keeps no picture', () => {
    const rec = record(200);
    rec.takes[0].frames = rec.takes[0].frames.map((f, i) => (i % 9 ? f : { t: f.t, hand: null }));
    const s = scoreRecording(JSON.parse(JSON.stringify(rec)) as Recording);
    expect(s.seen).toBeLessThan(1);
    expect(s.rows[0].right).toBeGreaterThanOrEqual(8);
    expect(Object.keys(rec.takes[1].frames[0].hand!).sort()).toEqual(['handed', 'lm', 'score', 'world']);
  });

  it('reports a stalled camera instead of blaming the gestures', () => {
    const rec = record(200);
    rec.takes[1].frames = rec.takes[1].frames.filter((f) => f.t % 1500 > 600);
    expect(scoreRecording(rec).stalls).toBeGreaterThan(5);
  });

  it('is unhurried: a quiet start and at least two seconds between requests', () => {
    for (const take of TAKES) {
      take.cues.forEach((c, i) => expect(c.t - (i ? take.cues[i - 1].t : 0), take.id).toBeGreaterThanOrEqual(2000));
      if (take.cues.length) expect(take.ms - take.cues[take.cues.length - 1].t).toBeGreaterThanOrEqual(1500);
    }
    expect(TAKES.reduce((s, t) => s + t.ms, 0) / 1000).toBeLessThan(150);
  });
});
