import { actorPose } from '../input/actor.ts';
import { type Cue, type CueKind, packFrame, type RecordedTake, type Recording, TAKES } from '../input/recording.ts';
import type { HandFrame } from '../input/landmarks.ts';
import { drawDemoHand, drawFingertips } from './demoHand.ts';
import { $ } from './dom.ts';

const SAY: Record<CueKind, string> = { pinch: 'Pinch', open: 'Let go', throw: 'Throw', close: 'Close', slap: 'Slap' };
const COUNTDOWN = 3000;

/** The example next to the task. People copy it exactly, so it must show just what is wanted. */
function showExample(id: string, cues: Cue[], t: number, left: boolean) {
  const canvas = $<HTMLCanvasElement>('recDemo'), pose = actorPose(id, cues, t, 0);
  if (id === 'pinch') drawFingertips(canvas, Math.min(1, (1 - pose.pinch) / 0.3), left);
  else drawDemoHand(canvas, pose, left);
}

/**
 * Guided recording at the player's own pace: every task waits for Start, and a drawn hand shows the
 * movement all the time. Only the 21 points of each camera frame are kept, next to the times of the
 * requests. No picture is stored.
 */
export class Recorder {
  takes: RecordedTake[] = [];
  done = false;
  /** Called when a task is finished, to save it right away. */
  onTake: (() => void) | null = null;
  /** Called at the moment of a request, for a sound. */
  onCue: (() => void) | null = null;
  private index = 0;
  private phase: 'read' | 'count' | 'run' = 'read';
  /** Start of the current phase. */
  private since = 0;
  private lastNow = 0;
  private cueIndex = 0;
  private frames: RecordedTake['frames'] = [];
  private chips: HTMLElement[] = [];

  constructor() { this.open(); }

  private get take() { return TAKES[this.index]; }

  /** Shows the task and waits, for as long as the player needs. */
  private open() {
    const take = this.take;
    this.phase = 'read';
    this.since = 0;
    $('recTitle').textContent = take.title;
    $('recText').textContent = take.text;
    $('recStep').textContent = `Task ${this.index + 1} of ${TAKES.length}`;
    // One chip per step of the rhythm, for example Pinch and Let go. They stay in place, only the light moves.
    const steps = take.cues.length ? [...new Set(take.cues.map((c) => c.do))].map((k) => SAY[k]) : ['Keep moving'];
    this.chips = steps.map((name) => {
      const chip = document.createElement('span'), fill = document.createElement('i'), text = document.createElement('b');
      text.textContent = name;
      chip.append(fill, text);
      return chip;
    });
    $('recChips').replaceChildren(...this.chips);
    $('recStart').hidden = false;
    $('recAgain').hidden = this.index === 0;
    this.say('Watch the hand. Press Start when you are ready.');
  }

  /** Start button or Space. */
  start() {
    if (this.phase !== 'read' || this.done) return;
    this.phase = 'count';
    this.since = 0;
    $('recStart').hidden = $('recAgain').hidden = true;
  }

  /** Throws the previous task away and shows it once more. */
  again() {
    if (this.phase !== 'read' || !this.index) return;
    this.takes.pop();
    this.index--;
    this.open();
  }

  /** Every camera result, with or without a hand. */
  frame(f: HandFrame | null, t: number) {
    if (this.phase === 'run' && t >= this.since) this.frames.push(packFrame(f, t - this.since));
  }

  update(now: number, present: boolean, left: boolean) {
    if (this.done) return;
    const dt = this.lastNow ? Math.min(100, now - this.lastNow) : 0;
    this.lastNow = now;
    const { cues, ms, id } = this.take;

    if (this.phase === 'read') {
      // The example loops without the quiet start.
      this.since += dt;
      const from = cues.length ? cues[0].t - 700 : 0, t = from + (this.since % (ms - from));
      showExample(id, cues, t, left);
      this.light(t);
      return;
    }

    if (this.phase === 'count') {
      showExample(id, cues, 0, left);
      this.light(-1);
      // The countdown waits for the hand.
      if (present) this.since += dt;
      this.say(present ? `Starting in ${Math.max(1, Math.ceil((COUNTDOWN - this.since) / 1000))}` : 'Show your hand to the camera');
      if (this.since < COUNTDOWN) return;
      this.phase = 'run';
      this.since = now;
      this.cueIndex = 0;
      this.frames = [];
      this.say(cues.length ? 'Do it together with the drawn hand' : 'Go on until the bar is full');
      return;
    }

    const t = now - this.since;
    showExample(id, cues, t, left);
    this.light(t);
    if (this.cueIndex < cues.length && t >= cues[this.cueIndex].t) { this.cueIndex++; this.onCue?.(); }
    if (t < ms) return;
    this.takes.push({ id, cues, frames: this.frames });
    if (++this.index >= TAKES.length) { this.done = true; return; }
    this.onTake?.();
    this.open();
  }

  /** Fills the chip of the next step, and flashes it at the moment to act. */
  private light(t: number) {
    const { cues, ms } = this.take, n = this.chips.length;
    if (!cues.length) { this.fill(0, t / ms, false); return; }
    const next = cues.findIndex((c) => c.t > t - 450);
    this.chips.forEach((_, i) => {
      const mine = t >= 0 && next >= 0 && next % n === i, cue = cues[next];
      const from = next > 0 ? cues[next - 1].t + 450 : Math.max(0, (cue?.t ?? 0) - 2000);
      this.fill(i, mine ? (t - from) / (cue.t - from) : 0, mine && t >= cue.t);
    });
  }

  private fill(i: number, k: number, hit: boolean) {
    const chip = this.chips[i];
    chip.className = hit ? 'hit' : '';
    (chip.firstElementChild as HTMLElement).style.width = `${Math.min(1, Math.max(0, k)) * 100}%`;
  }

  private say(text: string) { if ($('recSay').textContent !== text) $('recSay').textContent = text; }
}

/**
 * Saves into the project folder through the local dev server. The last save of a recording falls back
 * to a download when there is no dev server.
 * @returns where it is, or null when it was not saved
 */
export async function saveRecording(rec: Recording, last: boolean): Promise<string | null> {
  const body = JSON.stringify(rec);
  // Only the game's own local server takes recordings. A published page sends nothing anywhere.
  if (import.meta.env.DEV) try {
    const r = await fetch('/__recordings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
    if (r.ok) return ((await r.json()) as { file: string }).file;
  } catch { /* no dev server */ }
  if (!last) return null;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([body], { type: 'application/json' }));
  a.download = 'hand-recording.json';
  a.click();
  URL.revokeObjectURL(a.href);
  return 'your downloads as hand-recording.json. No local server is running';
}
