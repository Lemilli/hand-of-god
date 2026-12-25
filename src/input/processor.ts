import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import { type HandFrame, clamp } from './landmarks.ts';
import { type LightLevel, LightMeter, lumaStats } from './light.ts';

export type Delegate = 'GPU' | 'CPU';

export interface Crop { x: number; y: number; w: number; h: number }

/** A hand and its picture. */
/** Where the recogniser and its model are loaded from. */
export interface Sources { wasm: string; model: string }
export const sourcesAt = (base: string): Sources => ({ wasm: `${base}mediapipe`, model: `${base}models/hand_landmarker.task` });

export interface HandCut { frame: HandFrame; crop: ImageBitmap | null; cropRect: Crop | null }

export interface ProcessResult {
  frame: HandFrame | null;
  /** The other hand. Only while two hands are asked for: it doubles the work. */
  second: HandCut | null;
  /** The hand cut out of the very frame that was recognised, so picture and points match. */
  crop: ImageBitmap | null;
  cropRect: Crop | null;
  luma: number;
  light: LightLevel;
  lift: number;
  /** Recognition only. */
  inferMs: number;
  /** Everything: scaling, brightening, recognition, cut-out. */
  totalMs: number;
}

type AnyCanvas = OffscreenCanvas | HTMLCanvasElement;
type Ctx = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

const makeCanvas = (w: number, h: number): AnyCanvas => {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
};
const ctx2d = (c: AnyCanvas, readBack = false) =>
  (c as HTMLCanvasElement).getContext('2d', { willReadFrequently: readBack }) as Ctx;

const CROP = 320;
const LUMA_W = 32, LUMA_H = 24;

/** One camera frame in, one hand out. Runs in the worker, or on the page if the worker fails. */
export class HandProcessor {
  /** Can be switched off from the debug panel to compare. */
  brighten = true;
  private work = makeCanvas(640, 480);
  private workCtx = ctx2d(this.work);
  private small = makeCanvas(LUMA_W, LUMA_H);
  private smallCtx = ctx2d(this.small, true);
  private cropCanvas = makeCanvas(CROP, CROP);
  private cropCtx = ctx2d(this.cropCanvas);
  private meter = new LightMeter();
  private count = 0;
  private lastBox: { x0: number; y0: number; x1: number; y1: number } | null = null;
  private lastT = 0;
  private landmarker: HandLandmarker;
  private pair: HandLandmarker | null = null;
  pairError = '';
  get twoHands() { return !!this.pair; }
  /** Where the main hand was, so that a second one does not take its place. */
  private mainAt: { x: number; y: number } | null = null;

  private constructor(landmarker: HandLandmarker) { this.landmarker = landmarker; }

