export type PowerId = 'slap' | 'grab' | 'boom' | 'frost' | 'storm' | 'tower' | 'watch' | 'walls' | 'builders' | 'sand';
/** How many times each power was picked. */
export type Powers = Partial<Record<PowerId, number>>;

export interface PowerInfo {
  id: PowerId; icon: string; name: string;
  /** Hand powers change what the player does, village powers work by themselves. */
  kind: 'hand' | 'village';
  /** One short line per level, read in two seconds. */
  text: string[];
}

export const POWERS: PowerInfo[] = [
  { id: 'slap', icon: '🖐️', name: 'Mighty Slap', kind: 'hand', text: ['Your slap hits a wider circle', 'An even wider slap', 'The widest slap of all'] },
  { id: 'grab', icon: '✊', name: 'Giant Grip', kind: 'hand', text: ['Grab enemies from a bigger circle', 'An even bigger circle', 'Half a wave in one fist'] },
  { id: 'boom', icon: '🔥', name: 'Fireball Throw', kind: 'hand', text: ['Thrown enemies explode where they land', 'Bigger explosions', 'Huge explosions'] },
  { id: 'frost', icon: '❄️', name: 'Frost Slap', kind: 'hand', text: ['Your slap freezes everyone around it', 'Ice spreads wider and lasts longer', 'A slap brings winter'] },
  { id: 'storm', icon: '⚡', name: 'Storm Shield', kind: 'hand', text: ['A blocked meteor strikes 4 enemies with lightning', 'Lightning strikes 7 enemies', 'Lightning strikes 11 enemies'] },
  { id: 'tower', icon: '🗼', name: 'Second Tower', kind: 'village', text: ['One more tower, with a guard on top'] },
  { id: 'watch', icon: '🪨', name: 'Night Watch', kind: 'village', text: ['A guard is on the tower from the start, throws come faster', 'One more guard, and every rock knocks out'] },
  { id: 'walls', icon: '🧱', name: 'Stone Walls', kind: 'village', text: ['Every house is much stronger', 'Even stronger houses', 'Houses like castles'] },
  { id: 'builders', icon: '🔨', name: 'Busy Builders', kind: 'village', text: ['A builder repairs houses without being asked', 'One more builder, and all work faster'] },
  { id: 'sand', icon: '🏖️', name: 'Sticky Sand', kind: 'village', text: ['Enemies get stuck in the sand on the beach', 'Even stickier sand'] },
];

export const powerInfo = (id: PowerId) => POWERS.find((p) => p.id === id)!;

/** What each level is worth. Index 0 is a hand without the power. */
export const WORTH = {
  slap: [1, 1.3, 1.55, 1.8],
  grab: [1, 1.25, 1.48, 1.7],
  boom: [0, 1.7, 2.3, 2.9],
  frost: [0, 2.6, 3.4, 4.2],
  frostReach: [0, 1.2, 1.8, 2.6],
  storm: [0, 4, 7, 11],
  throwEvery: [2.3, 1.6, 1.3],
  rock: [0.5, 0.5, 1],
  house: [100, 140, 180, 225],
  repair: [15, 18, 27],
  sand: [1, 0.6, 0.4],
};

export const picks = (p: Powers) => Object.values(p).reduce((a, b) => a + (b ?? 0), 0);
export const MOST = POWERS.reduce((a, p) => a + p.text.length, 0);

/** One pick for every night won. A closed tab does not lose it: it waits for the next start. */
export const owed = (night: number, p: Powers) => Math.max(0, Math.min(MOST, night - 1) - picks(p));

/** Three different cards, always at least one for the hand and one for the village while there are any. */
export function offer(have: Powers, random: () => number = Math.random): PowerInfo[] {
  const left = POWERS.filter((p) => (have[p.id] ?? 0) < p.text.length);
  for (let i = left.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [left[i], left[j]] = [left[j], left[i]]; }
  const out = [left.find((p) => p.kind === 'hand'), left.find((p) => p.kind === 'village')].filter((p) => p !== undefined);
  for (const p of left) if (out.length < 3 && !out.includes(p)) out.push(p);
  // The hand card should not always be the first one.
  const turn = Math.floor(random() * out.length);
  return [...out.slice(turn), ...out.slice(0, turn)];
}

/** Saved data can be old or edited by hand. */
export function clean(raw: unknown): Powers {
  const out: Powers = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const p of POWERS) {
    const v = (raw as Record<string, unknown>)[p.id];
    if (typeof v === 'number' && v >= 1) out[p.id] = Math.min(p.text.length, Math.floor(v));
  }
  return out;
}
