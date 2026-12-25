import type { ActorPose } from '../input/actor.ts';
import { poseHand } from '../input/syntheticHand.ts';

const CHAINS = [[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]];
const SKIN = '#ffc79c', LINE = '#4a2333';

/**
 * A flat cartoon hand on a small canvas: the example to copy. Seen as in a mirror, like the game hand.
 * Opening the fingers is drawn larger than it needs to be, otherwise it is hard to notice.
 */
export function drawDemoHand(canvas: HTMLCanvasElement, pose: ActorPose, left: boolean) {
  const S = 360;
  if (canvas.width !== S) canvas.width = canvas.height = S;
  const g = canvas.getContext('2d')!, k = pose.size * S * 1.35;
  const c = Math.cos(pose.roll), s = Math.sin(pose.roll);
  const pts = poseHand({ fist: pose.fist, pinch: Math.max(0, 1 - (1 - pose.pinch) * 1.7), spread: 0.6 }).map((p) => {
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
