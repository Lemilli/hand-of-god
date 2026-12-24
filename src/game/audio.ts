/** All sounds are synthesised, there are no audio files. */
export class Sound {
  muted = false;
  private ctx: AudioContext | null = null;
  private out!: GainNode;
  private noiseBuf!: AudioBuffer;
  private seaGain!: GainNode;
  private lastAt: Record<string, number> = {};

  /** Browsers only allow sound after a click or a tap. */
  unlock() {
    if (this.ctx) { void this.ctx.resume(); return; }
    const c = (this.ctx = new AudioContext());
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -16; comp.ratio.value = 5;
    this.out = c.createGain();
    this.out.gain.value = this.muted ? 0 : 0.8;
    this.out.connect(comp).connect(c.destination);
    this.noiseBuf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // Quiet surf.
    const src = c.createBufferSource(), f = c.createBiquadFilter(), lfo = c.createOscillator(), depth = c.createGain();
    src.buffer = this.noiseBuf; src.loop = true;
    f.type = 'lowpass'; f.frequency.value = 520;
    this.seaGain = c.createGain(); this.seaGain.gain.value = 0.05;
    lfo.frequency.value = 0.13; depth.gain.value = 0.025;
    lfo.connect(depth).connect(this.seaGain.gain);
    src.connect(f).connect(this.seaGain).connect(this.out);
    src.start(); lfo.start();
  }

  setMuted(m: boolean) { this.muted = m; if (this.ctx) this.out.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.02); }
  suspend() { void this.ctx?.suspend(); }

  private ok(key: string, gap: number) {
    if (!this.ctx || this.muted || this.ctx.state !== 'running') return false;
    const now = this.ctx.currentTime;
    if (now - (this.lastAt[key] ?? -9) < gap) return false;
    this.lastAt[key] = now;
    return true;
  }

  private tone(type: OscillatorType, from: number, to: number, dur: number, vol: number, delay = 0, vibrato = 0) {
    const c = this.ctx!, t = c.currentTime + delay, o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
    if (vibrato) {
      const l = c.createOscillator(), lg = c.createGain();
      l.frequency.value = 17; lg.gain.value = vibrato;
      l.connect(lg).connect(o.frequency); l.start(t); l.stop(t + dur);
    }
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.out);
    o.start(t); o.stop(t + dur + 0.02);
  }

  private hiss(type: BiquadFilterType, from: number, to: number, dur: number, vol: number, delay = 0, q = 0.8) {
    const c = this.ctx!, t = c.currentTime + delay, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noiseBuf;
    f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(from, t);
    f.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.out);
    s.start(t, Math.random()); s.stop(t + dur);
  }

  grab(enemy: boolean) {
    if (!this.ok('grab', 0.05)) return;
    const f = enemy ? 300 : 620, r = 0.9 + Math.random() * 0.25;
    this.tone('triangle', f * r, f * 1.9 * r, 0.13, 0.3);
    this.tone('sine', 130, 90, 0.07, 0.25);
  }
  /** A falling cartoon scream, longer for harder throws. */
  scream(enemy: boolean, power: number) {
    if (!this.ok('scream', 0.08)) return;
    const f = (enemy ? 520 : 900) * (0.85 + Math.random() * 0.35), d = 0.45 + power * 0.55;
    this.tone('sawtooth', f * 1.25, f * 0.45, d, 0.09, 0, 28);
    this.tone('triangle', f * 1.27, f * 0.46, d, 0.2, 0, 28);
    this.hiss('bandpass', 700 + power * 900, 260, 0.28 + power * 0.1, 0.35 * power, 0, 1.4);
  }
  cue() { if (this.ok('cue', 0.05)) this.tone('sine', 880, 880, 0.12, 0.3); }
  drop() { if (this.ok('drop', 0.05)) this.tone('sine', 260, 180, 0.08, 0.2); }
  thud(power: number) {
    if (!this.ok('thud', 0.04)) return;
    this.tone('sine', 150 + Math.random() * 40, 46, 0.16, 0.35 + power * 0.4);
    this.hiss('lowpass', 900, 120, 0.1, 0.3 * power);
  }
  splash(power = 1) {
    if (!this.ok('splash', 0.05)) return;
    this.hiss('bandpass', 1500, 320, 0.5, 0.75 * power, 0, 0.7);
    this.hiss('highpass', 2600, 5200, 0.35, 0.22 * power, 0.05);
    this.tone('sine', 210, 640, 0.13, 0.25, 0.1);
    this.tone('sine', 300, 820, 0.1, 0.16, 0.24);
  }
  slam(hits: number) {
    if (!this.ok('slam', 0.08)) return;
    this.tone('sine', 128, 30, 0.42, 1);
    this.tone('square', 74, 34, 0.12, 0.2);
    this.hiss('lowpass', 1500, 80, 0.34, 0.9);
    if (hits) { this.tone('sawtooth', 380, 90, 0.13, 0.22, 0.02); this.hiss('bandpass', 420, 180, 0.12, 0.6, 0.02, 3); }
  }
  bonk() { if (this.ok('bonk', 0.05)) { this.tone('square', 420, 190, 0.08, 0.16); this.tone('sine', 700, 300, 0.1, 0.25); } }
  houseHit() { if (this.ok('house', 0.12)) { this.hiss('bandpass', 700, 280, 0.09, 0.38, 0, 2); this.tone('triangle', 170, 110, 0.08, 0.22); } }
  collapse() { if (this.ok('collapse', 0.2)) { this.hiss('lowpass', 1800, 90, 1.1, 0.9); this.tone('sine', 95, 28, 0.9, 0.7); for (let i = 0; i < 5; i++) this.hiss('bandpass', 900 - i * 120, 300, 0.09, 0.4, 0.12 * i, 2); } }
  hammer() { if (this.ok('hammer', 0.15)) this.tone('triangle', 880 + Math.random() * 90, 500, 0.05, 0.12); }
  arrow() { if (this.ok('arrow', 0.05)) this.hiss('bandpass', 2400, 900, 0.12, 0.22, 0, 3); }
  combo(n: number) { if (this.ok('combo', 0.05)) { const f = 440 * 2 ** (Math.min(12, n * 2) / 12); this.tone('triangle', f, f, 0.12, 0.22); this.tone('triangle', f * 1.5, f * 1.5, 0.16, 0.2, 0.07); } }
  horn() { if (this.ok('horn', 1)) for (const [f, d] of [[146, 0], [147.5, 0], [220, 0.35]]) this.tone('sawtooth', f * 0.97, f, 0.9, 0.12, d); }
  good() { if (this.ok('good', 0.1)) [523, 659, 784].forEach((f, i) => this.tone('triangle', f, f, 0.18, 0.2, i * 0.07)); }
  win() { if (this.ok('win', 1)) [392, 523, 659, 784, 1047].forEach((f, i) => { this.tone('triangle', f, f, 0.5, 0.24, i * 0.13); this.tone('sine', f / 2, f / 2, 0.6, 0.18, i * 0.13); }); }
  lose() { if (this.ok('lose', 1)) [392, 349, 311, 233].forEach((f, i) => this.tone('triangle', f, f * 0.96, 0.55, 0.24, i * 0.24, 5)); }
}
