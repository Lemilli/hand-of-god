import type { ActorPose } from '../input/actor.ts';
import { poseHand } from '../input/syntheticHand.ts';

const CHAINS = [[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]];
const SKIN = '#ffc79c', LINE = '#4a2333';

/**
 * A flat cartoon hand on a small canvas: the example to copy. Seen as in a mirror, like the game hand.
 */
export function drawDemoHand(canvas: HTMLCanvasElement, pose: ActorPose, left: boolean) {
  const S = 360;
  if (canvas.width !== S) canvas.width = canvas.height = S;
  const g = canvas.getContext('2d')!, k = pose.size * S * 1.35;
  const c = Math.cos(pose.roll), s = Math.sin(pose.roll);
  const pts = poseHand({ fist: pose.fist, pinch: pose.pinch, spread: 0.6 }).map((p) => {
    const x = left ? p.x : -p.x, y = p.y + 0.8;
    return { x: S / 2 + (x * c - y * s) * k - (pose.x - 0.5) * S * 0.95, y: S * 0.52 + (x * s + y * c) * k + (pose.y - 0.5) * S * 0.9, z: p.z };
  });
  g.clearRect(0, 0, S, S);
  g.lineCap = g.lineJoin = 'round';
  const path = (ids: number[]) => { g.beginPath(); ids.forEach((i, n) => (n ? g.lineTo(pts[i].x, pts[i].y) : g.moveTo(pts[i].x, pts[i].y))); };
  const limb = (ids: number[], width: number, close = false) => {
    for (const [color, extra] of [[LINE, 9], [SKIN, 0]] as const) {
      path(ids);
      if (close) g.closePath();
      g.strokeStyle = g.fillStyle = color;
      g.lineWidth = width * k + extra;
      if (close) g.fill();
      g.stroke();
    }
  };
  limb([0, 1, 5, 9, 13, 17], 0.3, true);
  // Fingers that point to the viewer are drawn last.
  const depth = (ids: number[]) => ids.reduce((a, i) => a + pts[i].z, 0);
  [...CHAINS].sort((a, b) => depth(b) - depth(a)).forEach((ids) => limb(ids, ids[0] === 1 ? 0.25 : 0.22));
}

/**
 * Close-up of thumb and index finger from the side. From the front a small gap cannot be seen, and
 * people copy the picture exactly, so this task needs its own.
 * @param open 0 touching, 1 parted by about 1.5 cm
 */
export function drawFingertips(canvas: HTMLCanvasElement, open: number, left: boolean) {
  const S = 360;
  if (canvas.width !== S) canvas.width = canvas.height = S;
  const g = canvas.getContext('2d')!, half = 28 * open, mid = 186;
  g.clearRect(0, 0, S, S);
  g.save();
  if (left) { g.translate(S, 0); g.scale(-1, 1); }
  g.lineCap = g.lineJoin = 'round';
  // Palm, thumb, index: outline first, then skin, so the parts melt together at the palm.
  const shapes: [number, () => void][] = [
    [120, () => { g.moveTo(330, 170); g.lineTo(350, 230); }],
    [58, () => { g.moveTo(320, 250); g.quadraticCurveTo(200, 318, 118, mid + 32 + half); }],
    [58, () => { g.moveTo(320, 140); g.bezierCurveTo(230, 30, 130, 40, 112, mid - 32 - half); }],
  ];
  for (const [color, extra] of [[LINE, 10], [SKIN, 0]] as const) {
    for (const [width, path] of shapes) { g.beginPath(); path(); g.strokeStyle = color; g.lineWidth = width + extra; g.stroke(); }
  }
  g.restore();
  if (open < 0.5) return;
  g.fillStyle = LINE;
  g.font = '800 30px ui-rounded, system-ui, sans-serif';
  g.textAlign = 'center';
  g.fillText('1–2 cm', left ? S - 70 : 70, 348);
}
