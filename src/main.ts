import { loadChar, loadEmoji } from './char-data.ts';
import { publicFontsFor } from './font-index.ts';
import { localFontsSupported, scanLocalFonts, type LocalFontSet } from './local-fonts.ts';
import { formatCp, parseInput } from './parse-input.ts';
import { search } from './search-client.ts';
import type { SearchHit, Seq } from './types.ts';
import type { Subject } from './ui/support.ts';
import { renderDetails } from './ui/details.ts';
import { failure, h } from './ui/dom.ts';
import { renderLocal, renderNoFonts, renderPublic, renderPublicLoading, type LocalView } from './ui/fonts.ts';
import { colorInput, markCurrent, renderMessage, renderRow, renderStart } from './ui/input.ts';
import { renderSearch } from './ui/search-results.ts';
import { readHash, writeHash, type UrlState } from './url-state.ts';

const MAX_PARTS = 64;
const el = (id: string) => document.getElementById(id)!;
const input = el('input') as HTMLInputElement;

/** What the box holds, split into characters. */
let entered: Seq[] = [];
let truncated = false;
/** Which of them is shown. The same character can be there twice. */
let position = -1;

/** The latest search and lookup. A slow answer to an earlier one is dropped. */
let hits: Promise<SearchHit[]> | null = null;
let lookup = 0;

/** Whether the current history entry came from typing, so that more typing replaces it. */
let typing = false;

let subject: Subject | null = null;
/** Ends the check of installed fonts for a character that is no longer shown. */
let localCheck = new AbortController();
let localFonts: LocalFontSet | null = null;
let localState: LocalView = { state: localFontsSupported() ? 'idle' : 'unsupported' };

function runSearch(query: string | undefined) {
  hits = null;
  if (query === undefined) {
    renderSearch(el('results'), { state: 'none' });
    return;
  }
  renderSearch(el('results'), { state: 'loading' });
  const mine = (hits = search(query));
  mine.then(
    (found) => {
      if (hits === mine) renderSearch(el('results'), { state: 'done', query, hits: found });
    },
    (e: Error) => {
      if (hits === mine) renderSearch(el('results'), { state: 'failed', message: e.message, retry: () => runSearch(query) });
    },
  );
}

async function showLocal(s: Subject, container: HTMLElement) {
  const draw = (view: LocalView) => {
    if (subject === s) renderLocal(container, s, view, scan);
  };
  if (!localFonts) {
    draw(localState);
    return;
  }
  localCheck.abort();
  const { signal } = (localCheck = new AbortController());
  draw({ state: 'ready', set: localFonts, matches: null, signal });
  try {
    draw({ state: 'ready', set: localFonts, matches: await localFonts.match(s.seq, signal), signal });
  } catch (e) {
    if (!signal.aborted) throw e;
  }
}

async function scan() {
  const redraw = () => {
    const container = document.getElementById('local');
    if (subject && container) void showLocal(subject, container);
  };
  let drawn = 0;
  localState = { state: 'scanning', done: 0, total: 0 };
  redraw();
  try {
    localFonts = await scanLocalFonts((done, total) => {
      localState = { state: 'scanning', done, total };
      if (performance.now() - drawn < 100) return;
      drawn = performance.now();
      redraw();
    });
  } catch (e) {
    localState = { state: (e as Error).message === 'permission-denied' ? 'denied' : 'failed' };
  }
  redraw();
}

async function showPublic(s: Subject, container: HTMLElement) {
  renderPublicLoading(container);
  try {
    const matches = await publicFontsFor(s.seq);
    if (subject === s) renderPublic(container, s, matches);
  } catch (e) {
    if (subject === s) container.replaceChildren(failure((e as Error).message, () => void showPublic(s, container)));
  }
}