  /** @param pair also prepare a recogniser for two hands, used only when asked for */
  static async create(base: string | Sources, delegate: Delegate, hands = 1, pair = false): Promise<HandProcessor> {
    const from = typeof base === 'string' ? sourcesAt(base) : base;
    // A module worker needs the module build of the WASM loader, a page needs the classic one.
    const files = await FilesetResolver.forVisionTasks(from.wasm, typeof document === 'undefined');
    const landmarker = await HandLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: from.model, delegate },
      canvas: delegate === 'GPU' ? makeCanvas(1, 1) : undefined,
      runningMode: 'VIDEO',
      numHands: hands,
    });
    const p = new HandProcessor(landmarker);
    // The first run compiles shaders and is slow, so do it before the game starts.
    p.workCtx.fillStyle = '#777';
    p.workCtx.fillRect(0, 0, 640, 480);
    landmarker.detectForVideo(p.work as HTMLCanvasElement, 1);
    p.lastT = 1;
    if (pair) {
      try {
        // A module worker runs the same loader file only once, so the second start needs another address.
        p.pair = await HandLandmarker.createFromOptions({ ...files, wasmLoaderPath: `${files.wasmLoaderPath}?pair` }, {
          baseOptions: { modelAssetPath: from.model, delegate },
          canvas: delegate === 'GPU' ? makeCanvas(1, 1) : undefined,
          runningMode: 'VIDEO',
          numHands: 2,
        });
        p.pair.detectForVideo(p.work as HTMLCanvasElement, 1);
      } catch (e) {
        // A weak device plays with one hand, nothing depends on the second.
        p.pair = null;
        p.pairError = e instanceof Error ? e.message : String(e);
      }
    }
    return p;
  }

  process(image: ImageBitmap | HTMLVideoElement, w: number, h: number, t: number, wantCrop: boolean, two = false): ProcessResult {
    const start = performance.now();
    // In the dark a smaller picture averages the sensor noise away.
    const dark = this.meter.level === 'dark' || this.meter.level === 'dim';
    const k = Math.min(1, (dark ? 480 : 640) / Math.max(w, h));
    const cw = Math.round(w * k), ch = Math.round(h * k);
    if (this.work.width !== cw || this.work.height !== ch) { this.work.width = cw; this.work.height = ch; }
    const c = this.workCtx;
    c.globalCompositeOperation = 'copy';
    c.globalAlpha = 1;
    c.drawImage(image, 0, 0, cw, ch);

    if (this.count++ % 3 === 0) {
      this.smallCtx.drawImage(this.work, 0, 0, LUMA_W, LUMA_H);
      this.meter.update(lumaStats(this.smallCtx.getImageData(0, 0, LUMA_W, LUMA_H).data, LUMA_W, LUMA_H, this.lastBox));
    }
    const lift = this.brighten ? this.meter.lift : 0;
    c.globalCompositeOperation = 'screen';
    for (let left = lift; left > 0.02; left -= 1) {
      c.globalAlpha = Math.min(1, left);
      c.drawImage(this.work, 0, 0);
    }

    const before = performance.now();
    this.lastT = Math.max(this.lastT + 1, t);
    const r = (two && this.pair ? this.pair : this.landmarker).detectForVideo(this.work as HTMLCanvasElement, this.lastT);
    const inferMs = performance.now() - before;

    const hands = r.landmarks.map((lm, i): HandFrame => {
      const pick = (p: { x: number; y: number; z: number }) => ({ x: p.x, y: p.y, z: p.z });
      const side = r.handedness[i]?.[0];
      return { t, aspect: w / h, lm: lm.map(pick), world: r.worldLandmarks[i].map(pick), score: side?.score ?? 0, handed: side?.categoryName === 'Left' ? 'Left' : 'Right' };
    });
    // Middle of the palm is enough to tell the hands apart.
    const far = (f: HandFrame) => (this.mainAt ? Math.hypot(f.lm[9].x - this.mainAt.x, f.lm[9].y - this.mainAt.y) : 0);
    hands.sort((a, b) => far(a) - far(b));
    const main = hands[0] ?? null, other = hands[1] ?? null;
    if (main) this.mainAt = { x: main.lm[9].x, y: main.lm[9].y };
    this.lastBox = main && this.box(main);
    const cut = wantCrop && main ? this.cut(main, cw, ch) : null;
    return {
      frame: main, crop: cut?.crop ?? null, cropRect: cut?.cropRect ?? null,
      second: other && { frame: other, ...(wantCrop ? this.cut(other, cw, ch) : { crop: null, cropRect: null }) },
      luma: this.meter.luma, light: this.meter.level, lift, inferMs, totalMs: performance.now() - start,
    };
  }

  private box(f: HandFrame) {
    const x = f.lm.map((p) => p.x), y = f.lm.map((p) => p.y);
    return { x0: clamp(Math.min(...x), 0, 1), y0: clamp(Math.min(...y), 0, 1), x1: clamp(Math.max(...x), 0, 1), y1: clamp(Math.max(...y), 0, 1) };
  }

  /** A square picture around the hand. */
  private cut(f: HandFrame, cw: number, ch: number): { crop: ImageBitmap | null; cropRect: Crop | null } {
    if (!('transferToImageBitmap' in this.cropCanvas)) return { crop: null, cropRect: null };
    const x = f.lm.map((p) => p.x), y = f.lm.map((p) => p.y);
    const x0 = Math.min(...x), x1 = Math.max(...x), y0 = Math.min(...y), y1 = Math.max(...y);
    const side = Math.max((x1 - x0) * cw, (y1 - y0) * ch) * 1.4;
    const sx = ((x0 + x1) / 2) * cw - side / 2, sy = ((y0 + y1) / 2) * ch - side / 2, c = this.cropCtx;
    c.clearRect(0, 0, CROP, CROP);
    c.drawImage(this.work, -sx * (CROP / side), -sy * (CROP / side), cw * (CROP / side), ch * (CROP / side));
    return { crop: this.cropCanvas.transferToImageBitmap(), cropRect: { x: sx / cw, y: sy / ch, w: side / cw, h: side / ch } };
  }

  close() { this.landmarker.close(); this.pair?.close(); }
}
