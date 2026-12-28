import { OUTDATED } from '../data.ts';
import { formatCp } from '../parse-input.ts';
import type { Seq } from '../types.ts';
import { writeHash } from '../url-state.ts';

type Child = Node | string | null | undefined | false;
type Props = Record<string, string | boolean | ((e: Event) => void) | undefined>;

/** Creates an element. Text always goes in as text, never as markup. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (typeof value === 'function') el.addEventListener(key.slice(2), value);
    else if (value === true) el.setAttribute(key, '');
    else if (typeof value === 'string') el.setAttribute(key, value);
  }
  el.append(...children.filter((c): c is Node | string => Boolean(c)));
  return el;
}

/** The box a missing glyph usually shows as, with its code point inside. */
export function hexBox(cp: number): HTMLElement {
  const hex = cp.toString(16).toUpperCase().padStart(cp > 0xffff ? 6 : 4, '0');
  const half = hex.length / 2;
  return h('span', { class: 'hexbox', role: 'img', 'aria-label': formatCp(cp) }, h('span', {}, hex.slice(0, half)), h('span', {}, hex.slice(half)));
}

export const seqLink = (seq: Seq, props: Props, ...children: Child[]) => h('a', { href: writeHash({ seq }), ...props }, ...children);

/** A failure with a way out: trying again, or a reload when this page is older than its files. */
export function failure(message: string, retry: () => void): HTMLElement {
  const [label, act] = message === OUTDATED ? ['Reload', () => location.reload()] as const : ['Try again', retry] as const;
  return h('div', { class: 'failure', role: 'alert' },
    h('p', {}, message.endsWith('.') ? message : `${message}. Check your connection.`),
    h('button', { type: 'button', onclick: act }, label));
}

const PAGE = 50;

/** A list that shows its items a page at a time, with a button for more. */
export function pagedList<T>(className: string, items: T[], make: (item: T) => HTMLElement): HTMLElement[] {
  const list = h('ul', { class: className });
  const more = h('button', { type: 'button', onclick: () => add() });
  let shown = 0;
  function add() {
    list.append(...items.slice(shown, shown + PAGE).map(make));
    shown = Math.min(shown + PAGE, items.length);
    more.textContent = `Show ${Math.min(PAGE, items.length - shown)} more`;
    more.hidden = shown === items.length;
  }
  add();
  return [list, more];
}
