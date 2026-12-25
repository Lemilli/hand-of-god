import type { Delegate, HandProcessor, ProcessResult, Sources } from './processor.ts';
import type { FromWorker, ToWorker } from './tracker.worker.ts';

export interface TrackerStats {
  running: string;
  cameraFps: number;
  resultFps: number;
  inferMs: number;
  totalMs: number;
  /** From the camera frame reaching the page to the result reaching the game. */
  latencyMs: number;
  frames: number;
  framesWithHand: number;
  skipped: number;
  lastError: string;
  /** The recogniser for two hands is ready. */
  twoHands: boolean;
}

const smooth = (old: number, now: number) => (old ? old + (now - old) * 0.1 : now);

/** A hung GPU start must not block the game, it falls through to the next option. */
const START_TIMEOUT = 20000;

/**
 * Sends camera frames to recognition, never more than one at a time: old frames are dropped,
 * so the delay cannot build up. Tries worker+GPU, worker+CPU, then the page itself.
 */
export class Tracker {
  onResult: ((r: ProcessResult, t: number) => void) | null = null;
  wantCrop = true;
  /** Look for a second hand. Costs about twice the time, so only while it is needed. */
  two = false;
  brighten = true;
  stats: TrackerStats = {
    running: 'not started', cameraFps: 0, resultFps: 0, inferMs: 0, totalMs: 0, latencyMs: 0,
    frames: 0, framesWithHand: 0, skipped: 0, lastError: '', twoHands: false,
  };
  private worker: Worker | null = null;
  private local: HandProcessor | null = null;
  private busy = false;
  private video: HTMLVideoElement | null = null;
  private generation = 0;
  private lastFrameAt = 0;
  private lastResultAt = 0;
  private starting: Promise<void> | null = null;
  private errors = 0;
  private sentAt = 0;

  /** Loads the model. Safe to call many times. */
  init(only?: { thread: 'worker' | 'page'; delegate: Delegate }): Promise<void> {
    return this.starting ??= this.start(only).catch((e) => { this.starting = null; throw e; });
  }

  private async start(only?: { thread: 'worker' | 'page'; delegate: Delegate }) {
    const base = new URL(import.meta.env.BASE_URL, location.href).href;
    const own: Sources = { wasm: `${base}mediapipe`, model: `${base}models/hand_landmarker.task` };
    // The published page names a faster place for the same files, see fastParts in vite.config.ts.
    const fast = (window as { fastRecognition?: Sources }).fastRecognition;
    const ways = only ? [only] : [
      { thread: 'worker', delegate: 'GPU' }, { thread: 'worker', delegate: 'CPU' },
      { thread: 'page', delegate: 'GPU' }, { thread: 'page', delegate: 'CPU' },
    ] as const;
    const plan = [...(fast ? ways.map((w) => ({ ...w, from: fast })) : []), ...ways.map((w) => ({ ...w, from: own }))];
    for (const { thread, delegate, from } of plan) {
      try {
        if (thread === 'worker') {
          const { worker, twoHands, note } = await startWorker(from, delegate);
          this.worker = worker;
          this.stats.twoHands = twoHands;
          if (note) this.stats.lastError = `two hands: ${note}`;
        }
        else {
          const { HandProcessor } = await import('./processor.ts');
          this.local = await HandProcessor.create(from, delegate, 1, true);
          this.stats.twoHands = this.local.twoHands;
        }
        this.stats.running = `${thread}, ${delegate}`;
        if (this.worker) this.worker.onmessage = (e: MessageEvent<FromWorker>) => this.receive(e.data);
        return;
      } catch (e) {
        this.stats.lastError = `${thread} ${delegate}: ${e instanceof Error ? e.message : e}`;
        console.warn('Hand recognition did not start on', thread, delegate, e);
      }
    }
    throw new Error(this.stats.lastError || 'Hand recognition did not start');
  }

  private receive(m: FromWorker) {
    if (m.type === 'result') this.deliver(m.result, m.t);
    else if (m.type === 'error') { this.stats.lastError = m.message; this.busy = false; void this.failed(); }
  }

