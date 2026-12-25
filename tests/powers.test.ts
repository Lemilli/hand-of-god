import { describe, expect, it } from 'vitest';
import { clean, MOST, offer, owed, picks, POWERS, type Powers, WORTH } from '../src/game/powers.ts';
import { seeded } from '../src/game/waves.ts';

describe('powers', () => {
  it('offers three different cards, with a choice between the hand and the village', () => {
    for (let seed = 1; seed < 200; seed++) {
      const o = offer({}, seeded(seed));
      expect(new Set(o.map((p) => p.id)).size).toBe(3);
      expect(new Set(o.map((p) => p.kind)).size).toBe(2);
    }
  });

  it('never offers a finished power, and ends without a crash when everything is taken', () => {
    const have: Powers = {}, r = seeded(5);
    let n = 0;
    for (let o = offer(have, r); o.length; o = offer(have, r)) {
      const p = o[Math.floor(r() * o.length)];
      have[p.id] = (have[p.id] ?? 0) + 1;
      expect(have[p.id]).toBeLessThanOrEqual(p.text.length);
      n++;
    }
    expect(n).toBe(MOST);
  });

  it('owes one pick for every night won', () => {
    expect(owed(1, {})).toBe(0);
    expect(owed(2, {})).toBe(1);
    expect(owed(4, { slap: 2, walls: 1 })).toBe(0);
    expect(owed(4, { slap: 1 })).toBe(2);
    expect(owed(99, {})).toBe(MOST);
  });

  it('survives broken saved data', () => {
    expect(clean(null)).toEqual({});
    expect(clean('x')).toEqual({});
    expect(clean({ slap: 99, grab: -1, boom: 'a', nothing: 3, walls: 1.7 })).toEqual({ slap: 3, walls: 1 });
    expect(picks(clean({ slap: 2, tower: 5 }))).toBe(3);
  });

  it('has a value for every level', () => {
    for (const id of ['slap', 'grab', 'boom', 'frost', 'storm', 'sand'] as const) expect(WORTH[id]).toHaveLength(POWERS.find((p) => p.id === id)!.text.length + 1);
    expect(WORTH.house).toHaveLength(4);
    expect(WORTH.repair).toHaveLength(3);
    expect(WORTH.throwEvery).toHaveLength(3);
  });
});
