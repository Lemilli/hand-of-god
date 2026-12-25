import { type CueKind, packFrame, type RecordedTake, type Recording, TAKES } from '../input/recording.ts';
import type { HandFrame } from '../input/landmarks.ts';
import { $ } from './dom.ts';

const SAY: Record<CueKind, string> = { pinch: 'Pinch', open: 'Let go', throw: 'Throw!', close: 'Close', slap: 'Slap!' };
const INTRO = 3200;

/**
 * Two guided minutes. The screen says what to do and when, and only the 21 points of each camera
 * frame are kept, next to the times of the requests. No picture is stored.
 */
export class Recorder {
  takes: RecordedTake[] = [];
  done = false;
  /** Called when a task is finished, to save it right away. */
  onTake: (() => void) | null = null;
  /** Called at the moment of a request, for a sound. */
  onCue: (() => void) | null = null;
  private index = 0;
  private running = false;
  private startedAt = 0;
  /** The countdown waits for the hand. */
  private readyFor = 0;
  private lastNow = 0;
  private cueIndex = 0;
  private frames: RecordedTake['frames'] = [];
  private flashUntil = 0;

  private get take() { return TAKES[this.index]; }

  /** Every camera result, with or without a hand. */
  frame(f: HandFrame | null, t: number) {
    if (this.running && t >= this.startedAt) this.frames.push(packFrame(f, t - this.startedAt));
  }

  update(now: number, present: boolean) {
    if (this.done) return;
    const dt = this.lastNow ? Math.min(100, now - this.lastNow) : 0;
    this.lastNow = now;
    const take = this.take;
    $('recIcon').textContent = take.icon;
    $('recTitle').textContent = take.title;
    $('recText').textContent = take.text;
    $('recStep').textContent = `${this.index + 1} of ${TAKES.length}`;
    if (!this.running) {
      if (present) this.readyFor += dt;
      this.show(present ? 'Get ready' : 'Show your hand', this.readyFor / INTRO, false);
      if (this.readyFor >= INTRO && present) { this.running = true; this.startedAt = now; this.cueIndex = 0; this.frames = []; }
      return;
    }
    const t = now - this.startedAt, cues = take.cues;
    if (this.cueIndex < cues.length && t >= cues[this.cueIndex].t) {
      this.cueIndex++;
      this.flashUntil = now + 380;
      this.onCue?.();
    }
    if (now < this.flashUntil) this.show(SAY[cues[this.cueIndex - 1].do], 1, true);
    else if (this.cueIndex < cues.length) {
      const next = cues[this.cueIndex], from = this.cueIndex ? cues[this.cueIndex - 1].t + 380 : 0;
      this.show(`${SAY[next.do]} when the bar is full`, (t - from) / (next.t - from), false);
    } else this.show(cues.length ? 'Good' : 'Keep moving', t / take.ms, false);

    if (t < take.ms) return;
    this.takes.push({ id: take.id, cues, frames: this.frames });
    this.running = false;
    this.readyFor = 0;
    if (++this.index >= TAKES.length) this.done = true;
    else this.onTake?.();
  }

  private show(text: string, k: number, hit: boolean) {
    const say = $('recSay');
    if (say.textContent !== text) say.textContent = text;
    say.className = hit ? 'hit' : '';
    $('recBar').style.width = `${Math.min(100, Math.max(0, k) * 100)}%`;
  }
}

/**
 * Saves into the project folder through the local dev server. The last save of a recording falls back
 * to a download when there is no dev server.
 * @returns where it is, or null when it was not saved
 */
export async function saveRecording(rec: Recording, last: boolean): Promise<string | null> {
  const body = JSON.stringify(rec);
  try {
    const r = await fetch('/__recordings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
    if (r.ok) return ((await r.json()) as { file: string }).file;
  } catch { /* no dev server */ }
  if (!last) return null;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([body], { type: 'application/json' }));
  a.download = 'hand-recording.json';
  a.click();
  URL.revokeObjectURL(a.href);
  return 'your downloads as hand-recording.json. The local server did not answer';
}
