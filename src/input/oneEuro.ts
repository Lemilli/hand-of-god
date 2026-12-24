/**
 * One Euro filter: strong smoothing when the hand is still, almost none when it is fast.
 * Casiez, Roussel, Vogel, CHI 2012.
 */
export class OneEuro {
  private x: number | null = null;
  private dx = 0;
  private t = 0;
  private minCutoff: number;
  private beta: number;
  private dCutoff: number;

  constructor(minCutoff = 1.6, beta = 9, dCutoff = 3) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
  }

  reset() { this.x = null; this.dx = 0; }

  /** @param t time in ms */
  next(value: number, t: number): number {
    if (this.x === null) { this.x = value; this.t = t; return value; }
    const dt = Math.max(0.001, (t - this.t) / 1000);
    this.t = t;
    this.dx += alpha(this.dCutoff, dt) * ((value - this.x) / dt - this.dx);
    this.x += alpha(this.minCutoff + this.beta * Math.abs(this.dx), dt) * (value - this.x);
    return this.x;
  }
}

function alpha(cutoff: number, dt: number) {
  return 1 / (1 + 1 / (2 * Math.PI * cutoff * dt));
}
