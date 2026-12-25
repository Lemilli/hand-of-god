import { actorPose } from '../src/input/actor.ts';
import { DEFAULT_THRESHOLDS } from '../src/input/gestures.ts';
import { type Cue, packFrame, type Recording, TAKES } from '../src/input/recording.ts';
import { syntheticFrame } from '../src/input/syntheticHand.ts';
import { rng } from './helpers.ts';

/** Follows the requests a bit late, with a shaky camera. */
function perform(take: string, cues: Cue[], ms: number, late: number, skip = -1, fps = 30) {
  const random = rng(late + ms), frames = [];
  // Frames of a real camera are not perfectly even.
  for (let t = random() * 30; t < ms; t += (1000 / fps) * (0.85 + random() * 0.3)) frames.push(packFrame(syntheticFrame({ ...actorPose(take, cues, t, late, skip), t, noise: 0.02, random }), t));
  return frames;
}

/** A whole recording by an imaginary person. */
export const record = (late: number, skipIn?: string, fps = 30): Recording => ({
  id: '2026-12-25-00-00-00', version: 1, date: '', aspect: 4 / 3, mirror: true, light: 0.5, camera: 'test', calibration: null, thresholds: DEFAULT_THRESHOLDS,
  takes: TAKES.map((s) => ({ id: s.id, cues: s.cues, frames: perform(s.id, s.cues, s.ms, late, s.id === skipIn ? 0 : -1, fps) })),
});

