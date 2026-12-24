import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import { type HandFrame, clamp } from './landmarks.ts';
import { type LightLevel, LightMeter, lumaStats } from './light.ts';

export type Delegate = 'GPU' | 'CPU';

export interface Crop { x: number; y: number; w: number; h: number }

export interface ProcessResult {
  frame: HandFrame | null;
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

  private constructor(landmarker: HandLandmarker) { this.landmarker = landmarker; }

  static async create(base: string, delegate: Delegate): Promise<HandProcessor> {
    // A module worker needs the module build of the WASM loader, a page needs the classic one.
    const files = await FilesetResolver.forVisionTasks(`${base}mediapipe`, typeof document === 'undefined');
    const landmarker = await HandLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: `${base}models/hand_landmarker.task`, delegate },
      canvas: delegate === 'GPU' ? makeCanvas(1, 1) : undefined,
      runningMode: 'VIDEO',
      numHands: 1,
    });
    const p = new HandProcessor(landmarker);
    // The first run compiles shaders and is slow, so do it before the game starts.
    p.workCtx.fillStyle = '#777';
    p.workCtx.fillRect(0, 0, 640, 480);
    landmarker.detectForVideo(p.work as HTMLCanvasElement, 1);
    p.lastT = 1;
    return p;
  }

  process(image: ImageBitmap | HTMLVideoElement, w: number, h: number, t: number, wantCrop: boolean): ProcessResult {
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
    const r = this.landmarker.detectForVideo(this.work as HTMLCanvasElement, this.lastT);
    const inferMs = performance.now() - before;

    let frame: HandFrame | null = null, crop: ImageBitmap | null = null, cropRect: Crop | null = null;
    this.lastBox = null;
    if (r.landmarks.length) {
      const pick = (p: { x: number; y: number; z: number }) => ({ x: p.x, y: p.y, z: p.z });
      const side = r.handedness[0]?.[0];
      frame = {
        t, aspect: w / h, lm: r.landmarks[0].map(pick), world: r.worldLandmarks[0].map(pick),
        score: side?.score ?? 0, handed: side?.categoryName === 'Left' ? 'Left' : 'Right',
      };
      let x0 = 1, y0 = 1, x1 = 0, y1 = 0;
      for (const p of frame.lm) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
      this.lastBox = { x0: clamp(x0, 0, 1), y0: clamp(y0, 0, 1), x1: clamp(x1, 0, 1), y1: clamp(y1, 0, 1) };
      if (wantCrop && 'transferToImageBitmap' in this.cropCanvas) {
        // A square around the hand, in work pixels.
        const side2 = Math.max((x1 - x0) * cw, (y1 - y0) * ch) * 1.4;
        const sx = ((x0 + x1) / 2) * cw - side2 / 2, sy = ((y0 + y1) / 2) * ch - side2 / 2;
        const cc = this.cropCtx;
        cc.clearRect(0, 0, CROP, CROP);
        cc.drawImage(this.work, -sx * (CROP / side2), -sy * (CROP / side2), cw * (CROP / side2), ch * (CROP / side2));
        crop = this.cropCanvas.transferToImageBitmap();
        cropRect = { x: sx / cw, y: sy / ch, w: side2 / cw, h: side2 / ch };
      }
    }
    return {
      frame, crop, cropRect, luma: this.meter.luma, light: this.meter.level, lift, inferMs,
      totalMs: performance.now() - start,
    };
  }

  close() { this.landmarker.close(); }
}
