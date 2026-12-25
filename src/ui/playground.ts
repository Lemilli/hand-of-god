import type { Game } from '../game/game.ts';
import { DEFAULT_THRESHOLDS, type GestureEvent, type HandEngine, type HandState, type Thresholds } from '../input/gestures.ts';
import { type PowerId, powerInfo, type Powers } from '../game/powers.ts';
import { $ } from './dom.ts';

type Tuned = Pick<Thresholds, 'release' | 'fistStart' | 'slap'>;
const KEY = 'hand-of-god.tuning';

const SLIDERS: { key: keyof Tuned; meter: 'letGo' | 'closed' | 'slap'; name: string; low: string; high: string; min: number; max: number }[] = [
  { key: 'release', meter: 'letGo', name: '🤏 Let go', low: 'fingers barely part', high: 'wide open', min: 0.06, max: 0.3 },
  { key: 'fistStart', meter: 'closed', name: '✊ Grab all', low: 'half closed hand', high: 'tight fist', min: 0.35, max: 0.8 },
  { key: 'slap', meter: 'slap', name: '🖐️ Slap', low: 'light push', high: 'strong push', min: 0.5, max: 1.6 },
];

/** What the player set by hand. It wins over the calibration and is remembered on this device. */
export function loadTuning(): Partial<Tuned> {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>;
    return Object.fromEntries(SLIDERS.filter((s) => typeof raw[s.key] === 'number' && (raw[s.key] as number) >= s.min && (raw[s.key] as number) <= s.max).map((s) => [s.key, raw[s.key]]));
  } catch { return {}; }
}

const NAMES: Partial<Record<GestureEvent['type'], string>> = {
  pinchStart: '🤏 pinch', pinchEnd: '🤏 let go', fistStart: '✊ grab all', fistEnd: '✊ let go', slap: '🖐️ slap', lost: '👀 hand lost',
};

/** Those that can be seen without a real night. */
const TRY: PowerId[] = ['slap', 'grab', 'boom', 'frost', 'storm', 'tower', 'watch'];

/** Endless practice with live meters: how close each gesture is, and how easy it should be. */
export class Playground {
  private tuned = loadTuning();
  private peaks = { letGo: 0, closed: 0, slap: 0 };
  private log: string[] = [];
  private spawnIn = 0;
  private game: Game;
  private engine: HandEngine;

  constructor(game: Game, engine: HandEngine, camera: boolean) {
    this.game = game;
    this.engine = engine;
    const rows = $('playRows');
    rows.replaceChildren();
    rows.hidden = !camera;
    $('playText').textContent = camera ? 'A gesture happens when its bar reaches the line. Sliders make it easier or harder. Experiment: show the edge of your hand and sweep.'
      : 'Imps keep coming, houses are safe. Experiment: hold Shift to sweep with the edge of the hand. The sliders need the camera.';
    $('playLog').textContent = '';
    for (const s of SLIDERS) {
      const row = document.createElement('label'), head = document.createElement('b'), bar = document.createElement('div'), fill = document.createElement('i');
      const range = document.createElement('input'), ends = document.createElement('small');
      head.textContent = s.name;
      bar.className = 'gauge'; fill.id = `gauge-${s.meter}`; bar.append(fill);
      range.type = 'range'; range.min = String(s.min); range.max = String(s.max); range.step = '0.01';
      range.value = String(engine.thresholds[s.key]);
      range.oninput = () => this.tune(s.key, Number(range.value));
      ends.textContent = `${s.low}  ↔  ${s.high}`;
      row.append(head, bar, range, ends);
      rows.append(row);
    }
    this.trials();
    $('playReset').hidden = !camera;
    // Recording is for tuning the code, it has no use on the published page.
    $('playRecord').hidden = !camera || !import.meta.env.DEV;
    $('playMeteor').onclick = () => this.drop('small');
    $('playGiant').onclick = () => this.drop('giant');
    $('playReset').onclick = () => {
      this.tuned = {};
      try { localStorage.removeItem(KEY); } catch { /* private mode */ }
      for (const s of SLIDERS) engine.thresholds[s.key] = DEFAULT_THRESHOLDS[s.key];
      rows.querySelectorAll('input').forEach((i, n) => { i.value = String(DEFAULT_THRESHOLDS[SLIDERS[n].key]); });
    };
  }

  /** Every press is one level more, after the last one it is off again. */
  private trials() {
    const have: Powers = {}, say = (t: string) => { $('playPower').textContent = t; };
    say('Powers: press one to try it here.');
    this.game.tryPowers(have);
    $('playPowers').replaceChildren(...TRY.map((id) => {
      const p = powerInfo(id), b = document.createElement('button'), n = document.createElement('sub');
      b.append(p.icon, n);
      b.title = p.name;
      n.hidden = true;
      b.onclick = () => {
        const level = ((have[id] ?? 0) + 1) % (p.text.length + 1);
        have[id] = level;
        n.textContent = String(level);
        n.hidden = !level;
        b.className = level ? 'on' : '';
        say(level ? `${p.name}: ${p.text[level - 1].toLowerCase()}.` : `${p.name} is off.`);
        this.game.tryPowers(have);
        b.blur();
      };
      return b;
    }));
  }

  /** Test a meteor right now, one at a time. */
  drop(kind: 'small' | 'giant') { if (!this.game.meteors.falling) this.game.dropStar(kind); }

  private tune(key: keyof Tuned, v: number) {
    this.engine.thresholds[key] = this.tuned[key] = v;
    try { localStorage.setItem(KEY, JSON.stringify(this.tuned)); } catch { /* private mode */ }
  }

  events(list: GestureEvent[]) {
    for (const e of list) {
      const name = NAMES[e.type];
      if (!name) continue;
      const speed = Math.hypot(e.vx, e.vy);
      const extra = e.type === 'pinchEnd' || e.type === 'fistEnd' ? `${speed > 0.35 ? `, throw ${speed.toFixed(1)}` : ', drop'}${e.byLoss ? ' (hand lost)' : ''}` : '';
      this.log.unshift(name + extra);
    }
    this.log.length = Math.min(this.log.length, 3);
    if (list.length) $('playLog').textContent = this.log.join('\n');
  }

  update(dt: number, s: HandState) {
    const now = s.present ? this.engine.meters : { letGo: 0, closed: 0, slap: 0 };
    for (const { meter } of SLIDERS) {
      // Fast peaks stay visible for a moment, otherwise a slap cannot be read.
      this.peaks[meter] = Math.max(now[meter], this.peaks[meter] - dt * 1.6);
      const el = document.getElementById(`gauge-${meter}`);
      if (!el) continue;
      el.style.width = `${Math.min(100, Math.max(0, this.peaks[meter]) * 70)}%`;
      el.className = this.peaks[meter] >= 1 ? 'on' : '';
    }
    for (const id of ['playMeteor', 'playGiant']) $<HTMLButtonElement>(id).disabled = this.game.meteors.falling;
    const g = this.game, foes = g.creatures.filter((c) => c.enemy && c.state !== 'drown' && c.state !== 'flat');
    this.spawnIn -= dt;
    if (foes.length < 9 && this.spawnIn <= 0) {
      this.spawnIn = 0.5;
      const a = Math.random() * 6.28, r = 3 + Math.random() * 3.5, x = Math.cos(a) * r, z = Math.sin(a) * r + 0.6;
      const kind = !foes.some((c) => c.kind === 'brute') ? 'brute' : Math.random() < 0.25 ? 'runner' : 'grunt';
      g.add(kind, x, z);
      g.fx.dust(x, z, 0.2, 12, 1);
    }
  }
}
