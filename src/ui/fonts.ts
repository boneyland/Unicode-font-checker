import { plainStyle, type LocalFontSet } from '../local-fonts.ts';
import { seqToString } from '../parse-input.ts';
import { asText, drawsInColor, loadPreview, type PreviewTarget } from '../preview.ts';
import type { LocalMatch, PublicMatch, Seq, Support } from '../types.ts';
import { count, previewPieces, summary, supportLabel, type Subject } from './support.ts';
import { h, pagedList } from './dom.ts';
import { glyph } from './glyph.ts';

export type LocalView =
  | { state: 'unsupported' | 'denied' | 'failed' | 'idle' }
  | { state: 'scanning'; done: number; total: number }
  | { state: 'ready'; set: LocalFontSet; matches: LocalMatch[] | null; signal: AbortSignal };

const targets = new WeakMap<Element, { target: PreviewTarget; seq: Seq; pieces: Seq[]; color: boolean; onShown?: () => void }>();
const observer = new IntersectionObserver((entries) => {
  for (const { isIntersecting, target: el } of entries) {
    if (!isIntersecting) continue;
    observer.unobserve(el);
    void showPreview(el as HTMLElement);
    targets.get(el)!.onShown?.();
  }
}, { rootMargin: '200px' });

/** Shrinks text that is wider than its preview, such as U+FDFD, which is a whole phrase. */
function fit(el: HTMLElement) {
  const room = el.clientWidth * 0.92;
  const width = el.firstElementChild!.getBoundingClientRect().width;
  if (width <= room) return;
  el.style.fontSize = `${(parseFloat(getComputedStyle(el).fontSize) * room) / width}px`;
  // Firefox shows nothing for the widest glyphs, at any size, unless they are outlined. This outline is too thin to see.
  // Its screenshots don't have the problem, so they can't be used to check this.
  el.style.setProperty('-webkit-text-stroke', '0.01px currentcolor');
}

async function showPreview(el: HTMLElement) {
  const { target, seq, pieces, color } = targets.get(el)!;
  try {
    const family = await loadPreview(target, seq, pieces.length > 1);
    const wrong = (piece: Seq) => !color && drawsInColor(family, piece);
    // Firefox draws emoji with a skin tone in the system's color font unless the text asks for text style.
    const shown = pieces.map((piece) => (wrong(piece) ? asText(piece) : piece));
    if (shown.some(wrong)) throw new Error('Drawn by another font');
    el.style.fontFamily = family;
    el.replaceChildren(...shown.map((piece) => h('span', {}, seqToString(piece))));
    el.classList.toggle('split', pieces.length > 1);
    if (pieces.length === 1) fit(el);
    el.dataset.state = 'ready';
  } catch {
    el.textContent = 'preview unavailable';
    el.dataset.state = 'failed';
  }
}

type FindAlternates = () => Promise<string[]>;

/** One font. Its alternate shapes are found once the row is near the screen, if they aren't known yet. */
function fontRow(target: PreviewTarget, s: Subject, name: Node | string, support: Support, alternates: string[] | FindAlternates, color: boolean, facts: string[]): HTMLElement {
  const label = supportLabel(support, s);
  const preview = h('span', { class: 'preview', 'data-state': 'loading', dir: 'auto' });
  const shapes = h('span', { class: 'alternates', hidden: true });
  const list = (labels: string[]) => {
    if (!labels.length) return;
    // Some labels have commas of their own.
    shapes.replaceChildren('Alternate shapes of ', glyph(s.seq, s.assigned), `: ${labels.join('; ')}`);
    shapes.hidden = false;
  };
  const fail = (e: Error) => {
    if (e.name === 'AbortError') return; // Another character is shown.
    shapes.textContent = 'Alternate shapes could not be checked.';
    shapes.hidden = false;
  };
  const onShown = typeof alternates === 'function' ? () => void alternates().then(list, fail) : undefined;
  if (typeof alternates !== 'function') list(alternates);
  targets.set(preview, { target, seq: s.seq, pieces: previewPieces(s, support, color), color, onShown });
  observer.observe(preview);
  return h('li', {}, preview, h('div', { class: 'font-text' },
    h('span', { class: 'family' }, name),
    label && h('span', { class: `support ${support}` }, label),
    shapes,
    h('span', { class: 'font-facts' }, [...(color ? ['Color'] : []), ...facts].join(', '))));
}

export function renderNoFonts(container: HTMLElement) {
  container.replaceChildren(
    h('h2', {}, 'Fonts'),
    h('p', {}, 'This code point has no visible glyph, so there are no fonts to list.'),
  );
}

