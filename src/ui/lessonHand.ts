import type { ActorPose } from '../input/actor.ts';
import { drawDemoHand } from './demoHand.ts';
import type { STEPS } from './tutorial.ts';

const ease = (t: number, from: number, long: number) => { const k = Math.min(1, Math.max(0, (t - from) / long)); return k * k * (3 - 2 * k); };

/** The example hand of a lesson does the whole gesture again and again, so it can be copied without reading. */
export function drawLessonHand(canvas: HTMLCanvasElement, id: (typeof STEPS)[number]['id'], now: number) {
  const t = (now / 1000) % 2.4, p: ActorPose = { fist: 0, pinch: 0, x: 0.5, y: 0.5, size: 0.19, roll: 0, tilt: 0 };
  const closed = ease(t, 0.35, 0.2) * (1 - ease(t, 1.62, 0.1));
  // Swing to the side and open on the way.
  const swing = ease(t, 1.35, 0.35) * (1 - ease(t, 2.05, 0.3));
  if (id === 'palm') p.size = 0.21 + Math.sin(now / 500) * 0.004;
  if (id === 'job') { p.pinch = ease(t, 0.35, 0.2) * (1 - ease(t, 1.7, 0.15)); p.x = 0.6 - ease(t, 0.7, 0.8) * 0.2 + ease(t, 2.05, 0.3) * 0.2; }
  if (id === 'throw') { p.pinch = closed; p.x = 0.62 - swing * 0.28; }
  if (id === 'bunch') { p.fist = closed; p.x = 0.62 - swing * 0.28; }
  if (id === 'smash') p.size = 0.16 + (ease(t, 0.8, 0.14) - ease(t, 1.3, 0.5)) * 0.13;
  if (id === 'shield') { p.size = 0.19; p.y = 0.5 + Math.sin(now / 300) * 0.012; }
  drawDemoHand(canvas, p, false);
  const g = canvas.getContext('2d')!, S = canvas.width;
  if (id === 'smash') {
    // Rings run out of the palm when it hits.
    const k = Math.min(1, Math.max(0, (t - 0.9) / 0.5));
    if (k > 0 && k < 1) { g.globalCompositeOperation = 'destination-over'; g.strokeStyle = `rgba(29, 35, 64, ${0.5 * (1 - k)})`; g.lineWidth = 12; g.beginPath(); g.arc(S / 2, S / 2, S * (0.28 + k * 0.22), 0, 7); g.stroke(); g.globalCompositeOperation = 'source-over'; }
  }
  if (id === 'shield') { g.strokeStyle = 'rgba(255, 255, 255, .9)'; g.lineWidth = 9; g.beginPath(); g.arc(S / 2, S * 0.6, S * (0.44 + Math.sin(now / 160) * 0.012), Math.PI * 1.08, Math.PI * 1.92); g.stroke(); }
}