  /** Phones can take the GPU away in the middle of a game. After several errors restart on the CPU. */
  private async failed() {
    if (++this.errors !== 5 || !this.worker) return;
    this.worker.terminate();
    this.worker = null;
    this.stats.running = 'restarting';
    try {
      await this.start({ thread: 'worker', delegate: 'CPU' });
      this.busy = false;
    } catch { this.stats.running = 'stopped'; }
  }

  private deliver(result: ProcessResult, t: number) {
    this.busy = false;
    this.errors = 0;
    if (!this.video) { result.crop?.close(); result.second?.crop?.close(); return; }
    const now = performance.now(), s = this.stats;
    s.inferMs = smooth(s.inferMs, result.inferMs);
    s.totalMs = smooth(s.totalMs, result.totalMs);
    s.latencyMs = smooth(s.latencyMs, now - t);
    if (this.lastResultAt) s.resultFps = smooth(s.resultFps, 1000 / Math.max(1, now - this.lastResultAt));
    this.lastResultAt = now;
    s.frames++;
    if (result.frame) s.framesWithHand++;
    this.onResult?.(result, t);
  }

  resetStats() { Object.assign(this.stats, { frames: 0, framesWithHand: 0, skipped: 0 }); }

  attach(video: HTMLVideoElement) {
    this.video = video;
    this.busy = false;
    this.lastFrameAt = this.lastResultAt = 0;
    const mine = ++this.generation;
    let lastTime = -1;
    const byFrame = Boolean((video as Partial<HTMLVideoElement>).requestVideoFrameCallback);
    const loop = () => {
      if (mine !== this.generation) return;
      if (byFrame) video.requestVideoFrameCallback(loop); else requestAnimationFrame(loop);
      if (!byFrame && video.currentTime === lastTime) return;
      lastTime = video.currentTime;
      void this.onVideoFrame(video);
    };
    loop();
  }

  detach() { this.generation++; this.video = null; }

  private async onVideoFrame(video: HTMLVideoElement) {
    const t = performance.now(), s = this.stats;
    if (video.readyState < 2 || !video.videoWidth) return;
    if (this.lastFrameAt) s.cameraFps = smooth(s.cameraFps, 1000 / Math.max(1, t - this.lastFrameAt));
    this.lastFrameAt = t;
    // A worker that stays silent for 4 seconds counts as an error too.
    if (this.busy && t - this.sentAt > 4000) { this.busy = false; this.errors = Math.max(this.errors, 4); void this.failed(); return; }
    if (this.busy) { s.skipped++; return; }
    this.busy = true;
    this.sentAt = t;
    try {
      if (this.worker) {
        const image = await createImageBitmap(video);
        const msg: ToWorker = { type: 'frame', image, t, wantCrop: this.wantCrop, brighten: this.brighten, two: this.two };
        this.worker.postMessage(msg, [image]);
      } else if (this.local) {
        this.local.brighten = this.brighten;
        this.deliver(this.local.process(video, video.videoWidth, video.videoHeight, t, this.wantCrop, this.two), t);
      } else this.busy = false;
    } catch (e) {
      this.busy = false;
      s.lastError = e instanceof Error ? e.message : String(e);
    }
  }
}

function startWorker(base: Sources, delegate: Delegate): Promise<{ worker: Worker; twoHands: boolean; note: string }> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./tracker.worker.ts', import.meta.url), { type: 'module' });
    const fail = (why: string) => { clearTimeout(timer); worker.terminate(); reject(new Error(why)); };
    const timer = setTimeout(() => fail('timed out'), START_TIMEOUT);
    worker.onerror = (e) => fail(e.message || 'worker failed to load');
    worker.onmessage = (e: MessageEvent<FromWorker>) => {
      if (e.data.type === 'ready') { clearTimeout(timer); worker.onerror = null; resolve({ worker, twoHands: e.data.twoHands, note: e.data.note }); }
      else if (e.data.type === 'error') fail(e.data.message);
    };
    const init: ToWorker = { type: 'init', base, delegate, pair: true };
    worker.postMessage(init);
  });
}
