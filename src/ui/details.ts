import { CATEGORIES } from '../categories.ts';
import { displayName, specialStatus } from '../char-data.ts';
import { encodings } from '../encodings.ts';
import { formatCp, seqToString } from '../parse-input.ts';
import type { CharInfo, EmojiInfo, Seq } from '../types.ts';
import { h, seqLink } from './dom.ts';
import { glyph, isInvisible } from './glyph.ts';

const statusNote = (c: CharInfo): string | null => ({
  assigned: null,
  private: 'Private use. Its meaning and look depend entirely on the font or app that uses it.',
  surrogate: 'Half of a UTF-16 pair. It is never a character by itself.',
  noncharacter: 'Reserved for internal use. It will never be a character.',
  unassigned: `Not assigned to any character as of Unicode ${c.unicodeVersion}.`,
})[c.status];

type Row = [label: string, value: Node | string | null | undefined | false];

function facts(rows: Row[]): HTMLElement {
  return h('dl', { class: 'facts' }, ...rows.filter(([, value]) => value).map(([label, value]) =>
    h('div', {}, h('dt', {}, label), h('dd', {}, value))));
}

/** Links to characters that our data refers to. They are all assigned, except the noncharacter U+FFFE. */
function charLinks(cps: number[]): HTMLElement {
  return h('span', { class: 'links' }, ...cps.map((cp) => seqLink([cp], {}, glyph([cp], !specialStatus(cp)), h('code', {}, formatCp(cp)))));
}

function copyButton(label: string, value: string, idle = 'Copy'): HTMLElement {
  const button = h('button', { type: 'button', class: 'copy', 'aria-label': `Copy ${label}`, onclick: copy }, idle);
  const say = (text: string, name = text) => {
    button.textContent = text;
    button.setAttribute('aria-label', name);
  };
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      say('Copied');
    } catch {
      say('Copy failed');
    }
    setTimeout(() => say(idle, `Copy ${label}`), 1500);
  }
  return button;
}

function encodingTable(seq: Seq): HTMLElement {
  return h('section', { 'aria-labelledby': 'encodings-title' },
    h('h3', { id: 'encodings-title' }, 'In code'),
    h('dl', { class: 'facts encodings' }, ...encodings(seq).map(({ label, value }) =>
      h('div', {}, h('dt', {}, label), h('dd', {}, h('code', {}, value), value !== 'Not encodable' && copyButton(label, value))))));
}

function charFacts(c: CharInfo): HTMLElement {
  const name = displayName(c);
  return facts([
    ['Also called', c.aliases.filter((a) => a !== name).join(', ')],
    ['Block', c.block],
    ['Script', c.status === 'assigned' && c.script],
    ['Category', c.status === 'noncharacter' ? 'Noncharacter' : `${CATEGORIES[c.category]} (${c.category})`],
    ['Added in', c.age && `Unicode ${c.age}`],
    ['Meaning', c.han?.definition],
    ['Mandarin', c.han?.mandarin],
    ['Cantonese', c.han?.cantonese],
    ['Japanese', c.han?.japanese],
    ['Korean', c.han?.korean],
    ['Uppercase', c.upper && charLinks(c.upper)],
    ['Lowercase', c.lower && charLinks(c.lower)],
    ['Titlecase', c.title && c.title.join() !== c.upper?.join() && charLinks(c.title)],
    [c.decomposition?.type === 'canonical' ? 'Made of' : 'Compatible with', c.decomposition && charLinks(c.decomposition.to)],
    ['Notes', c.notes.length > 0 && h('ul', {}, ...c.notes.map((n) => h('li', {}, n)))],
    ['Related', c.related.length > 0 && charLinks(c.related)],
  ]);
}

function emojiFacts(e: EmojiInfo, single: boolean): HTMLElement {
  return facts([
    ['Emoji name', single && e.name],
    ['Emoji group', `${e.group}, ${e.subgroup.replaceAll('-', ' ')}`],
    ['Emoji version', e.version],
    ['Keywords', e.keywords.join(', ')],
  ]);
}

function partsList(chars: CharInfo[]): HTMLElement {
  return h('section', { 'aria-labelledby': 'parts-title' },
    h('h3', { id: 'parts-title' }, 'Its parts'),
    h('ol', { class: 'hits' }, ...chars.map((c) =>
      h('li', {}, seqLink([c.cp], {}, glyph([c.cp], c.status === 'assigned'), h('span', { class: 'hit-name' }, displayName(c)), h('code', {}, formatCp(c.cp)))))));
}

export function renderDetails(container: HTMLElement, seq: Seq, chars: CharInfo[], emoji: EmojiInfo | null) {
  const single = chars.length === 1 ? chars[0]! : null;
  const title = single ? displayName(single) : emoji?.name ?? `Sequence of ${chars.length} code points`;
  const note = single && (statusNote(single) ?? (isInvisible(seq) ? 'This character is invisible.' : null));
  const codePoints = seq.map(formatCp).join(' ');
  const whole = single ? 'character' : 'sequence';
  container.replaceChildren(
    h('div', { class: 'stage' }, glyph(seq, single ? single.status === 'assigned' : undefined), h('i', { class: 'baseline', 'aria-hidden': 'true' })),
    h('h2', { tabindex: '-1' }, title),
    h('p', { class: 'code-points' },
      h('code', {}, codePoints),
      copyButton(single ? 'code point' : 'code points', codePoints),
      single?.status !== 'surrogate' && copyButton(whole, seqToString(seq), `Copy ${whole}`)),
    note ? h('p', { class: 'note' }, note) : '',
    single ? charFacts(single) : '',
    emoji ? emojiFacts(emoji, single !== null) : '',
    single ? '' : partsList(chars),
    encodingTable(seq),
  );
}
