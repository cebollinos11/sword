/** A tiny element builder for the menus: `h('button', 'cls', 'text')`, with optional attributes and children. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  text?: string | null,
  ...children: (Node | string | null | undefined | false)[]
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text) e.textContent = text;
  for (const c of children) if (c) e.append(c);
  if (e instanceof HTMLButtonElement) e.type = 'button';
  return e;
}

/** An icon of `icons.ts` (an inline SVG string) in a span of its own. */
export function iconSpan(className: string, svg: string): HTMLSpanElement {
  const e = h('span', className);
  e.innerHTML = svg;
  return e;
}

/** A button that runs `onClick`. */
export function button(className: string, text: string, onClick: () => void): HTMLButtonElement {
  const b = h('button', className, text);
  b.addEventListener('click', onClick);
  return b;
}

/** A `<select>` over `options` (value, label), calling `onPick` with the new value. */
export function select(label: string, options: readonly (readonly [string, string])[], value: string, onPick: (v: string) => void): HTMLSelectElement {
  const s = h('select');
  s.setAttribute('aria-label', label);
  for (const [v, text] of options) s.append(new Option(text, v, false, v === value));
  s.addEventListener('change', () => onPick(s.value));
  return s;
}

export const hex = (colour: number): string => `#${colour.toString(16).padStart(6, '0')}`;

/** A picture drawn by the thumbnail page (`#/thumbs`), under public/thumbs/. */
/** An Arena's thumbnail file name (no `:`): a Duel room's `room:<room>` is `room-<room>`. */
export const arenaThumbName = (arena: string): string => arena.replace(':', '-');

/** The folders of public/thumbs/: `heads` are the Bodies' faces, `bodies` the whole of them. */
export type ThumbFolder = 'arenas' | 'battlemaps' | 'bodies' | 'heads';

export function thumb(folder: ThumbFolder, name: string): string {
  return `${import.meta.env.BASE_URL}thumbs/${folder}/${name}.webp`;
}

/** An `<img>` of a thumbnail that removes itself if the picture is missing. */
export function thumbImage(className: string, folder: ThumbFolder, name: string, alt = ''): HTMLImageElement {
  const img = h('img', className);
  img.src = thumb(folder, name);
  img.alt = alt;
  img.decoding = 'async';
  img.draggable = false;
  img.addEventListener('error', () => img.remove());
  return img;
}
