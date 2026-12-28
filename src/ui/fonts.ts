import { isSequence, isVariant, requiredParts } from '../font-index.ts';
import type { LocalFontSet } from '../local-fonts.ts';
import { seqToString } from '../parse-input.ts';
import { asText, drawsInColor, loadPreview, type PreviewTarget } from '../preview.ts';
import type { LocalMatch, PublicMatch, Seq, Support } from '../types.ts';
import { count, summary, type Subject } from './counts.ts';
import { h, pagedList } from './dom.ts';

export type LocalView =
  | { state: 'unsupported' | 'denied' | 'failed' | 'idle' }
  | { state: 'scanning'; done: number; total: number }
  | { state: 'ready'; set: LocalFontSet; matches: LocalMatch[] | null };

function supportLabel(support: Support, s: Subject): string | null {
  if (isVariant(s.seq)) return 'Has the base character. This variant was not checked.';
  if (!isSequence(s.seq)) return null;
  if (support === 'single') return 'Draws it as one image';
  // Scripts such as Devanagari are drawn correctly with several glyphs, so this is only a shortfall for emoji.
  if (!s.isEmoji) return 'Has all the characters';
  return support === 'pieces' ? 'Has the pieces only' : 'Has the pieces. Could not check if it combines them.';
}

/** The text a preview shows. Emoji that the font has but doesn't combine are shown as separate pieces. */
function previewPieces(s: Subject, support: Support, color: boolean): Seq[] {
  const parts = requiredParts(s.seq);
  if (!isSequence(s.seq)) return [parts];
  if (s.isEmoji && support === 'pieces') return parts.map((cp) => [cp]);
  // U+FE0F asks for a color emoji, which would send the browser to another font.
  return [color ? s.seq : s.seq.filter((cp) => cp !== 0xfe0f)];
}

const targets = new WeakMap<Element, { target: PreviewTarget; seq: Seq; pieces: Seq[]; color: boolean }>();
const observer = new IntersectionObserver((entries) => {
  for (const { isIntersecting, target: el } of entries) {
    if (!isIntersecting) continue;
    observer.unobserve(el);
    void showPreview(el as HTMLElement);
  }
}, { rootMargin: '200px' });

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
    el.dataset.state = 'ready';
  } catch {
    el.textContent = 'preview unavailable';
    el.dataset.state = 'failed';
  }
}

function fontRow(target: PreviewTarget, s: Subject, name: Node | string, support: Support, color: boolean, facts: string[]): HTMLElement {
  const label = supportLabel(support, s);
  const preview = h('span', { class: 'preview', 'data-state': 'loading', dir: 'auto' });
  targets.set(preview, { target, seq: s.seq, pieces: previewPieces(s, support, color), color });
  observer.observe(preview);
  return h('li', {}, preview, h('div', { class: 'font-text' },
    h('span', { class: 'family' }, name),
    label && h('span', { class: `support ${support}` }, label),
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
      return [say("This browser can't list installed fonts. Use Chrome or Edge on a computer.")];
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
      const { matches, set } = view;
      if (!matches) return [say('Checking your fonts…')];
      const plain = (m: LocalMatch) => m.styles.find((f) => /^(regular|book|roman|normal)$/i.test(f.name)) ?? m.styles[0]!;
      return [
        say(matches.length ? summary(matches, s, 'font family', 'font families') : 'None of your installed fonts have it.'),
        ...pagedList('fonts', matches, (m) =>
          fontRow(plain(m), s, m.family, m.support, m.color, [m.styles.map((f) => f.name).join(', ')])),
        set.skipped ? h('p', { class: 'note' }, `${count(set.skipped, 'font', 'fonts')} couldn't be read.`) : '',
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
    container.replaceChildren(title, h('p', {}, 'No font in this index has it. The index covers Google Fonts, GNU Unifont and DejaVu Sans.'));
    return;
  }
  const ordered = [...matches.filter((m) => m.support === 'single'), ...matches.filter((m) => m.support !== 'single')];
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
    list.replaceChildren(...pagedList('fonts', found, ({ font, support }) => fontRow(
      font, s, h('a', { href: font.url, target: '_blank', rel: 'noopener' }, font.family), support, font.color,
      [font.category, font.license],
    )));
  }

  update();
  container.replaceChildren(
    title,
    h('div', { class: 'filters' },
      h('div', {}, h('label', { for: 'font-name' }, 'Font name'), name),
      h('div', {}, h('label', { for: 'font-category' }, 'Category'), category)),
    status,
    list,
    h('p', { class: 'note' }, 'Previews of Google Fonts load from Google, which can see those requests.'),
  );
}
