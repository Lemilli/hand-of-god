/** Shared hand types. Landmark order is the MediaPipe one: 21 points, wrist first. */
export interface Pt { x: number; y: number; z: number }

export interface HandFrame {
  /** Capture time of the video frame, ms. */
  t: number;
  /** 21 points, 0..1 of the image, not mirrored, y down, smaller z is closer to the camera. */
  lm: Pt[];
  /** 21 points in metres. */
  world: Pt[];
  /** Image width / height. */
  aspect: number;
  /** Handedness score, the only confidence number the web API returns. */
  score: number;
  handed: 'Left' | 'Right';
}

export const WRIST = 0;
export const THUMB_TIP = 4;
export const INDEX_TIP = 8;
export const MIDDLE_TIP = 12;
export const PALM = [0, 5, 9, 13, 17] as const;

/** Joint chains used for drawing and for the hand cut-out mask. */
export const BONES: ReadonlyArray<readonly [number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [0, 17], [17, 18], [18, 19], [19, 20],
];

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const clamp01 = (v: number) => clamp(v, 0, 1);
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
export const dist3 = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
