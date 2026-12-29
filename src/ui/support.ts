import { isSequence, isVariant, requiredParts } from '../font-index.ts';
import type { Seq, Support } from '../types.ts';

export interface Subject {
  seq: Seq;
  isEmoji: boolean;
  /** Whether Unicode has assigned the character. Unknown for a sequence. */
  assigned?: boolean;
}

export const count = (n: number, one: string, many: string) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;

export function supportLabel(support: Support, s: Subject): string | null {
  if (isVariant(s.seq)) {
    if (support === 'single') return 'Has this variant';
    if (support === 'base') return 'Has the base character, but not this variant';
    return 'Has the base character. This variant was not checked.';
  }
  if (!isSequence(s.seq)) return null;
  if (support === 'single') return 'Draws it as one image';
  // Scripts such as Devanagari are drawn correctly with several glyphs, so this is only a shortfall for emoji.
  if (!s.isEmoji) return 'Has all the characters';
  return support === 'pieces' ? 'Has the pieces only' : 'Has the pieces. Could not check if it combines them.';
}

/** The text a preview shows. Emoji that the font has but doesn't combine are shown as separate pieces. */
export function previewPieces(s: Subject, support: Support, color: boolean): Seq[] {
  const parts = requiredParts(s.seq);
  if (isVariant(s.seq)) return [support === 'single' ? s.seq : parts];
  if (!isSequence(s.seq)) return [parts];
  if (s.isEmoji && support === 'pieces') return parts.map((cp) => [cp]);
  // U+FE0F asks for a color emoji, which would send the browser to another font.
  return [color ? s.seq : s.seq.filter((cp) => cp !== 0xfe0f)];
}

type Group = [support: Support, one: string, many: string];
const EMOJI_GROUPS: Group[] = [
  ['single', 'draws it as one image', 'draw it as one image'],
  ['pieces', 'has the pieces only', 'have the pieces only'],
  ['unchecked', 'could not be checked', 'could not be checked'],
];
const VARIANT_GROUPS: Group[] = [
  ['single', 'has this variant', 'have this variant'],
  ['base', 'has the base character only', 'have the base character only'],
  ['unchecked', 'was not checked for this variant', 'were not checked for this variant'],
];

/** How many fonts can render it. Those that fall short, or weren't checked, are counted apart. */
export function summary(matches: { support: Support }[], s: Subject, one: string, many: string): string {
  const variant = isVariant(s.seq);
  if (!variant && !(s.isEmoji && isSequence(s.seq))) return `${count(matches.length, one, many)} can render it.`;
  const groups = (variant ? VARIANT_GROUPS : EMOJI_GROUPS)
    .map(([support, does, do_]) => ({ support, does, do_, n: matches.filter((m) => m.support === support).length }))
    .filter(({ n }) => n > 0);
  if (variant && groups.length === 1 && groups[0]!.support === 'unchecked') {
    const { n, does, do_ } = groups[0]!;
    return `${count(n, one, many)} ${n === 1 ? 'has' : 'have'} the base character, but ${n === 1 ? does : do_}.`;
  }
  return groups.map(({ n, does, do_ }, i) =>
    `${i === 0 ? count(n, one, many) : n.toLocaleString('en')} ${n === 1 ? does : do_}.`).join(' ');
}