/** Shows one character or sequence, or clears the page when there is none. */
async function select(seq: Seq | null, focus = false) {
  const mine = ++lookup;
  const details = el('details');
  const fonts = el('fonts');
  subject = null;
  localCheck.abort();
  markCurrent(el('row'), position);
  fonts.replaceChildren();
  if (!seq) {
    details.replaceChildren();
    return;
  }
  try {
    const [chars, emoji] = await Promise.all([Promise.all(seq.map(loadChar)), loadEmoji(seq)]);
    if (mine !== lookup) return;
    renderDetails(details, seq, chars, emoji);
    if (focus) details.querySelector('h2')!.focus();

    const only = chars.length === 1 ? chars[0]! : null;
    if (only && (only.category === 'Cc' || !['assigned', 'private'].includes(only.status))) {
      renderNoFonts(fonts);
      return;
    }
    subject = { seq, isEmoji: emoji !== null, ...(only && { assigned: only.status === 'assigned' }) };
    const local = h('section', { id: 'local', 'aria-labelledby': 'local-title' });
    const online = h('section', { 'aria-labelledby': 'public-title' });
    fonts.replaceChildren(local, online);
    void showLocal(subject, local);
    void showPublic(subject, online);
  } catch (e) {
    if (mine === lookup) details.replaceChildren(failure((e as Error).message, () => void select(seq)));
  }
}

const showRow = () => renderRow(el('row'), entered.length > 1 || truncated ? entered : [], truncated);

/** Reads the box and shows what is in it. Returns the state the address should hold. */
function lookUp(text: string): UrlState | null {
  colorInput(input);
  const result = parseInput(text);
  const literal = result.kind === 'literal' ? result : null;
  const { seqs, truncated: cut } = 'seqs' in result ? result : { seqs: [], truncated: false };
  entered = seqs.map((s) => s.slice(0, MAX_PARTS));
  truncated = cut;
  showRow();
  const long = seqs.some((s) => s.length > MAX_PARTS);
  renderMessage(el('message'), {
    error: result.kind === 'error' ? result.message : undefined,
    note: long ? `A character here is too long, so only its first ${MAX_PARTS} code points are shown.` : undefined,
    suggestion: literal?.suggestion,
  });
  renderStart(el('start'), result.kind === 'empty');
  runSearch(literal?.query);
  // Words are more likely a search, so wait for a choice.
  const first = literal?.query ? null : entered[0] ?? null;
  position = first ? 0 : -1;
  void select(first);
  if (literal?.query) return { query: literal.query };
  return first && { seq: first };
}

function onHashChange() {
  typing = false;
  const state = readHash(location.hash);
  if (state && 'seq' in state) {
    const seq = state.seq.slice(0, MAX_PARTS);
    const isHere = (s: Seq | undefined) => s?.join() === seq.join();
    if (!isHere(entered[position])) position = entered.findIndex(isHere);
    if (position === -1) {
      input.value = seq.map(formatCp).join(' ');
      colorInput(input);
      entered = [seq];
      position = 0;
      truncated = false;
      showRow();
      renderMessage(el('message'));
      renderStart(el('start'), false);
      runSearch(undefined);
    }
    void select(seq, true);
    return;
  }
  input.value = state && 'query' in state ? state.query : '';
  lookUp(input.value);
  if (state && 'error' in state) renderMessage(el('message'), { error: state.error });
}

input.addEventListener('input', (e) => {
  const state = lookUp(input.value);
  const url = state ? writeHash(state) : location.pathname + location.search;
  const pasted = ['insertFromPaste', 'insertFromDrop'].includes((e as InputEvent).inputType);
  if (new URL(url, location.href).href !== location.href) {
    if (typing && !pasted) history.replaceState(null, '', url);
    else history.pushState(null, '', url);
    typing = true;
  }
  if (pasted) typing = false;
});

// A repeated character has the same address, so the link alone doesn't say which one was clicked.
el('row').addEventListener('click', (e) => {
  const link = (e.target as Element).closest('a');
  if (!link || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
  position = [...el('row').querySelectorAll('.chars a')].indexOf(link);
  markCurrent(el('row'), position);
});

input.addEventListener('keydown', async (e) => {
  if (e.key !== 'Enter' || e.isComposing || !hits) return;
  const mine = hits;
  const [first] = await mine.catch(() => []);
  if (first && hits === mine) location.hash = writeHash({ seq: first.seq });
});

window.addEventListener('hashchange', onHashChange);
onHashChange();
