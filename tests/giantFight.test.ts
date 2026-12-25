import { describe, expect, it } from 'vitest';
import { FIGHT, type FightNews, GiantFight } from '../src/game/giantFight.ts';

/** Pushes in a steady rhythm. */
function fight(o: { every: number; charge?: number; two?: boolean; palms?: number; stopAfter?: number; onLand?: boolean }) {
  const f = new GiantFight(), news: FightNews[] = [], dt = 1 / 60;
  let t = 0, next = 0.6;
  while (f.stage !== 'won' && f.stage !== 'lost' && t < 40) {
    t += dt;
    const palms = o.palms ?? (o.two === false ? 1 : 2), got = f.update(dt, palms);
    news.push(...got);
    const now = o.onLand ? got.includes('land') || (t > 0.6 && !f.pushes) || f.stage === 'final' : t >= next;
    if (now && f.pushes < (o.stopAfter ?? 99)) { const n = f.push({ charge: o.charge ?? 1, two: o.two ?? true }); if (n) news.push(n); next = t + o.every; }
  }
  return { f, t, news };
}

describe('giant fight', () => {
  it('takes three charged pushes and a last one, about six seconds', () => {
    const { f, t, news } = fight({ every: 0.9 });
    expect(f.stage).toBe('won');
    expect(f.pushes).toBe(4);
    expect(news.filter((n) => n === 'final')).toHaveLength(1);
    expect(t).toBeGreaterThan(3.5);
    expect(t).toBeLessThan(8);
  });

  it('is longer without the wind-up and with one hand, but can be won', () => {
    const plain = fight({ every: 0.9, charge: 0 }), one = fight({ every: 0.9, two: false });
    expect([plain.f.stage, one.f.stage]).toEqual(['won', 'won']);
    expect(plain.f.pushes).toBeGreaterThan(4);
    expect(one.f.pushes).toBeGreaterThan(4);
    expect(one.t).toBeLessThan(14);
  });

  it('rewards the right moment', () => {
    const { f, news } = fight({ every: 9, onLand: true });
    expect(news).toContain('perfect');
    expect(f.stage).toBe('won');
    expect(f.pushes).toBe(3);
  });

  it('crushes a player who only holds, slowly, and one without hands quickly', () => {
    const hold = fight({ every: 1, stopAfter: 0 }), none = fight({ every: 1, stopAfter: 0, palms: 0 });
    expect(hold.f.stage).toBe('lost');
    expect(hold.t).toBeGreaterThan(10);
    expect(none.t).toBeLessThan(3);
  });

  it('does not get stuck in the finale', () => {
    const { f, t } = fight({ every: 0.9, stopAfter: 3 });
    expect(f.stage).toBe('won');
    expect(f.tired).toBe(true);
    expect(t).toBeLessThan(6 + FIGHT.patience);
  });
});
