import { type Calibration, type GestureEvent, HandEngine, type Thresholds } from './gestures.ts';
import type { HandFrame, Pt } from './landmarks.ts';
import { atEdge, measureHand } from './metrics.ts';

export type CueKind = 'pinch' | 'open' | 'throw' | 'close' | 'slap';
/** What the player was asked to do, and when, ms from the start of the take. */
export interface Cue { t: number; do: CueKind }
export interface TakeScript { id: string; icon: string; title: string; text: string; ms: number; cues: Cue[] }

/** The first request comes after a quiet moment, the rest in an unhurried rhythm. */
const LEAD = 2500;
const repeat = (n: number, every: number, steps: [CueKind, number][]): Cue[] =>
  Array.from({ length: n }, (_, i) => steps.map(([kind, at]) => ({ t: LEAD + i * every + at, do: kind }))).flat();

/** The player starts every task, so there is time to read. The last two have no gestures at all: they catch false alarms. */
export const TAKES: TakeScript[] = [
  { id: 'pinch', icon: '🤏', title: 'Pinch, then let go a little', text: 'Part the fingers only a little, 1 to 2 cm, and keep them there until the next pinch.', ms: 18500, cues: repeat(4, 4000, [['pinch', 0], ['open', 2000]]) },
  { id: 'throw', icon: '🌊', title: 'Pinch, then throw', text: 'Pinch, then swing to any side and let go on the way.', ms: 20500, cues: repeat(4, 4500, [['pinch', 0], ['throw', 2200]]) },
  { id: 'close', icon: '✊', title: 'Close your hand, then open it', text: 'Close the whole hand, as if you grab everyone at once.', ms: 18500, cues: repeat(4, 4000, [['close', 0], ['open', 2000]]) },
  { id: 'slap', icon: '🖐️', title: 'Slap', text: 'Push your open palm towards the camera, fast, then pull it back.', ms: 17500, cues: repeat(5, 3000, [['slap', 0]]) },
  { id: 'reach', icon: '✊', title: 'Reach forward and close your hand', text: 'Move towards the camera while closing. Then open and come back.', ms: 16000, cues: repeat(3, 4500, [['close', 0], ['open', 2200]]) },
  { id: 'carry', icon: '🤏', title: 'Pinch and carry', text: 'Pinch and hold. Move your hand around until the end, then let go.', ms: 11500, cues: [{ t: LEAD, do: 'pinch' }, { t: 9500, do: 'open' }] },
  { id: 'carryAll', icon: '✊', title: 'Close your hand and carry', text: 'Close and hold. Move your hand around until the end, then open.', ms: 11000, cues: [{ t: LEAD, do: 'close' }, { t: 9000, do: 'open' }] },
  { id: 'move', icon: '👋', title: 'Just move your open hand', text: 'No gestures. Slow, fast, to the edges, any way you like.', ms: 12000, cues: [] },
  { id: 'lean', icon: '👋', title: 'Slowly closer and back', text: 'No gestures. Move your hand to the camera and back without a jerk.', ms: 10000, cues: [] },
];

/** One camera result: 21 points in the picture and in 3D, as flat number lists. No image. */
export interface RecordedFrame { t: number; hand: null | { lm: number[]; world: number[]; score: number; handed: 'Left' | 'Right' } }
export interface RecordedTake { id: string; cues: Cue[]; frames: RecordedFrame[] }
export interface Recording {
  /** Also the file name, so a later save of the same recording replaces the earlier one. */
  id: string;
  version: 1; date: string; aspect: number; mirror: boolean; light: number; camera: string;
  calibration: Calibration | null; thresholds: Thresholds; takes: RecordedTake[];
}

const flat = (p: Pt[], k: number) => p.flatMap((q) => [q.x, q.y, q.z].map((v) => Math.round(v * k) / k));
const points = (v: number[]): Pt[] => Array.from({ length: v.length / 3 }, (_, i) => ({ x: v[i * 3], y: v[i * 3 + 1], z: v[i * 3 + 2] }));

/** @param t ms from the start of the take */
export const packFrame = (f: HandFrame | null, t: number): RecordedFrame => ({
  t: Math.round(t), hand: f && { lm: flat(f.lm, 1e4), world: flat(f.world, 1e5), score: Math.round(f.score * 100) / 100, handed: f.handed },
});

