import { seqToString } from '../parse-input.ts';
import type { Seq } from '../types.ts';
import { h, hexBox } from './dom.ts';

const HAS_NO_SHAPE = /^[\p{Default_Ignorable_Code_Point}\p{Cc}\p{Cs}\p{Cn}\p{Co}\p{Z}]$/u;
const MARK = /^\p{M}$/u;

/** The character, or its code point in a box when there is nothing to see. */
export function glyph(seq: Seq): HTMLElement {
  const text = seqToString(seq);
  if (seq.length === 1 && HAS_NO_SHAPE.test(text)) return hexBox(seq[0]!);
  return h('span', { class: 'glyph', dir: 'auto' }, seq.length === 1 && MARK.test(text) ? `\u25cc${text}` : text);
}

export const isInvisible = (seq: Seq) =>
  seq.length === 1 && /^[\p{Default_Ignorable_Code_Point}\p{Z}]$/u.test(seqToString(seq));
