import { type Calibration, type GestureEvent, HandEngine, type Thresholds } from './gestures.ts';
import type { HandFrame, Pt } from './landmarks.ts';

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
  { id: 'pinch', icon: '🤏', title: 'Pinch, then let go a little', text: 'Bring thumb and finger together, then part them only slightly.', ms: 18500, cues: repeat(4, 4000, [['pinch', 0], ['open', 2000]]) },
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

export interface ScoreRow { name: string; right: number; total: number; /** Median ms from the cue to the event. It includes the person's reaction. */ delay: number }
export interface Extra { take: string; type: GestureEvent['type']; t: number }
export interface Score { rows: ScoreRow[]; extras: Extra[]; /** Events nobody asked for, per minute. */ extrasPerMinute: number; seen: number; /** Pauses without any camera frame: a busy or hidden page, not a gesture problem. */ stalls: number }

const NAMES: Record<CueKind, string> = { pinch: 'Pinch', open: 'Let go', throw: 'Throw', close: 'Grab all', slap: 'Slap' };
/** People move a bit before the cue, because they see it coming, or up to a second after. */
const EARLY = 400, LATE = 1500;

function fits(e: GestureEvent, kind: CueKind) {
  if (kind === 'pinch') return e.type === 'pinchStart';
  if (kind === 'close') return e.type === 'fistStart';
  if (kind === 'slap') return e.type === 'slap';
  if ((e.type !== 'pinchEnd' && e.type !== 'fistEnd') || (e.byLoss && kind === 'open')) return false;
  return kind === 'open' || Math.hypot(e.vx, e.vy) > 0.5;
}

/** Runs the current gesture code over the recorded points and compares it with what was asked. */
export function scoreRecording(rec: Recording, thresholds: Thresholds = rec.thresholds): Score {
  const rows = new Map<CueKind, { right: number; total: number; delays: number[] }>();
  const extras: Extra[] = [];
  let seen = 0, frames = 0, ms = 0, stalls = 0;
  for (const take of rec.takes) {
    const engine = new HandEngine();
    engine.mirror = rec.mirror;
    engine.calibration = rec.calibration;
    engine.thresholds = { ...thresholds };
    const got: { e: GestureEvent; t: number; used: boolean }[] = [];
    take.frames.forEach((f, i) => { if (i && f.t - take.frames[i - 1].t > 150) stalls++; });
    for (const f of take.frames) {
      frames++;
      if (f.hand) seen++;
      // Engine time must not start at zero.
      const t = f.t + 1000;
      engine.ingest(f.hand && { t, aspect: rec.aspect, lm: points(f.hand.lm), world: points(f.hand.world), score: f.hand.score, handed: f.hand.handed }, t);
      const g = engine.sample(t).gesture;
      engine.carrying = g === 'pinch' || g === 'fist';
      for (const e of engine.drain()) if (e.type !== 'found' && e.type !== 'lost') got.push({ e, t: f.t, used: false });
    }
    ms += take.frames.length ? take.frames[take.frames.length - 1].t - take.frames[0].t : 0;
    for (const cue of take.cues) {
      const row = rows.get(cue.do) ?? { right: 0, total: 0, delays: [] };
      rows.set(cue.do, row);
      row.total++;
      const hit = got.find((g) => !g.used && g.t >= cue.t - EARLY && g.t <= cue.t + LATE && fits(g.e, cue.do));
      if (!hit) continue;
      hit.used = true;
      row.right++;
      row.delays.push(hit.t - cue.t);
    }
    got.forEach((g, i) => {
      if (g.used) return;
      // Closing the hand through a pinch is fine: the pinch simply grows into the grab.
      if (g.e.type === 'pinchStart' && got[i + 1]?.e.type === 'fistStart' && got[i + 1].t - g.t < 900) return;
      extras.push({ take: take.id, type: g.e.type, t: g.t });
    });
  }
  const median = (v: number[]) => (v.length ? [...v].sort((a, b) => a - b)[v.length >> 1] : 0);
  return {
    rows: [...rows].map(([kind, r]) => ({ name: NAMES[kind], right: r.right, total: r.total, delay: median(r.delays) })),
    extras, extrasPerMinute: ms ? extras.length / (ms / 60000) : 0, seen: frames ? seen / frames : 0, stalls,
  };
}
