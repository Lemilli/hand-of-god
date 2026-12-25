import { describe, expect, it } from 'vitest';
import { buildMeteors, buildNight, DAWN, outcome, SPECIALS, stars, waveAt, WAVES } from '../src/game/waves.ts';

describe('night', () => {
  it('is the same for the same seed and different for another', () => {
    expect(buildNight(5)).toEqual(buildNight(5));
    expect(buildNight(5)).not.toEqual(buildNight(6));
  });

  it('gets harder and leaves pauses for the arm', () => {
    for (let seed = 1; seed < 50; seed++) {
      const n = buildNight(seed);
      const crowd = n.filter((s) => ['grunt', 'runner', 'brute'].includes(s.kind)).length;
      expect(crowd).toBeGreaterThan(WAVES.reduce((s, w) => s + w.count, 0) * 0.75);
      const rate = WAVES.map((w, i) => n.filter((s) => s.wave === i).length / (w.to - w.from));
      expect(rate[1]).toBeGreaterThan(rate[0]);
      expect(rate[2]).toBeGreaterThan(rate[1]);
      for (let i = 1; i < WAVES.length; i++) {
        const lastOfPrev = Math.max(...n.filter((s) => s.wave === i - 1).map((s) => s.t));
        const first = Math.min(...n.filter((s) => s.wave === i).map((s) => s.t));
        expect(first - lastOfPrev).toBeGreaterThan(7);
      }
      expect(Math.max(...n.map((s) => s.t))).toBeLessThan(DAWN - 10);
      expect(n.find((s) => s.wave === 1)!.kind).not.toBe('brute');
    }
  });

  it('asks for different gestures: every special kind has a place, and the same scene never repeats', () => {
    for (let seed = 1; seed < 40; seed++) {
      const kinds = (night: number) => new Set(buildNight(seed, night).map((s) => s.kind));
      expect(kinds(1).has('bomb') && kinds(1).has('crystal')).toBe(true);
      expect(kinds(1).has('jelly')).toBe(false);
      for (const night of [2, 3, 6, 12]) for (const k of SPECIALS) expect(kinds(night).has(k)).toBe(true);
      // Every wave from the third night on needs at least two kinds of answer.
      const late = buildNight(seed, 6).filter((s) => s.wave > 0);
      for (const wave of [1, 2]) expect(new Set(late.filter((s) => s.wave === wave && (SPECIALS as string[]).includes(s.kind)).map((s) => s.kind)).size).toBeGreaterThan(1);
    }
  });

  it('gets harder with every night, up to a limit', () => {
    const size = [1, 2, 3, 5, 10, 30].map((n) => buildNight(4, n).length);
    for (let i = 1; i < size.length - 1; i++) expect(size[i]).toBeGreaterThan(size[i - 1]);
    expect(size[size.length - 1]).toBeLessThan(size[0] * 4.2);
    for (const s of buildNight(4, 30)) expect(s.t).toBeLessThan(DAWN - 8);
  });

  it('drops meteors one at a time, more on later nights, all before dawn', () => {
    for (let seed = 1; seed < 40; seed++) {
      const counts = [1, 2, 4, 8].map((n) => buildMeteors(seed, n).length);
      expect(counts[0]).toBeGreaterThanOrEqual(1);
      expect(counts[3]).toBeGreaterThan(counts[0]);
      for (const night of [1, 2, 5, 12]) {
        const m = buildMeteors(seed, night);
        expect(m.filter((q) => q.kind === 'giant').length).toBe(night >= 5 ? 2 : night >= 2 ? 1 : 0);
        m.forEach((q, i) => {
          if (i) expect(q.t - m[i - 1].t).toBeGreaterThan(2);
          expect(q.t).toBeLessThan(DAWN - 6);
        });
      }
    }
  });

  it('lasts two to three minutes', () => {
    expect(DAWN).toBeGreaterThanOrEqual(120);
    expect(DAWN).toBeLessThanOrEqual(180);
  });

  it('ends correctly', () => {
    expect(outcome(10, 5)).toBe('playing');
    expect(outcome(10, 0)).toBe('lost');
    expect(outcome(DAWN, 1)).toBe('won');
    expect(outcome(DAWN, 0)).toBe('lost');
    expect([stars(5, 5), stars(3, 5), stars(1, 5), stars(0, 5)]).toEqual([3, 2, 1, 0]);
  });

  it('knows when the player can rest', () => {
    expect(waveAt(20)).toEqual({ index: 0, resting: false });
    expect(waveAt(38).resting).toBe(true);
    expect(waveAt(100)).toEqual({ index: 2, resting: false });
  });
});
