import type { HandState } from '../input/gestures.ts';
import type { FakeCamera } from './fakeCamera.ts';

/** Moves the drawn hand in front of the fake webcam and closes its fingers. */
export class FakePlayer {
  private cam: FakeCamera;
  private read: () => HandState;
  constructor(cam: FakeCamera, read: () => HandState) { this.cam = cam; this.read = read; }

  wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

  async fingers(to: { fist?: number; pinch?: number }, ms = 120) {
    const p = this.cam.pose, from = { fist: p.fist, pinch: p.pinch }, n = Math.max(1, Math.round(ms / 16));
    for (let i = 1; i <= n; i++) {
      p.fist = from.fist + ((to.fist ?? 0) - from.fist) * (i / n);
      p.pinch = from.pinch + ((to.pinch ?? 0) - from.pinch) * (i / n);
      await this.wait(16);
    }
  }

  /** Steers by looking at the game cursor, like a person does. The target may move. */
  async goTo(target: () => { x: number; y: number }, ms = 1500, close = 0.02) {
    const p = this.cam.pose, end = performance.now() + ms;
    while (performance.now() < end) {
      const s = this.read(), t = target(), dx = t.x - s.x, dy = t.y - s.y;
      if (Math.hypot(dx, dy) < close) return true;
      // The front camera picture is mirrored.
      p.x = Math.min(0.95, Math.max(0.05, p.x - dx * 0.09));
      p.y = Math.min(0.95, Math.max(0.05, p.y + dy * 0.09));
      await this.wait(33);
    }
    return false;
  }

  /** Swings the hand in picture units and opens the fingers near the end of the swing. */
  async fling(dx: number, dy: number, ms = 200) {
    const p = this.cam.pose, x = p.x, y = p.y, n = Math.round(ms / 16);
    let opened: Promise<void> | null = null;
    for (let i = 1; i <= n; i++) {
      p.x = x + dx * (i / n); p.y = y + dy * (i / n);
      if (i / n > 0.65) opened ??= this.fingers({}, 60);
      await this.wait(16);
    }
    await opened;
  }
}
