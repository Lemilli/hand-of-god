import { POSE } from '../game/specialArt.ts';
import type { SpecialKind } from '../game/waves.ts';
import { drawDemoHand } from './demoHand.ts';
import { $ } from './dom.ts';
import type { InputMode } from './tutorial.ts';

/** One name, one order, one reason. */
const TEXT: Record<SpecialKind, { name: string; how: Record<InputMode, string>; why: string }> = {
  bomb: { name: 'Bomb imp', how: { camera: 'Pinch it, throw it at the others', mouse: 'Drag it, throw it at the others', touch: 'Drag it, throw it at the others' }, why: 'A fist or a slap sets it off in your hand' },
  crystal: { name: 'Crystal imp', how: { camera: 'Slap it to break the shell', mouse: 'Quick right click: slap the shell', touch: 'Tap it to slap the shell' }, why: 'Your fingers slip off, only a slap works' },
  jelly: { name: 'Jelly', how: { camera: 'Close your whole hand, throw it into the sea', mouse: 'Hold the right button, throw it into the sea', touch: 'Drag with two fingers, throw it into the sea' }, why: 'A slap only makes more of them' },
};

let kind: SpecialKind | null = null, since = 0, timer = 0;

export function showMeet(k: SpecialKind, mode: InputMode) {
  clearTimeout(timer);
  kind = k; since = performance.now();
  const box = $('meet'), t = TEXT[k];
  $('meetName').textContent = t.name;
  $('meetHow').textContent = t.how[mode];
  $('meetWhy').textContent = t.why;
  box.className = k;
  box.hidden = false;
  drawMeet(since);
}

/** @param done the player has just done it right */
export function endMeet(done: boolean) {
  if (!kind) return;
  kind = null;
  if (done) { $('meet').classList.add('done'); $('meetHow').textContent = 'Yes! That is how.'; $('meetWhy').textContent = ''; }
  timer = window.setTimeout(() => { $('meet').hidden = true; }, done ? 900 : 200);
}

/** The example hand does the gesture again and again. */
export function drawMeet(now: number) {
  if (!kind) return;
  const t = ((now - since) / 1000) % 1.5, up = Math.min(1, Math.max(0, (t - 0.35) / 0.18)) * (1 - Math.min(1, Math.max(0, (t - 1.15) / 0.2)));
  const p = POSE[kind], slap = kind === 'crystal' ? up : 0;
  drawDemoHand($<HTMLCanvasElement>('meetHand'), { fist: p.fist * up, pinch: p.pinch * up, x: 0.5, y: 0.5, size: 0.2 + slap * 0.1, roll: 0, tilt: 0 }, false);
}
