import { describe, expect, it } from 'vitest';
import { FIGHT, type FightNews, GiantFight } from '../src/game/giantFight.ts';

/** Pushes in a steady rhythm. */
function fight(o: { every: number; hands?: 1 | 2; charge?: number; two?: boolean; palms?: number; stopAfter?: number; onLand?: boolean }) {
  const f = new GiantFight(o.hands ?? 2), news: FightNews[] = [], dt = 1 / 60;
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

  it('is longer without the wind-up, but can be won', () => {
    const plain = fight({ every: 0.9, charge: 0 });
    expect(plain.f.stage).toBe('won');
    expect(plain.f.pushes).toBeGreaterThan(4);
  });

  it('is clearly not enough with one hand of two, but a stubborn one still wins', () => {
    const one = fight({ every: 0.9, two: false }), hold = fight({ every: 1, stopAfter: 0, palms: 1 });
    expect(one.f.stage).toBe('won');
    expect(one.news).toContain('weak');
    expect(one.news).not.toContain('push');
    // Six pushes and the last one: twice the work, not a punishment.
    expect(one.f.pushes).toBe(7);
    expect(hold.f.stage).toBe('lost');
    expect(hold.t).toBeLessThan(10);
    expect(hold.t).toBeGreaterThan(6);
  });

  it('takes a mouse or a finger as both hands', () => {
    const { f, news } = fight({ every: 0.9, hands: 1, palms: 1 });
    expect(f.pushes).toBe(4);
    expect(news).not.toContain('weak');
  });

  it('greets the second hand once, and forgives it for leaving the picture for a moment', () => {
    const f = new GiantFight(2), run = (s: number, palms: number) => { const n: FightNews[] = []; for (let i = 0; i < s * 60; i++) n.push(...f.update(1 / 60, palms)); return n; };
    expect(run(1.5, 1)).not.toContain('join');
    expect(f.half).toBe(true);
    expect(run(1, 2).filter((n) => n === 'join')).toHaveLength(1);
    expect(run(0.5, 1)).not.toContain('join');
    expect(f.half).toBe(false);
    expect(f.push({ charge: 1, two: false })).toBe('push');
    run(1.2, 1);
    expect(f.half).toBe(true);
    // Both hands from the first moment: no fuss.
    const g = new GiantFight(2);
    expect(g.update(1 / 60, 2)).not.toContain('join');
    expect(g.half).toBe(false);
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
