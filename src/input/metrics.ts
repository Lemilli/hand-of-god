import { clamp01, dist3, type HandFrame, INDEX_TIP, lerp, MIDDLE_TIP, PALM, type Pt, THUMB_TIP, WRIST } from './landmarks.ts';

export interface HandMetrics {
  /** Palm length in image heights: how big (close) the hand is. */
  size: number;
  /** Size averaged with the spread of all palm points: steadier, for watching how fast the hand grows. */
  spread: number;
  /** Palm width by palm length: about 0.7 from the front, below 0.36 when the hand shows its edge. */
  width: number;
  /** Thumb-to-finger gap in palm lengths. About 0.2 touching, above 0.9 open. */
  pinchGap: number;
  /** The same gap for index and middle finger, seen in the picture (flat) and in 3D (deep). */
  gaps: { flat: number; deep: number }[];
  /**
   * 0 straight fingers, 1 the whole hand is closed. The index finger decides: in a pinch it stays
   * half straight (curl below 0.6) even when the other three fingers are folded.
   */
  fist: number;
  /** How far the fingertips are drawn in, all four together. Not limited, so it shows the first small bend. */
  bend: number;
  /** Curl of index, middle, ring, pinky, 0..1. */
  curls: number[];
  /** Palm centre in image coordinates, 0..1, not mirrored. */
  palm: { x: number; y: number };
  /** Point between thumb and index tips, same units. */
  pinchPoint: { x: number; y: number };
}

const FINGERS = [[5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]] as const;

/**
 * One number for the gap between two fingertips. On real hands the picture is right and the 3D depth
 * wanders, so depth only helps a little. It has one job left: tips that merely overlap on screen are
 * far apart in depth, and that is not a pinch.
 */
export const gapOf = (g: { flat: number; deep: number }) =>
  Math.max(0.85 * g.flat + 0.15 * g.deep, g.deep > 0.8 ? 0.7 * g.deep : 0);

export function measureHand(f: HandFrame): HandMetrics {
  const { lm, world, aspect } = f;
  const d2 = (a: Pt, b: Pt) => Math.hypot((a.x - b.x) * aspect, a.y - b.y);
  // Palm length shrinks when the hand tilts, palm width does not, so take the larger estimate.
  const size = Math.max(d2(lm[0], lm[9]), d2(lm[5], lm[17]) * 1.4, 1e-4);
  const worldPalm = Math.max(dist3(world[0], world[9]), dist3(world[5], world[17]) * 1.2, 1e-4);

  const gaps = [INDEX_TIP, MIDDLE_TIP].map((tip) => ({
    flat: d2(lm[THUMB_TIP], lm[tip]) / size, deep: dist3(world[THUMB_TIP], world[tip]) / worldPalm,
  }));
  const mixed = gaps.map(gapOf);
  const pinchGap = Math.min(mixed[0], mixed[1] * 1.08);

  let bend = 0;
  const curls = FINGERS.map(([mcp, pip, dip, tip]) => {
    const reach = dist3(world[tip], world[WRIST]) / Math.max(1e-4, dist3(world[mcp], world[WRIST]));
    bend += (1.9 - reach) / 4;
    const bones = dist3(world[mcp], world[pip]) + dist3(world[pip], world[dip]) + dist3(world[dip], world[tip]);
    const straight = dist3(world[mcp], world[tip]) / Math.max(1e-4, bones);
    return 0.5 * clamp01((1.7 - reach) / 0.7) + 0.5 * clamp01((0.9 - straight) / 0.45);
  });
  const fist = Math.min((curls[0] - 0.4) / 0.5, (curls[1] + curls[2] + curls[3]) / 3);

  let px = 0, py = 0;
  for (const i of PALM) { px += lm[i].x; py += lm[i].y; }
  const cx = px / PALM.length, cy = py / PALM.length;
  const spread = Math.sqrt(PALM.reduce((a: number, i) => a + ((lm[i].x - cx) * aspect) ** 2 + (lm[i].y - cy) ** 2, 0) / PALM.length);
  return {
    size, width: d2(lm[5], lm[17]) / Math.max(1e-4, d2(lm[0], lm[9])), spread: Math.sqrt(size * spread * 1.9), pinchGap, gaps, fist: clamp01(fist), curls, bend,
    palm: { x: px / PALM.length, y: py / PALM.length },
    pinchPoint: {
      x: lerp(lm[THUMB_TIP].x, lm[INDEX_TIP].x, 0.5),
      y: lerp(lm[THUMB_TIP].y, lm[INDEX_TIP].y, 0.5),
    },
  };
}

/** The palm is leaving the picture: what the model reports there is mostly a guess. */
export const atEdge = (palm: { x: number; y: number }) => palm.x < 0.04 || palm.x > 0.96 || palm.y < 0.04 || palm.y > 0.9;
