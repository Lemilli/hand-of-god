export type EnemyKind = 'grunt' | 'runner' | 'brute' | SpecialKind | 'mini' | 'bare';
/** Each of these gives in to one gesture only: a pinch, a slap, the whole hand. */
export type SpecialKind = 'bomb' | 'crystal' | 'jelly';
export const SPECIALS: SpecialKind[] = ['bomb', 'crystal', 'jelly'];

/** Small puzzles. In each one a different gesture is clearly the best. */
const SCENES: Record<string, EnemyKind[]> = {
  bomb: ['bomb'], crystal: ['crystal'], jelly: ['jelly'],
  /** Pinch the bomb and give it back to its friends. */
  party: ['grunt', 'grunt', 'bomb', 'grunt', 'grunt', 'runner'],
  /** Fingers slide off the front row: slap. */
  wall: ['crystal', 'crystal', 'crystal', 'grunt', 'grunt'],
  /** A slap makes more of them: scoop them all up. */
  family: ['mini', 'mini', 'jelly', 'mini', 'mini', 'mini'],
  /** Three different answers right after each other. */
  mix: ['bomb', 'crystal', 'jelly'],
};

/** The first two nights show the new ones slowly, one by one. Later nights mix them. */
function scenesOf(night: number, r: () => number): { t: number; scene: string }[] {
  if (night === 1) return [{ t: 46, scene: 'bomb' }, { t: 66, scene: 'party' }, { t: 95, scene: 'crystal' }, { t: 111, scene: 'wall' }, { t: 126, scene: 'party' }];
  if (night === 2) return [{ t: 12, scene: 'crystal' }, { t: 45, scene: 'jelly' }, { t: 60, scene: 'party' }, { t: 77, scene: 'family' }, { t: 95, scene: 'wall' }, { t: 107, scene: 'family' }, { t: 131, scene: 'party' }];
  const all = ['party', 'wall', 'family'], out: { t: number; scene: string }[] = [];
  // The same scene never comes twice in a row, so the same gesture does not either.
  let last = '';
  const next = () => { const o = all.filter((s) => s !== last); return (last = o[Math.floor(r() * o.length)]); };
  const fill = (from: number, to: number, n: number) => { for (let i = 0; i < n; i++) out.push({ t: from + ((i + r() * 0.6) / n) * (to - from), scene: next() }); };
  fill(8, 28, 1 + Math.floor(night / 5));
  fill(46, 80, Math.min(5, 2 + Math.floor(night / 3)));
  out.push({ t: 93, scene: 'mix' });
  fill(99, 131, Math.min(8, 3 + Math.floor(night / 2)));
  return out;
}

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
  // Part of the crowd gives its place to the scenes.
  const more = nightCrowd(night) * 0.8;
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
  for (const { t, scene } of scenesOf(night, r)) {
    const kinds = SCENES[scene], from = r() * Math.PI * 2, wave = waveAt(t).index;
    // A mix comes from three sides at once, everybody else walks together.
    kinds.forEach((kind, i) => out.push({ t: t + i * 0.12, kind, wave, angle: from + (scene === 'mix' ? (i * Math.PI * 2) / 3 : (i - (kinds.length - 1) / 2) * 0.085) }));
  }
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
