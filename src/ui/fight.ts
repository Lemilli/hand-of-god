import type { GiantFight } from '../game/giantFight.ts';
import { FIGHT } from '../game/giantFight.ts';
import { $ } from './dom.ts';

/** Tells the hands what to do during the giant fight, in one big word. */
export function showFight(f: GiantFight | null, charge: number, camera: boolean) {
  const box = $('fight');
  box.hidden = !f;
  $('danger').style.opacity = f ? String(Math.max(0, (f.danger - 0.4) / 0.6) * (0.75 + 0.25 * Math.sin(performance.now() * 0.012))) : '0';
  if (!f) return;
  const last = f.stage === 'final', flash = f.sinceLand < FIGHT.perfectWindow && f.h < 0.4;
  const now = charge > 0.5 || (flash && !last);
  const back = camera ? 'PULL BACK' : 'LET GO', push = camera ? 'PUSH!' : 'PRESS!';
  const word = f.stage === 'catch' ? 'GOT IT!' : now ? push : back;
  if ($('fightWord').textContent !== word) $('fightWord').textContent = word;
  const more = f.stage === 'catch' ? '' : last ? 'One last push!' : camera ? 'Move your palms back, then push them to the camera' : 'Let go for a moment, then press again';
  if ($('fightMore').textContent !== more) $('fightMore').textContent = more;
  box.className = `${now ? 'now' : ''} ${last ? 'last' : ''}`;
  box.style.setProperty('--k', String(charge));
  const done = last ? 3 : (f.power / FIGHT.need) * 3;
  box.querySelectorAll<HTMLElement>('.pips i').forEach((p, i) => p.style.setProperty('--p', `${Math.min(1, Math.max(0, done - i)) * 100}%`));
}
