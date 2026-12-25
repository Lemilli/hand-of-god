import { HandProcessor, type ProcessResult } from '../input/processor.ts';
import type { Tracker } from '../input/tracker.ts';
import type { FakeCamera, FakePose } from './fakeCamera.ts';

/**
 * Plays the drawn hand through the real recognition and the real game loop on its own clock:
 * exactly 30 camera frames and 60 game frames a second, however slow or hidden the page is.
 */
export class VirtualCamera {
  now = performance.now() + 1000;
  private fake: FakeCamera;
  private tracker: Tracker;
  private step: (dt: number, now: number) => void;
  private processor: HandProcessor | null = null;

  constructor(fake: FakeCamera, tracker: Tracker, step: (dt: number, now: number) => void) { this.fake = fake; this.tracker = tracker; this.step = step; }

  /** Takes over from the browser. Call it when the camera mode is already on. */
  async start() {
    window.requestAnimationFrame = () => 0;
    this.tracker.detach();
    this.processor = await HandProcessor.create('/', 'GPU', 1, true);
    // Never earlier than the last real frame: time that runs backwards throws the hand off the screen.
    this.now = performance.now() + 100;
  }

  /** @param to pose values to reach at the end, evenly */
  async play(ms: number, to: Partial<Record<keyof FakePose, number>> = {}, each?: () => void | Promise<void>) {
    const pose = this.fake.pose as unknown as Record<string, number>, from = { ...pose }, n = Math.max(1, Math.round(ms / 33.33));
    for (let i = 1; i <= n; i++) {
      for (const [k, v] of Object.entries(to)) pose[k] = (from[k] ?? 0) + (v - (from[k] ?? 0)) * (i / n);
      this.fake.draw();
      const image = await createImageBitmap(this.fake.canvas);
      this.now += 33.33;
      const r: ProcessResult = this.processor!.process(image, 640, 480, this.now, true, this.tracker.two);
      image.close();
      this.tracker.onResult?.(r, this.now);
      for (const half of [16.67, 33.33]) this.step(1 / 60, this.now + half - 16.67);
      await each?.();
    }
  }
}
