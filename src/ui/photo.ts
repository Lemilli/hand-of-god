const W = 1080, H = 1350;

/**
 * Takes a picture of the best moment of the night, ready to share: 4:5, with its name on it.
 * It lives only in memory. A file appears only when the player presses Save.
 */
export class Photo {
  best = 0;
  private canvas = document.createElement('canvas');
  private title = '';
  private wait: { t: number; value: number; title: string } | null = null;

  constructor() { this.canvas.width = W; this.canvas.height = H; }

  reset() { this.best = 0; this.wait = null; }

  /** @param value how good the moment is @param delay seconds until it looks best */
  want(value: number, title: string, delay = 0.12) {
    if (value <= this.best || (this.wait && this.wait.value >= value)) return;
    this.wait = { t: delay, value, title };
  }

  /** Call right after drawing: the picture is still in the canvas then. */
  after(dt: number, stage: HTMLCanvasElement) {
    const w = this.wait;
    if (!w || (w.t -= dt) > 0) return;
    this.wait = null;
    this.best = w.value;
    this.title = w.title;
    const g = this.canvas.getContext('2d')!, sw = stage.width, sh = stage.height, k = Math.max(W / sw, H / sh);
    // The island fills the picture, also on a wide screen.
    g.drawImage(stage, (W - sw * k) / 2, (H - sh * k) / 2, sw * k, sh * k);
    const shade = g.createLinearGradient(0, H * 0.72, 0, H);
    shade.addColorStop(0, 'rgba(16, 20, 52, 0)'); shade.addColorStop(1, 'rgba(16, 20, 52, .8)');
    g.fillStyle = shade;
    g.fillRect(0, H * 0.7, W, H * 0.3);
    const text = (t: string, y: number, size: number, color: string, line: number) => {
      g.font = `900 ${size}px ui-rounded, "SF Pro Rounded", "Nunito", "Trebuchet MS", system-ui, sans-serif`;
      g.textAlign = 'center'; g.lineJoin = 'round'; g.lineWidth = line; g.strokeStyle = '#1d2340'; g.fillStyle = color;
      g.strokeText(t, W / 2, y); g.fillText(t, W / 2, y);
    };
    let size = 132;
    g.font = `900 ${size}px ui-rounded, "Trebuchet MS", sans-serif`;
    size = Math.min(size, (size * (W - 120)) / g.measureText(this.title).width);
    text(this.title, H - 118, size, '#ffd45a', 26);
    text('HAND OF GOD', H - 52, 38, '#ffffff', 10);
  }

  /** The small print on the result screen, or nothing when the night was quiet. */
  card(): HTMLElement | null {
    if (!this.best) return null;
    const box = document.createElement('button'), img = document.createElement('img'), label = document.createElement('b');
    box.className = 'photo';
    img.src = this.canvas.toDataURL('image/jpeg', 0.85);
    img.alt = `Best moment: ${this.title}`;
    label.textContent = 'Save photo';
    box.append(img, label);
    box.onclick = () => { this.save(); label.textContent = 'Saved'; };
    return box;
  }

  private save() {
    this.canvas.toBlob((b) => {
      if (!b) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(b);
      a.download = 'hand-of-god.jpg';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    }, 'image/jpeg', 0.93);
  }

  /** Puts the print on a result screen. */
  show(on: HTMLElement) { const c = this.card(); if (c) on.append(c); return c; }
}

