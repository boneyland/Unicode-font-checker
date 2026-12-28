import { publicFontsFor } from '../font-index.ts';
import { seqToString } from '../parse-input.ts';
import { hasOwnColors } from '../preview.ts';
import type { PublicFont, Seq } from '../types.ts';
import { h, hexBox } from './dom.ts';

/** U+1680, the Ogham space mark, is the one space that most fonts draw: as a line. */
const HAS_NO_SHAPE = /^(?!\u1680)[\p{Default_Ignorable_Code_Point}\p{Cc}\p{Cs}\p{Co}\p{Z}]$/u;
const UNASSIGNED = /^\p{Cn}$/u;
const MARK = /^\p{M}$/u;
const EMOJI = /[\p{Extended_Pictographic}\p{Regional_Indicator}\ufe0f]/u;

/** Whether the browser draws an emoji in the colors of a color font. */
export const isInColor = (seq: Seq) =>
  EMOJI.test(seqToString(seq)) && hasOwnColors(getComputedStyle(document.body).fontFamily, seq);

/**
 * Names the fonts that have a character, for those that are installed. Firefox doesn't look through the installed fonts
 * for a character newer than its own version of Unicode, so it would draw a box.
 */
async function nameFonts(el: HTMLElement, seq: Seq) {
  const fonts = (await publicFontsFor(seq)).map((m) => m.font);
  // Bitmap fonts go last: an older Unifont has a box with the code point for each character that it lacks.
  const isBitmap = (font: PublicFont) => Number(font.category === 'Bitmap');
  const names = fonts.sort((a, b) => isBitmap(a) - isBitmap(b)).map((f) => JSON.stringify(f.family.replace(/^GNU /, '')));
  if (names.length) el.style.fontFamily = ['var(--ui)', ...names].join(', ');
}

/**
 * The character, or its code point in a box when there is nothing to see. Browsers can be a version of Unicode behind
 * our data, so say whether the character is assigned where that is known.
 */
export function glyph(seq: Seq, assigned?: boolean): HTMLElement {
  const text = seqToString(seq);
  const isNew = seq.length === 1 && UNASSIGNED.test(text);
  if (seq.length === 1 && (HAS_NO_SHAPE.test(text) || !(assigned ?? !isNew))) return hexBox(seq[0]!);
  const el = h('span', { class: isInColor(seq) ? 'glyph in-color' : 'glyph', dir: 'auto' }, seq.length === 1 && MARK.test(text) ? `\u25cc${text}` : text);
  // Without the font index, the browser's own choice stays.
  if (isNew) nameFonts(el, seq).catch(() => {});
  return el;
}

export const isInvisible = (seq: Seq) =>
  seq.length === 1 && /^(?!\u1680)[\p{Default_Ignorable_Code_Point}\p{Z}]$/u.test(seqToString(seq));
