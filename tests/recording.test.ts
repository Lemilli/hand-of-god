import { describe, expect, it } from 'vitest';
import { type Recording, scoreRecording, TAKES } from '../src/input/recording.ts';
import { record } from './performer.ts';

describe('recording', () => {
  it('scores a person who does everything right', () => {
    for (const late of [0, 250, 500]) {
      const s = scoreRecording(record(late));
      expect(s.rows.map((r) => `${r.name} ${r.right}/${r.total}`)).toEqual(['Pinch 9/9', 'Let go 13/13', 'Throw 4/4', 'Grab all 8/8', 'Slap 5/5']);
      expect(s.extras).toEqual([]);
      expect(s.seen).toBe(1);
      expect(s.stalls).toBe(0);
      expect(s.holds.drops).toBe(0);
      expect(s.holds.whole).toBe(s.holds.total);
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
