import { formatCp } from '../parse-input.ts';
import type { SearchHit } from '../types.ts';
import { count } from './support.ts';
import { failure, h, pagedList, seqLink } from './dom.ts';
import { glyph } from './glyph.ts';

export type SearchView =
  | { state: 'none' }
  | { state: 'loading' }
  | { state: 'failed'; message: string; retry: () => void }
  | { state: 'done'; query: string; hits: SearchHit[] };

export function renderSearch(container: HTMLElement, view: SearchView) {
  if (view.state === 'none') return container.replaceChildren();
  if (view.state === 'loading') return container.replaceChildren(h('p', { class: 'note', role: 'status' }, 'Searching names…'));
  if (view.state === 'failed') return container.replaceChildren(failure(view.message, view.retry));
  const { hits, query } = view;
  if (!hits.length) return container.replaceChildren(h('p', { role: 'status' }, `No characters named "${query}".`));
  container.replaceChildren(
    h('h2', {}, `Characters named "${query}"`),
    h('p', { class: 'note', role: 'status' }, `${count(hits.length, 'character', 'characters')} found.`),
    ...pagedList('hits', hits, (hit) =>
      h('li', {}, seqLink(hit.seq, {}, glyph(hit.seq, true), h('span', { class: 'hit-name' }, hit.name), h('code', {}, hit.seq.map(formatCp).join(' '))))),
  );
}
