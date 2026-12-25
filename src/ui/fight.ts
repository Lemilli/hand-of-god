import { FIGHT } from '../game/giantFight.ts';
import type { Meteors } from '../game/meteors.ts';
import { $ } from './dom.ts';

const put = (id: string, text: string) => { const e = $(id); if (e.textContent !== text) e.textContent = text; };
/** Tells the hands what to do with a giant: first that it takes both, then when to push. */
export function showFight(stars: Meteors | null, camera: boolean) {
  const box = $('fight'), giant = stars?.giant, f = stars?.fight ?? null, taken = stars?.taken ?? [false, false], n = Number(taken[0]) + Number(taken[1]);
  // Before the catch only a camera player needs help, and it stays until the giant arrives.
  const before = !!giant && !f && stars!.needTwo, half = !!f?.half && f.stage !== 'final';
  box.hidden = !f && !before;
  $('danger').style.opacity = f ? String(Math.max(half ? 0.55 : 0, (f.danger - 0.4) / 0.6) * (0.75 + 0.25 * Math.sin(performance.now() * 0.012))) : '0';
  if (box.hidden) return;
  if (before || half) {
    const ready = before && n > 1;
    put('fightWord', half ? 'TOO HEAVY!' : ready ? 'READY!' : 'USE BOTH HANDS!');
    put('fightMore', ready ? 'Hold them there, it is coming' : n ? 'One hand is not enough. Raise the other one too!' : 'Giant meteor! Show both open palms to the camera');
    box.className = `hands ${ready ? 'ready' : ''} ${half ? 'bad' : ''}`;
    box.style.setProperty('--k', '1');
    return;
  }
  const charge = stars!.charge, last = f!.stage === 'final', flash = f!.sinceLand < FIGHT.perfectWindow && f!.h < 0.4;
  const now = charge > 0.5 || (flash && !last);
  const joined = f!.sinceJoin < 0.9 && !last;
  put('fightWord', joined ? 'TOGETHER!' : f!.stage === 'catch' ? 'GOT IT!' : now ? (camera ? 'PUSH!' : 'PRESS!') : camera ? 'PULL BACK' : 'LET GO');
  put('fightMore', joined ? 'Now you can push it' : f!.stage === 'catch' ? '' : last ? 'One last push!' : camera ? 'Move both palms back, then push them to the camera' : 'Let go for a moment, then press again');
  box.className = `${now || joined ? 'now' : ''} ${last ? 'last' : ''}`;
  box.style.setProperty('--k', String(charge));
  const done = last ? 3 : (f!.power / FIGHT.need) * 3;
  box.querySelectorAll<HTMLElement>('.pips i').forEach((p, i) => p.style.setProperty('--p', `${Math.min(1, Math.max(0, done - i)) * 100}%`));
}
