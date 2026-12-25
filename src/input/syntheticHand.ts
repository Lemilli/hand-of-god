import { lerp, type HandFrame, type Pt } from './landmarks.ts';

export interface HandPose {
  /** 0 open, 1 fingers curled into the palm. */
  fist: number;
  /** 0 open, 1 thumb and index touching. */
  pinch: number;
  /** Small finger spread, 0..1. */
  spread?: number;
  /** Extra curl of middle, ring and pinky: many people fold them while pinching. */
  others?: number;
}

const MCP: Pt[] = [
  { x: 0.33, y: -0.97, z: 0 }, { x: 0.1, y: -1, z: 0 }, { x: -0.12, y: -0.95, z: 0 }, { x: -0.32, y: -0.83, z: 0 },
];
const LENGTHS = [[0.48, 0.28, 0.22], [0.53, 0.33, 0.23], [0.49, 0.3, 0.22], [0.38, 0.22, 0.2]];
const SPLAY = [0.16, 0.02, -0.12, -0.3];
const THUMB_OPEN: Pt[] = [{ x: 0.25, y: -0.18, z: -0.06 }, { x: 0.58, y: -0.46, z: -0.1 }, { x: 0.8, y: -0.72, z: -0.12 }, { x: 0.95, y: -0.95, z: -0.12 }];
const THUMB_FIST: Pt[] = [{ x: 0.24, y: -0.2, z: -0.1 }, { x: 0.5, y: -0.5, z: -0.24 }, { x: 0.38, y: -0.74, z: -0.46 }, { x: 0.1, y: -0.76, z: -0.5 }];

const mix = (a: Pt, b: Pt, k: number): Pt => ({ x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k), z: lerp(a.z, b.z, k) });

/**
 * 21 landmarks of a right hand with the palm to the camera, as an unmirrored camera sees it.
 * Units are palm lengths, wrist at the origin, y down. Used by the mouse hand and by the tests.
 */
export function poseHand({ fist, pinch, spread = 0.5, others = 0 }: HandPose): Pt[] {
  const out: Pt[] = [{ x: 0, y: 0, z: 0 }];
  const fingers = MCP.map((mcp, i) => {
    const curl = Math.max(fist, i === 0 ? pinch * 0.5 : pinch * (0.22 + i * 0.05), i === 0 ? 0 : others, 0.06);
    const splay = SPLAY[i] * (0.5 + spread) * (1 - fist * 0.8);
    const dx = Math.sin(splay), dy = -Math.cos(splay);
    const bends = [80, 100, 65].map((a) => (a * Math.PI) / 180 * curl);
    let angle = 0, p = mcp;
    const pts = [mcp];
    LENGTHS[i].forEach((len, k) => {
      angle += bends[k];
      p = { x: p.x + dx * len * Math.cos(angle), y: p.y + dy * len * Math.cos(angle), z: p.z - len * Math.sin(angle) };
      pts.push(p);
    });
    return pts;
  });
  const tip = fingers[0][3];
  const thumbPinch: Pt[] = [
    { x: 0.26, y: -0.2, z: -0.14 }, { x: 0.52, y: -0.58, z: -0.38 },
    { x: tip.x + 0.14, y: tip.y + 0.26, z: tip.z + 0.1 }, { x: tip.x + 0.02, y: tip.y + 0.09, z: tip.z - 0.03 },
  ];
  for (let k = 0; k < 4; k++) out.push(mix(mix(THUMB_OPEN[k], thumbPinch[k], pinch), THUMB_FIST[k], fist));
  for (const f of fingers) out.push(...f);
  return out;
}

export interface FrameOptions extends HandPose {
  t: number;
  /** Palm centre in the image, 0..1. */
  x?: number; y?: number;
  /** Palm length in image heights. */
  size?: number;
  aspect?: number;
  /** Rotation in the image plane, radians. */
  roll?: number;
  left?: boolean;
  /** Turned around the forearm, radians: 1.5 shows the edge of the hand. */
  turn?: number;
  /** Random jitter of every landmark, in palm lengths. */
  noise?: number;
  random?: () => number;
}

/** A complete camera result built from a pose: for tests and for the fake camera. */
export function syntheticFrame(o: FrameOptions): HandFrame {
  const { x = 0.5, y = 0.5, size = 0.2, aspect = 4 / 3, roll = 0, left = false, turn = 0, noise = 0, random = Math.random } = o;
  const c = Math.cos(roll), s = Math.sin(roll);
  const jitter = () => (random() - 0.5) * 2 * noise;
  const ct = Math.cos(turn), st = Math.sin(turn);
  const pts = poseHand(o).map((q) => {
    const p = { x: q.x * ct + q.z * st, y: q.y, z: q.z * ct - q.x * st };
    const px = (left ? -p.x : p.x) + jitter(), py = p.y + 0.75 + jitter();
    return { x: px * c - py * s, y: px * s + py * c, z: p.z + jitter() };
  });
  return {
    t: o.t, aspect, score: 0.95, handed: left ? 'Left' : 'Right',
    lm: pts.map((p) => ({ x: x + (p.x * size) / aspect, y: y + p.y * size, z: (p.z * size) / aspect })),
    world: pts.map((p) => ({ x: p.x * 0.09, y: p.y * 0.09, z: p.z * 0.09 })),
  };
}
