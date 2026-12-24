import { clamp, lerp } from './landmarks.ts';

export type LightLevel = 'good' | 'dim' | 'dark' | 'backlit';

export interface LumaStats { mean: number; hand: number | null }

/** Mean brightness 0..1 of a small RGBA image, and of the hand box when it is known (0..1 units). */
export function lumaStats(
  data: Uint8ClampedArray, w: number, h: number,
  box?: { x0: number; y0: number; x1: number; y1: number } | null,
): LumaStats {
  let sum = 0, handSum = 0, handN = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const l = (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255;
      sum += l;
      if (box && (x + 0.5) / w >= box.x0 && (x + 0.5) / w <= box.x1 && (y + 0.5) / h >= box.y0 && (y + 0.5) / h <= box.y1) {
        handSum += l; handN++;
      }
    }
  }
  return { mean: sum / Math.max(1, w * h), hand: handN >= 4 ? handSum / handN : null };
}

/** How much to brighten before recognition: 0 is untouched, 1 is one full "screen" pass, up to 3. */
export function liftFor(luma: number): number {
  return luma >= 0.34 ? 0 : clamp((0.34 - luma) / 0.09, 0, 3);
}

/** What one lift amount does to a brightness value: repeated "screen" blending with itself. */
export function applyLift(l: number, lift: number): number {
  let v = l;
  for (let left = lift; left > 0; left -= 1) v = 1 - (1 - v) * (1 - v * Math.min(1, left));
  return v;
}

/** Smooths brightness and names it, with a gap between levels so the hint does not blink. */
export class LightMeter {
  luma = 0.5;
  level: LightLevel = 'good';
  private started = false;

  update(s: LumaStats): LightLevel {
    // The hand is what matters. A bright window behind it must not hide that it is dark.
    const now = s.hand === null ? s.mean : lerp(s.mean, s.hand, 0.75);
    this.luma = this.started ? lerp(this.luma, now, 0.12) : now;
    this.started = true;
    const up = this.level === 'good' ? 0 : 0.03;
    if (s.hand !== null && s.hand < 0.2 + up && s.mean > 0.42) this.level = 'backlit';
    else if (this.luma < 0.09 + (this.level === 'dark' ? 0.03 : 0)) this.level = 'dark';
    else if (this.luma < 0.2 + up) this.level = 'dim';
    else this.level = 'good';
    return this.level;
  }

  get lift() { return liftFor(this.luma); }
}
