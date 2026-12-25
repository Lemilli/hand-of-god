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
  sweep(power: number) { if (this.ok('sweep', 0.13)) this.hiss('bandpass', 500 + power * 900, 1700, 0.2, 0.25 + power * 0.25, 0, 1.2); }

  // ------------------------------------------------------------ meteors

  private bell(f: number, dur: number, vol: number, delay = 0) {
    // Struck glass: a few partials that do not line up, high ones die first.
    [[1, 1], [2.41, 0.6], [3.93, 0.42], [5.7, 0.28], [8.1, 0.16]].forEach(([k, v], i) => f * k < 14000 && this.tone('sine', f * k, f * k * 0.995, dur / (1 + i * 0.55), vol * v, delay));
  }

  meteorWarn(giant: boolean) {
    if (!this.ok('warn', 0.3)) return;
    if (giant) { for (let i = 0; i < 3; i++) { this.tone('sawtooth', 98, 92, 0.55, 0.16, i * 0.7); this.tone('sawtooth', 147, 138, 0.55, 0.12, i * 0.7); this.tone('sine', 49, 46, 0.6, 0.4, i * 0.7); } }
    else for (let i = 0; i < 2; i++) this.tone('triangle', 660, 520, 0.16, 0.18, i * 0.2);
  }
  /** Whistle that falls in pitch, with a growing roar under it. */
  meteorFall(sec: number, giant: boolean) {
    if (!this.ok('fall', 0.05)) return;
    const c = this.ctx!, t = c.currentTime, n = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), o = c.createOscillator(), og = c.createGain();
    n.buffer = this.noiseBuf; n.loop = true;
    f.type = 'bandpass'; f.Q.value = 0.9;
    f.frequency.setValueAtTime(giant ? 220 : 500, t); f.frequency.exponentialRampToValueAtTime(giant ? 90 : 240, t + sec);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(giant ? 1.1 : 0.6, t + sec * 0.95); g.gain.linearRampToValueAtTime(0.0001, t + sec + 0.06);
    o.type = giant ? 'sawtooth' : 'sine';
    o.frequency.setValueAtTime(giant ? 190 : 2100, t); o.frequency.exponentialRampToValueAtTime(giant ? 45 : 380, t + sec);
    og.gain.setValueAtTime(0.0001, t); og.gain.exponentialRampToValueAtTime(giant ? 0.2 : 0.09, t + sec * 0.8); og.gain.linearRampToValueAtTime(0.0001, t + sec + 0.03);
    n.connect(f).connect(g).connect(this.out); o.connect(og).connect(this.out);
    n.start(t); o.start(t); n.stop(t + sec + 0.1); o.stop(t + sec + 0.1);
  }
  shieldHit(power: number) {
    if (!this.ok('shield', 0.08)) return;
    this.bell(392, 1.5, 0.3 * power); this.bell(587, 1.2, 0.2 * power, 0.015); this.bell(784, 1, 0.13 * power, 0.03);
    this.tone('sine', 120, 38, 0.5, 0.8 * power);
    this.hiss('highpass', 3200, 7800, 0.45, 0.35 * power);
    this.hiss('lowpass', 1600, 120, 0.3, 0.6 * power);
  }
  meteorHit(giant: boolean) {
    if (!this.ok('crash', 0.08)) return;
    const k = giant ? 1.6 : 1;
    this.tone('sine', 110, 22, 0.9 * k, 1); this.tone('triangle', 62, 26, 0.7 * k, 0.6);
    this.hiss('lowpass', 2600, 60, 1.3 * k, 1); this.hiss('bandpass', 500, 130, 0.8 * k, 0.6, 0.05, 0.6);
    for (let i = 0; i < 6; i++) this.hiss('bandpass', 1400 - i * 160, 300, 0.08, 0.3, 0.18 + i * 0.09, 2.5);
  }
  firework(big: boolean) {
    if (!this.ok('firework', 0.08)) return;
    this.tone('sine', 150, 40, 0.5, big ? 0.7 : 0.4);
    this.hiss('bandpass', 1100, 300, 0.6, big ? 0.6 : 0.35, 0, 0.6);
    for (let i = 0; i < (big ? 14 : 6); i++) this.hiss('highpass', 5200, 8000, 0.05, 0.16, 0.2 + Math.random() * 0.9);
  }
  giantWin() {
    this.stopHeart();
    if (!this.ok('giant', 0.5)) return;
    // A long rumble leaves upwards.
    this.hiss('lowpass', 200, 3000, 1.6, 0.9); this.tone('sawtooth', 60, 520, 1.5, 0.16); this.tone('sine', 130, 24, 1.3, 1);
    this.shieldHit(1);
    // A choir-like chord opens up.
    [261.6, 329.6, 392, 523.3, 659.3, 784].forEach((f, i) => { this.tone('triangle', f, f, 1.9 - i * 0.12, 0.15, 0.06 + i * 0.045, 4); this.tone('sine', f / 2, f / 2, 2, 0.1, 0.06); });
    this.hiss('bandpass', 300, 3800, 1, 0.5, 0, 0.8);
  }

  /** One push in the fight: every level is a step higher and wider. */
  shove(level: number, perfect: boolean) {
    if (!this.ok('shove', 0.1)) return;
    const f = 98 * 2 ** ([0, 5, 9, 12][Math.min(3, level + (perfect ? 1 : 0))] / 12);
    this.tone('sine', 95, 30, 0.55, 1);
    [1, 1.5, 2, 3].forEach((k, i) => { this.tone('sawtooth', f * k * 0.99, f * k, 0.55 + level * 0.12, 0.1 - i * 0.015, 0, 3); });
    this.hiss('lowpass', 900 + level * 900, 90, 0.4, 0.8);
    this.hiss('bandpass', 380, 2600 + level * 900, 0.32, 0.4);
    if (perfect) this.bell(f * 8, 1, 0.24, 0.02);
  }
  /** A palm takes its place: the second one completes the chord. */
  seat(n: number) {
    if (!this.ok('seat' + n, 0.25)) return;
    this.bell(n > 1 ? 659 : 440, 0.8, 0.22);
    if (n > 1) { this.bell(880, 1, 0.2, 0.09); this.tone('sine', 220, 220, 0.5, 0.25); }
  }
  /** Two falling notes: something is missing. */
  alarm() {
    if (!this.ok('alarm', 0.4)) return;
    this.tone('square', 392, 392, 0.13, 0.11); this.tone('square', 294, 294, 0.17, 0.11, 0.16);
  }
  tooHeavy() {
    if (!this.ok('heavy', 0.1)) return;
    this.tone('sine', 82, 40, 0.3, 0.8); this.hiss('lowpass', 300, 70, 0.2, 0.6); this.tone('sawtooth', 130, 98, 0.3, 0.09);
  }
  join() {
    this.shieldHit(1);
    [392, 523, 659, 1047].forEach((f, i) => this.bell(f, 1.1, 0.16, 0.05 * i));
  }
  /** A thrown enemy blows up. */
  boom(k: number) {
    if (!this.ok('boom', 0.06)) return;
    this.tone('sine', 120, 32, 0.4, 0.8 * k); this.hiss('lowpass', 1900, 90, 0.45, 0.7 * k); this.hiss('highpass', 2600, 900, 0.12, 0.25 * k);
  }
  zap() {
    if (!this.ok('zap', 0.05)) return;
    this.hiss('bandpass', 5200, 1400, 0.16, 0.5, 0, 1.4); this.tone('sawtooth', 1800, 120, 0.14, 0.16); this.hiss('highpass', 6000, 3000, 0.3, 0.16, 0.05);
  }
  freeze() {
    if (!this.ok('freeze', 0.1)) return;
    [1568, 2093, 2637, 3136].forEach((f, i) => this.bell(f, 0.7, 0.09, i * 0.035)); this.hiss('highpass', 4200, 8200, 0.35, 0.22);
  }
  /** A card under the hand, and a card taken. */
  tick() { if (this.ok('tick', 0.05)) this.tone('triangle', 620, 760, 0.07, 0.16); }
  power() {
    if (!this.ok('power', 0.3)) return;
    [392, 523, 659, 784, 1047].forEach((f, i) => { this.bell(f, 1.3, 0.17, i * 0.07); this.tone('triangle', f / 2, f / 2, 1.2, 0.09, i * 0.07); });
    this.hiss('bandpass', 500, 5200, 0.8, 0.3, 0, 0.8);
  }
  /** Fingernails on glass. */
  clink() { if (this.ok('clink', 0.08)) { this.bell(2350, 0.35, 0.16); this.bell(3140, 0.25, 0.1, 0.03); } }
  shatter() {
    if (!this.ok('shatter', 0.05)) return;
    this.hiss('highpass', 5200, 2600, 0.35, 0.5);
    for (let i = 0; i < 7; i++) this.bell(1500 + Math.random() * 2600, 0.5, 0.1, i * 0.032);
    this.tone('sine', 170, 50, 0.22, 0.6);
  }
  squish(k: number) {
    if (!this.ok('squish', 0.06)) return;
    this.tone('sine', 190, 520, 0.12, 0.3 * k); this.tone('sine', 420, 150, 0.16, 0.26 * k, 0.09); this.hiss('bandpass', 700, 1600, 0.12, 0.2 * k, 0, 3);
  }
  ouch() { if (this.ok('ouch', 0.3)) { this.tone('sawtooth', 420, 130, 0.42, 0.18, 0.05, 5); this.hiss('highpass', 3000, 5200, 0.9, 0.12, 0.15); } }
  /** Someone new walks on the stage. */
  meet() {
    if (!this.ok('meet', 0.5)) return;
    this.tone('sine', 130, 52, 0.7, 0.7); this.hiss('bandpass', 2600, 300, 0.6, 0.3);
    [330, 392, 494].forEach((f, i) => this.bell(f, 1, 0.16, 0.12 + i * 0.09));
  }
  giantLand() {
    if (!this.ok('land', 0.1)) return;
    this.tone('sine', 74, 26, 0.6, 1);
    this.hiss('lowpass', 420, 50, 0.5, 0.8);
    this.bell(147, 0.8, 0.12);
  }

  private wind: { g: GainNode; o: OscillatorNode; f: BiquadFilterNode; n: AudioBufferSourceNode } | null = null;
  /** Air drawn into the palms while the hands go back, 0 is silent. */
  windUp(v: number) {
    if (!this.ctx || (v < 0.02 && !this.wind)) return;
    if (!this.wind) {
      const c = this.ctx, g = c.createGain(), o = c.createOscillator(), og = c.createGain(), f = c.createBiquadFilter(), n = c.createBufferSource();
      g.gain.value = 0; og.gain.value = 0.35; o.type = 'triangle'; f.type = 'bandpass'; f.Q.value = 2.2; n.buffer = this.noiseBuf; n.loop = true;
      o.connect(og).connect(g); n.connect(f).connect(g); g.connect(this.out); o.start(); n.start();
      this.wind = { g, o, f, n };
    }
    const t = this.ctx.currentTime;
    this.wind.g.gain.setTargetAtTime(v * 0.3, t, v > 0.02 ? 0.06 : 0.03);
    this.wind.o.frequency.setTargetAtTime(150 + v * 460, t, 0.05);
    this.wind.f.frequency.setTargetAtTime(500 + v * 3400, t, 0.05);
  }

  private heart: GainNode | null = null;
  /** The world stops: only a heartbeat and a thin high note are left. */
  finale() {
    if (!this.ctx || this.muted) return;
    const c = this.ctx, t = c.currentTime, g = c.createGain();
    g.gain.value = 1;
    g.connect(this.out);
    this.heart = g;
    const beat = (at: number, vol: number) => { const o = c.createOscillator(), q = c.createGain(); o.frequency.setValueAtTime(78, at); o.frequency.exponentialRampToValueAtTime(34, at + 0.16); q.gain.setValueAtTime(0.0001, at); q.gain.exponentialRampToValueAtTime(vol, at + 0.015); q.gain.exponentialRampToValueAtTime(0.0001, at + 0.22); o.connect(q).connect(g); o.start(at); o.stop(at + 0.25); };
    for (let i = 0; i < 12; i++) { beat(t + 0.15 + i * 0.72, 0.9); beat(t + 0.37 + i * 0.72, 0.6); }
    [1174, 1760].forEach((f) => { const o = c.createOscillator(), q = c.createGain(); o.frequency.value = f; q.gain.setValueAtTime(0.0001, t); q.gain.linearRampToValueAtTime(0.022, t + 1.4); o.connect(q).connect(g); o.start(t); o.stop(t + 9); });
  }
  private stopHeart() { if (this.heart && this.ctx) { this.heart.gain.setTargetAtTime(0, this.ctx.currentTime, 0.02); this.heart = null; } }

  private hum: { g: GainNode; o: OscillatorNode[] } | null = null;
  /** Soft tone of a raised shield, 0 is silent. */
  shieldHum(v: number) {
    if (!this.ctx || (!v && !this.hum)) return;
    if (!this.hum) {
      const g = this.ctx.createGain(), o = [196, 294, 393].map((f, i) => { const q = this.ctx!.createOscillator(); q.type = i ? 'sine' : 'triangle'; q.frequency.value = f; q.connect(g); q.start(); return q; });
      g.gain.value = 0;
      g.connect(this.out);
      this.hum = { g, o };
    }
    this.hum.g.gain.setTargetAtTime(v * 0.035, this.ctx.currentTime, 0.09);
  }

  private fight: { g: GainNode; o: OscillatorNode[]; f: BiquadFilterNode } | null = null;
  /** Wrestling with the giant: the pitch climbs with success. A negative value ends it. */
  struggle(v: number) {
    if (!this.ctx) return;
    if (v < 0) {
      if (this.fight) { const { g, o } = this.fight, t = this.ctx.currentTime; g.gain.setTargetAtTime(0, t, 0.05); o.forEach((q) => q.stop(t + 0.4)); this.fight = null; }
      return;
    }
    if (!this.fight) {
      const g = this.ctx.createGain(), f = this.ctx.createBiquadFilter(), o = [1, 1.01, 1.5].map(() => { const q = this.ctx!.createOscillator(); q.type = 'sawtooth'; q.connect(f); q.start(); return q; });
      f.type = 'lowpass'; f.Q.value = 6;
      g.gain.value = 0;
      f.connect(g).connect(this.out);
      this.fight = { g, o, f };
    }
    const t = this.ctx.currentTime, base = 55 * 2 ** (v * 1.7);
    this.fight.o.forEach((q, i) => q.frequency.setTargetAtTime(base * [1, 1.01, 1.5][i], t, 0.05));
    this.fight.f.frequency.setTargetAtTime(260 + v * 1900, t, 0.05);
    this.fight.g.gain.setTargetAtTime(0.13, t, 0.06);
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