function localBody(s: Subject, view: LocalView, scan: () => void): (Node | string)[] {
  const say = (text: string) => h('p', { role: 'status' }, text);
  const button = (label: string) => h('button', { type: 'button', class: 'main', onclick: scan }, label);
  switch (view.state) {
    case 'unsupported':
      return [say("This browser can't list installed fonts. Most Chromium-based browsers on a computer can.")];
    case 'denied':
      return [
        say("Permission was denied, so installed fonts can't be listed."),
        h('p', { class: 'note' }, "To allow it, change the Fonts permission in this site's browser settings."),
        button('Check again'),
      ];
    case 'failed':
      return [say("The installed fonts couldn't be read."), button('Check again')];
    case 'idle':
      return [button('Check my fonts'), h('p', { class: 'note' }, 'Your fonts are read in this browser and never uploaded.')];
    case 'scanning':
      return [
        say('Reading your fonts…'),
        h('progress', { max: String(view.total || 1), value: String(view.done), 'aria-label': 'Fonts read' }),
      ];
    case 'ready': {
      const { matches, set, signal } = view;
      if (!matches) return [say('Checking your fonts…')];
      return [
        say(matches.length ? summary(matches, s, 'font family', 'font families') : 'None of your installed fonts have it.'),
        ...pagedList('fonts', matches, (m) =>
          fontRow(plainStyle(m.styles), s, m.family, m.support, () => set.alternates(m, s.seq, signal), m.color, [m.styles.map((f) => f.name).join(', ')])),
        set.skipped ? h('p', { class: 'note' }, `${count(set.skipped, 'font', 'fonts')} couldn't be read.`) : '',
        // Browsers list the installed fonts once, when they start.
        h('p', { class: 'note' }, 'Just installed a font? Restart your browser, then check again.'),
      ];
    }
  }
}

export function renderLocal(container: HTMLElement, s: Subject, view: LocalView, scan: () => void) {
  container.replaceChildren(h('h2', { id: 'local-title' }, 'Installed on this device'), ...localBody(s, view, scan));
}

export function renderPublicLoading(container: HTMLElement) {
  container.replaceChildren(h('h2', { id: 'public-title' }, 'Available to download'), h('p', { class: 'note' }, 'Looking up fonts…'));
}

export function renderPublic(container: HTMLElement, s: Subject, matches: PublicMatch[]) {
  const title = h('h2', { id: 'public-title' }, 'Available to download');
  if (!matches.length) {
    container.replaceChildren(title, h('p', {}, 'No font in this index has it. The index covers Google Fonts, GNU Unifont, DejaVu Sans, Jigmo and Plangothic.'));
    return;
  }
  const RANK: Record<Support, number> = { single: 0, unchecked: 1, pieces: 1, base: 2 };
  const ordered = matches.toSorted((a, b) => RANK[a.support] - RANK[b.support]);
  const categories = [...new Set(matches.map((m) => m.font.category))].sort();
  const name = h('input', { type: 'search', id: 'font-name', oninput: () => update() });
  const category = h('select', { id: 'font-category', onchange: () => update() },
    h('option', { value: '' }, 'All'), ...categories.map((c) => h('option', { value: c }, c)));
  const status = h('p', { role: 'status' });
  const list = h('div');

  function update() {
    const wanted = name.value.trim().toLowerCase();
    const found = ordered.filter(({ font }) =>
      font.family.toLowerCase().includes(wanted) && (!category.value || font.category === category.value));
    status.textContent = found.length ? summary(found, s, 'font', 'fonts') : 'No fonts match this filter.';
    list.replaceChildren(...pagedList('fonts', found, (m) => fontRow(
      m.font, s, h('a', { href: m.font.url, target: '_blank', rel: 'noopener' }, m.font.family), m.support, m.alternates ?? [], m.font.color,
      [m.font.category, m.font.license],
    )));
  }

  update();
  container.replaceChildren(
    title,
    h('div', { class: 'filters' },
      h('div', {}, h('label', { for: 'font-name' }, 'Font name'), name),
      h('div', {}, h('label', { for: 'font-category' }, 'Category'), category)),
    status,
    matches.some((m) => !m.alternates) ? h('p', { class: 'note' }, 'Alternate shapes could not be loaded. Reload the page to try again.') : '',
    list,
    h('p', { class: 'note' }, 'Previews of Google Fonts load from Google, which can see those requests.'),
  );
}
