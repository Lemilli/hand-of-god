export type EnemyKind = 'grunt' | 'runner' | 'brute';

export interface Spawn { t: number; kind: EnemyKind; angle: number; wave: number }
export interface Wave { from: number; to: number; count: number; runners: number; brutes: number; group: number }

/** Seconds from the start of the night. Gaps between waves let the arm rest. */
export const WAVES: Wave[] = [
  { from: 2, to: 32, count: 8, runners: 0, brutes: 0, group: 1 },
  { from: 42, to: 82, count: 26, runners: 7, brutes: 2, group: 3 },
  { from: 92, to: 134, count: 48, runners: 15, brutes: 5, group: 4 },
];
/** The sun rises: every enemy still on the island runs away. */
export const DAWN = 150;

export function seeded(seed: number) {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Every night won makes the next one harder: more enemies, and faster and stronger ones. The player
 * gets a new power every night too, so from the fifth night on the enemies grow quicker.
 */
const late = (night: number) => Math.max(0, night - 4);
export const nightCrowd = (night: number) => Math.min(3.4, 1 + 0.22 * (night - 1) + 0.04 * late(night));
export const nightSpeed = (night: number) => Math.min(2.1, 1 + 0.05 * (night - 1) + 0.025 * late(night));
export const nightHit = (night: number) => 1 + 0.08 * (night - 1) + 0.16 * late(night);
/** Share of big ones on top of the crowd. */
export const nightBrutes = (night: number) => Math.min(2.6, 1 + 0.12 * late(night));

/** The whole night as a list, sorted by time. Same seed and number, same night. */
export function buildNight(seed: number, night = 1): Spawn[] {
  const more = nightCrowd(night);
  const r = seeded(seed), out: Spawn[] = [];
  WAVES.forEach((plan, wave) => {
    const w = { ...plan, count: Math.round(plan.count * more), runners: Math.round(plan.runners * more), brutes: Math.round(plan.brutes * more * nightBrutes(night)) };
    const kinds: EnemyKind[] = Array.from({ length: w.count }, (_, i) => (i < w.brutes ? 'brute' : i < w.brutes + w.runners ? 'runner' : 'grunt'));
    // Shuffle, but a wave never opens with a brute: the player needs a moment first.
    for (let i = kinds.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [kinds[i], kinds[j]] = [kinds[j], kinds[i]]; }
    if (kinds[0] === 'brute') { const j = kinds.indexOf('grunt'); [kinds[0], kinds[j]] = [kinds[j], kinds[0]]; }
    let i = 0, angle = r() * Math.PI * 2;
    const groups: EnemyKind[][] = [];
    while (i < kinds.length) { const n = 1 + Math.floor(r() * w.group); groups.push(kinds.slice(i, i + n)); i += n; }
    groups.forEach((g, k) => {
      // Slightly faster towards the end of the wave.
      const p = groups.length > 1 ? Math.pow(k / (groups.length - 1), 0.85) : 0;
      angle += Math.PI * (0.45 + r() * 1.1);
      g.forEach((kind, n) => out.push({ t: w.from + p * (w.to - w.from) + n * 0.45, kind, angle: angle + (n - 1) * 0.13, wave }));
    });
  });
  return out.sort((a, b) => a.t - b.t);
}

export interface MeteorPlan { t: number; kind: 'small' | 'giant' }

/** Falling stars of the night, sorted by time. Never two at once: there is only one main hand. */
export function buildMeteors(seed: number, night: number): MeteorPlan[] {
  const r = seeded(seed * 7 + 13), out: MeteorPlan[] = [];
  if (night >= 2) out.push({ t: 121 + r() * 3, kind: 'giant' });
  if (night >= 5) out.push({ t: 62 + r() * 5, kind: 'giant' });
  // The first night shows two, calmly. Later they also come in the first wave.
  const count = Math.min(9, 1 + night), from = night === 1 ? 50 : 20, to = 138;
  for (let i = 0; i < count; i++) {
    let t = from + ((i + 0.25 + r() * 0.5) / count) * (to - from);
    for (const g of out) if (g.kind === 'giant' && Math.abs(g.t + 2 - t) < 12) t = t < g.t + 2 ? g.t - 10 : g.t + 14;
    out.push({ t: Math.min(to, t), kind: 'small' });
  }
  out.sort((a, b) => a.t - b.t);
  return out.filter((m, i) => m.kind === 'giant' || i === 0 || m.t - out[i - 1].t >= 5.5);
}

export function waveAt(t: number): { index: number; resting: boolean } {
  for (let i = WAVES.length - 1; i >= 0; i--) if (t >= WAVES[i].from) return { index: i, resting: i < WAVES.length - 1 && t > WAVES[i].to + 4 };
  return { index: 0, resting: true };
}

export type Outcome = 'playing' | 'won' | 'lost';

export function outcome(t: number, housesStanding: number): Outcome {
  if (housesStanding <= 0) return 'lost';
  return t >= DAWN ? 'won' : 'playing';
}

export function stars(housesStanding: number, housesTotal: number): number {
  if (housesStanding <= 0) return 0;
  if (housesStanding === housesTotal) return 3;
  return housesStanding >= housesTotal * 0.6 ? 2 : 1;
}