/** The recorded points as frames the engine understands. Times stay relative to the task. */
export function* framesOf(rec: Recording, take: RecordedTake): Generator<{ t: number; hand: HandFrame | null }> {
  for (const f of take.frames) {
    yield { t: f.t, hand: f.hand && { t: f.t + 1000, aspect: rec.aspect, lm: points(f.hand.lm), world: points(f.hand.world), score: f.hand.score, handed: f.hand.handed } };
  }
}

/** A stretch of time when the hand really was closed. */
export interface Hold { kind: 'pinch' | 'fist'; from: number; to: number }

/**
 * What the hand really did, worked out afterwards. Unlike the game it may look into the future: every
 * value is the median of the frames around it, so wobbles disappear and real openings stay.
 */
export function holdsOf(rec: Recording, take: RecordedTake): Hold[] {
  const seen: { t: number; gap: number; curl: number; edge: boolean }[] = [];
  for (const { t, hand } of framesOf(rec, take)) {
    if (!hand) continue;
    const m = measureHand(hand);
    seen.push({ t, gap: m.gaps[0].flat, curl: [...m.curls].sort((x, y) => x - y)[1], edge: atEdge(m.palm) });
  }
  const around = (i: number, key: 'gap' | 'curl') => {
    const v = seen.slice(Math.max(0, i - 3), i + 4).map((q) => q[key]).sort((x, y) => x - y);
    return v[v.length >> 1];
  };
  const out: Hold[] = [];
  let open: Hold | null = null;
  seen.forEach((q, i) => {
    const curl = around(i, 'curl'), gap = around(i, 'gap');
    const kind = q.edge ? null : curl > 0.6 ? 'fist' : gap < (open?.kind === 'pinch' ? 0.45 : 0.32) && curl < 0.5 ? 'pinch' : null;
    if (open && kind !== open.kind) { out.push(open); open = null; }
    if (kind && !open) open = { kind, from: q.t, to: q.t };
    if (open) open.to = q.t;
  });
  if (open) out.push(open);
  // With tiny openings the gap drifts more than it opens, so its level says nothing about holding.
  // Such a task is judged by the requests alone.
  const cues = take.cues.filter((c) => c.do === 'open' || c.do === 'throw');
  const wide = cues.filter((c) => seen.some((q, i) => q.t > c.t && q.t < c.t + 1500 && around(i, 'gap') > 0.6));
  if (out.some((h) => h.kind === 'pinch') && wide.length < cues.length / 2) return [];
  // Closing the hand passes through a pinch for a moment.
  return out.filter((h) => h.to - h.from > 250);
}

export interface ScoreRow { name: string; right: number; total: number; /** Median ms from the cue to the event. It includes the person's reaction. */ delay: number }
export interface Extra { take: string; type: GestureEvent['type']; t: number }
export interface Score {
  /** Did the game understand every request? */
  rows: ScoreRow[];
  /** Requests that fell into a camera freeze and cannot be judged. */
  frozen: number;
  /** Events that match neither a request nor anything the hand really did. */
  extras: Extra[]; extrasPerMinute: number;
  /** Every time the hand really was closed: was it held from start to end without a drop? */
  holds: { total: number; whole: number; drops: number; /** Median ms from the fingers parting to the game letting go. */ releaseMs: number };
  seen: number;
  /** Pauses without any camera frame: a busy or hidden page, not a gesture problem. */
  stalls: number;
}

const NAMES: Record<CueKind, string> = { pinch: 'Pinch', open: 'Let go', throw: 'Throw', close: 'Grab all', slap: 'Slap' };
/** People move before the cue, because they see it coming, or well after it. */
const EARLY = 700, LATE = 1500;

function fits(e: GestureEvent, kind: CueKind) {
  if (kind === 'pinch') return e.type === 'pinchStart';
  if (kind === 'close') return e.type === 'fistStart';
  if (kind === 'slap') return e.type === 'slap';
  if ((e.type !== 'pinchEnd' && e.type !== 'fistEnd') || (e.byLoss && kind === 'open')) return false;
  return kind === 'open' || Math.hypot(e.vx, e.vy) > 0.5;
}

