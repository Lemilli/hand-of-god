import { poseHand } from '../input/syntheticHand.ts';

const S = 256;

/**
 * An open palm as a flat sign, thumb inwards, as the player sees it in the mirror.
 * @param left the hand that belongs on the left side of the screen
 */
export function paintHand(canvas: HTMLCanvasElement, left: boolean, fill: string, line: string, border = 16) {
  canvas.width = canvas.height = S;
  const g = canvas.getContext('2d')!, k = S * 0.36;
  const p = poseHand({ fist: 0, pinch: 0, spread: 0.75 }).map((q) => ({ x: S / 2 + (left ? q.x : -q.x) * k * 0.98 - (left ? 1 : -1) * S * 0.07, y: S * 0.9 + q.y * k }));
  g.lineCap = g.lineJoin = 'round';
  const limb = (ids: number[], width: number, close = false) => {
    g.beginPath();
    ids.forEach((i, n) => (n ? g.lineTo(p[i].x, p[i].y) : g.moveTo(p[i].x, p[i].y)));
    if (close) { g.closePath(); g.fill(); }
    g.lineWidth = width;
    g.stroke();
  };
  for (const [color, extra] of [[line, border], [fill, 0]] as const) {
    g.strokeStyle = g.fillStyle = color;
    limb([0, 1, 5, 9, 13, 17], k * 0.26 + extra, true);
    limb([1, 2, 3, 4], k * 0.25 + extra);
    for (const f of [5, 9, 13, 17]) limb([f, f + 1, f + 2, f + 3], k * 0.23 + extra);
  }
}
