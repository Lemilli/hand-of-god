export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

let bannerTimer = 0;
/** @param more a smaller second line */
export function banner(text: string, more = '') {
  const b = $('banner'), small = document.createElement('small');
  small.textContent = more;
  b.replaceChildren(text, ...(more ? [small] : []));
  b.classList.remove('show');
  void b.offsetWidth;
  b.classList.add('show');
  clearTimeout(bannerTimer);
  bannerTimer = window.setTimeout(() => b.classList.remove('show'), 2400);
}

export function popup(text: string, x: number, y: number, kind: string) {
  const box = $('popups'), el = document.createElement('b');
  // The launch of a giant has the screen for itself.
  if (kind === 'epic') box.replaceChildren(); else if (box.querySelector('.epic')) return;
  if (box.childElementCount > 14) box.firstElementChild?.remove();
  // A new combo replaces the previous one instead of piling up on it.
  if (kind === 'big') box.querySelectorAll('.big').forEach((e) => e.remove());
  el.textContent = text;
  el.className = kind;
  el.style.top = `${Math.min(94, Math.max(12, y * 100))}%`;
  box.append(el);
  // Long words must not be cut by the edge of a phone.
  const half = el.offsetWidth / 2 + 6;
  el.style.left = `${Math.max(half, Math.min(innerWidth - half, x * innerWidth))}px`;
  setTimeout(() => el.remove(), 1100);
}

export interface CardButton { label: string; main?: boolean; run: () => void }

/** One card for every menu: title, text, buttons. Text is set as text, never as HTML. */
export function card(o: { title: string; warn?: string; text?: string; small?: string; stars?: number; nums?: [string, string][]; busy?: boolean; buttons?: CardButton[] } | null) {
  $('panel').hidden = !o;
  const c = $('card');
  c.replaceChildren();
  if (!o) return;
  const add = (tag: string, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; e.textContent = text; c.append(e); return e; };
  add('h1', '', o.title);
  if (o.stars !== undefined) {
    const s = add('div', 'stars');
    for (let i = 0; i < 3; i++) { const e = document.createElement('i'); e.textContent = '⭐'; if (i < o.stars) e.className = 'on'; s.append(e); }
  }
  if (o.busy) add('div', 'spin');
  if (o.text) add('p', '', o.text);
  if (o.warn) add('div', 'warn', o.warn);
  if (o.nums) {
    const n = add('div', 'nums');
    for (const [label, value] of o.nums) { const d = document.createElement('div'), b = document.createElement('b'); b.textContent = value; d.append(b, label); n.append(d); }
  }
  if (o.buttons) {
    const s = add('div', 'stack');
    for (const b of o.buttons) { const e = document.createElement('button'); e.textContent = b.label; if (b.main) e.className = 'main'; e.onclick = b.run; s.append(e); }
    if (matchMedia('(hover: hover)').matches) (s.firstElementChild as HTMLElement | null)?.focus({ preventScroll: true });
  }
  if (o.small) add('div', 'small', o.small);
}