/** Runs the current gesture code over the recorded points and compares it with what was asked and done. */
export function scoreRecording(rec: Recording, thresholds: Thresholds = rec.thresholds): Score {
  const rows = new Map<CueKind, { right: number; total: number; delays: number[] }>();
  const extras: Extra[] = [], releases: number[] = [];
  const holds = { total: 0, whole: 0, drops: 0, releaseMs: 0 };
  let seen = 0, frames = 0, ms = 0, stalls = 0, frozen = 0;
  for (const take of rec.takes) {
    const engine = new HandEngine();
    engine.mirror = rec.mirror;
    engine.calibration = rec.calibration;
    engine.thresholds = { ...thresholds };
    const got: { e: GestureEvent; t: number; used: boolean }[] = [];
    const freezes: [number, number][] = [];
    take.frames.forEach((f, i) => {
      const before = take.frames[i - 1]?.t ?? f.t;
      if (f.t - before > 150) stalls++;
      if (f.t - before > 600) freezes.push([before, f.t]);
    });
    for (const f of framesOf(rec, take)) {
      frames++;
      if (f.hand) seen++;
      // Engine time must not start at zero.
      const t = f.t + 1000;
      engine.ingest(f.hand, t);
      const g = engine.sample(t).gesture;
      engine.carrying = g === 'pinch' || g === 'fist';
      for (const e of engine.drain()) if (e.type !== 'found' && e.type !== 'lost') got.push({ e, t: f.t, used: false });
    }
    ms += take.frames.length ? take.frames[take.frames.length - 1].t - take.frames[0].t : 0;
    for (const cue of take.cues) {
      if (freezes.some(([a, b]) => b > cue.t - 200 && a < cue.t + 900)) { frozen++; continue; }
      const row = rows.get(cue.do) ?? { right: 0, total: 0, delays: [] };
      rows.set(cue.do, row);
      row.total++;
      const hit = got.filter((g) => !g.used && g.t >= cue.t - EARLY && g.t <= cue.t + LATE && fits(g.e, cue.do))
        // The one closest to the usual reaction time.
        .sort((a, b) => Math.abs(a.t - cue.t - 300) - Math.abs(b.t - cue.t - 300))[0];
      if (!hit) continue;
      hit.used = true;
      row.right++;
      row.delays.push(hit.t - cue.t);
    }
    // The person may practise or repeat a gesture: that is real too, and must work just as well.
    for (const h of holdsOf(rec, take)) {
      const starts = got.filter((g) => g.e.type.endsWith('Start') && g.t > h.from - 300 && g.t < h.to);
      const ends = got.filter((g) => g.e.type.endsWith('End') && g.t > h.from && g.t < h.to + 600);
      // Letting go a little on request looks like holding on afterwards, but it is no drop.
      const early = ends.filter((g) => g.t < h.to - 120 && !g.used), last = ends.find((g) => g.t >= h.to - 120);
      const grabbed = starts.some((g) => g.t < h.from + 400);
      holds.total++;
      holds.drops += early.length;
      if (grabbed && !early.length) holds.whole++;
      if (last) releases.push(last.t - h.to);
      if (starts[0]) starts[0].used = true;
      if (h.kind === 'fist') starts.filter((g) => g.e.type === 'fistStart').slice(0, 1).forEach((g) => { g.used = true; });
      if (last) last.used = true;
    }
    got.forEach((g, i) => {
      if (g.used || (take.id === 'slap' && g.e.type === 'slap')) return;
      // Closing the hand through a pinch is fine: the pinch simply grows into the grab.
      if (g.e.type === 'pinchStart' && got[i + 1]?.e.type === 'fistStart' && got[i + 1].t - g.t < 900) return;
      extras.push({ take: take.id, type: g.e.type, t: g.t });
    });
  }
  const median = (v: number[]) => (v.length ? [...v].sort((a, b) => a - b)[v.length >> 1] : 0);
  holds.releaseMs = median(releases);
  return {
    rows: [...rows].map(([kind, r]) => ({ name: NAMES[kind], right: r.right, total: r.total, delay: median(r.delays) })),
    frozen, extras, extrasPerMinute: ms ? extras.length / (ms / 60000) : 0, holds, seen: frames ? seen / frames : 0, stalls,
  };
}
