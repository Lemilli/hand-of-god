import { type PowerInfo, type Powers, POWERS } from '../game/powers.ts';
import { $ } from './dom.ts';

const el = (tag: string, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; e.textContent = text; return e; };

export interface Result { night: number; stars: number; score: number; houses: number }

/** Three big cards, one can be taken. Returns the cards so a hand can press them too. */
export function showChoice(cards: PowerInfo[], have: Powers, mode: 'camera' | 'mouse' | 'touch', result: Result | null, pick: (p: PowerInfo) => void): HTMLElement[] {
  const box = $('choose');
  const title = el('h1', '', result ? `Night ${result.night} survived` : 'Pick a power');
  const line = el('div', 'result');
  if (result) for (let i = 0; i < 3; i++) line.append(el('i', i < result.stars ? 'on' : '', '⭐'));
  if (result) line.append(el('span', '', `Score ${result.score}`), el('span', '', `Houses ${result.houses}/5`));
  const row = el('div', 'powers');
  let taken = false;
  const out = cards.map((p) => {
    const level = have[p.id] ?? 0, b = el('button', 'power');
    const body = el('div', 'body'), pips = el('div', 'levels');
    if (p.text.length > 1) p.text.forEach((_, i) => pips.append(el('i', i < level ? 'on' : i === level ? 'next' : '')));
    body.append(el('b', '', p.name), el('p', '', p.text[level]), pips);
    b.append(el('div', 'icon', p.icon), body, el('em', level ? 'up' : 'new', level ? `Level ${level + 1}` : 'New'));
    b.onclick = () => {
      if (taken) return;
      taken = true;
      row.classList.add('done');
      b.classList.add('taken');
      pick(p);
    };
    row.append(b);
    return b;
  });
  box.replaceChildren(title, ...(result ? [line] : []), el('p', 'how', `${result ? 'Pick a power. ' : ''}${{ camera: 'Grab a card, or hold your palm over it', mouse: 'Click a card, or press 1, 2 or 3', touch: 'Tap a card' }[mode]}`), row);
  box.hidden = false;
  return out;
}

/** Small icons of what the player already has. */
export function showMine(have: Powers) {
  $('mine').replaceChildren(...POWERS.filter((p) => have[p.id]).map((p) => {
    const e = el('span', '', p.icon);
    e.title = p.name;
    if (have[p.id]! > 1) e.append(el('sub', '', String(have[p.id])));
    return e;
  }));
}
