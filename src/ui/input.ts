import { formatCp, splitGraphemes } from '../parse-input.ts';
import type { Seq } from '../types.ts';
import { count } from './support.ts';
import { h, seqLink } from './dom.ts';
import { glyph, isInColor } from './glyph.ts';

const EXAMPLES: { hash: string; label: string }[] = [
  { hash: '#00E9', label: 'é' },
  { hash: '#1F469-1F3FD-200D-1F680', label: '👩🏽‍🚀' },
  { hash: '#4E2D', label: '中' },
  { hash: '#200B', label: 'U+200B' },
  { hash: '#q=a%20U%2B00AD%20a', label: 'a U+00AD a' },
  { hash: '#q=snowman', label: 'snowman' },
];

interface Message {
  error?: string;
  note?: string;
  suggestion?: Seq;
}

export function renderMessage(container: HTMLElement, { error, note, suggestion }: Message = {}) {
  container.replaceChildren(
    ...(error ? [h('p', { class: 'error' }, error)] : []),
    ...(note ? [h('p', { class: 'note' }, note)] : []),
    ...(suggestion ? [h('p', {}, seqLink(suggestion, {}, `Did you mean ${suggestion.map(formatCp).join(' ')}?`))] : []),
  );
}

export function renderStart(container: HTMLElement, visible: boolean) {
  if (!visible) return container.replaceChildren();
  container.replaceChildren(
    h('p', {}, 'See what any character is, and which fonts can show it instead of an empty box.'),
    h('ul', { class: 'examples', 'aria-label': 'Examples' }, ...EXAMPLES.map((e) => h('li', {}, h('a', { href: e.hash }, e.label)))),
  );
}

export function renderRow(container: HTMLElement, seqs: Seq[], truncated: boolean) {
  if (!seqs.length) return container.replaceChildren();
  const items = seqs.map((seq) => h('li', {}, seqLink(seq, { 'aria-label': seq.map(formatCp).join(' ') }, glyph(seq))));
  container.replaceChildren(
    h('h2', {}, 'Characters you entered'),
    h('ul', { class: 'chars' }, ...items),
    truncated ? h('p', { class: 'note' }, `Showing the first ${count(seqs.length, 'character', 'characters')}.`) : '',
  );
}

/** A text box has one text color, so it changes only when every character in it is an emoji drawn in color. */
export function colorInput(input: HTMLInputElement) {
  const { seqs, truncated } = splitGraphemes(input.value.replace(/\s/g, ''), 200);
  input.classList.toggle('in-color', !truncated && seqs.length > 0 && seqs.every(isInColor));
}

/** Highlights one character of the row, or none for -1. The row itself stays, along with its scroll position. */
export function markCurrent(container: HTMLElement, position: number) {
  container.querySelectorAll('.chars a').forEach((a, i) => {
    if (i === position) a.setAttribute('aria-current', 'true');
    else a.removeAttribute('aria-current');
  });
}
