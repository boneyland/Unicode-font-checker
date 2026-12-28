import type { ParseResult, Seq } from './types.ts';

export const MAX_CODE_POINT = 0x10ffff;
const MAX_ITEMS = 200;
const MAX_QUERY_LENGTH = 100;

// \U with a capital and eight digits is Python's. Any other escape may be in either case.
const ESCAPE = /[Uu]\+([\da-fA-F]{1,8})|0[xX]([\da-fA-F]{1,8})|\\[uU]\{([\da-fA-F]{1,8})\}|\\U([\da-fA-F]{8})|\\[uU]([\da-fA-F]{4})|&#[xX]([\da-fA-F]{1,8});|&#(\d{1,10});/y;
const BARE_HEX = /^[0-9a-f]{4,6}$/i;

export function formatCp(cp: number): string {
  return `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`;
}

export function seqToString(seq: Seq): string {
  return seq.map((cp) => String.fromCodePoint(cp)).join('');
}

export function stringToSeq(text: string): Seq {
  return Array.from(text, (ch) => ch.codePointAt(0)!);
}

const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });

/** Splits text into user-perceived characters, stopping at the limit. */
export function splitGraphemes(text: string, limit: number): { seqs: Seq[]; truncated: boolean } {
  const seqs: Seq[] = [];
  // No grapheme here needs more than this, and segmenting a huge string is slow to start.
  const head = text.slice(0, limit * 64);
  for (const { segment } of segmenter.segment(head)) {
    if (seqs.length === limit) return { seqs, truncated: true };
    seqs.push(stringToSeq(segment));
  }
  return { seqs, truncated: head.length < text.length };
}

/** Reads text made only of escapes such as U+0041 or \u0041. Null if anything else is present. */
function readEscapes(text: string): number[] | null {
  const cps: number[] = [];
  let pos = 0;
  while (pos < text.length) {
    if (/\s/.test(text[pos]!)) {
      pos++;
      continue;
    }
    ESCAPE.lastIndex = pos;
    const m = ESCAPE.exec(text);
    if (!m) return null;
    const hex = m.slice(1, 7).find((digits) => digits !== undefined);
    cps.push(hex === undefined ? parseInt(m[7]!, 10) : parseInt(hex, 16));
    pos = ESCAPE.lastIndex;
  }
  return cps.length ? cps : null;
}

function codepoints(cps: number[]): ParseResult {
  const bad = cps.find((cp) => cp > MAX_CODE_POINT);
  if (bad !== undefined) {
    return { kind: 'error', message: `${formatCp(bad)} is out of range. The highest code point is U+10FFFF.` };
  }
  return { kind: 'codepoints', ...splitGraphemes(seqToString(cps), MAX_ITEMS) };
}

function trimInput(text: string): string {
  // Loops rather than a regular expression, which is very slow on long runs of whitespace inside the text.
  const isSpace = (i: number) => ' \t\r\n'.includes(text[i]!);
  let start = 0;
  let end = text.length;
  while (start < end && isSpace(start)) start++;
  while (end > start && isSpace(end - 1)) end--;
  if (start < end) return text.slice(start, end);
  return text.replace(/[\r\n]/g, '') || text;
}

export function parseInput(raw: string): ParseResult {
  if (raw === '') return { kind: 'empty' };
  const text = trimInput(raw);

  const escapes = readEscapes(text);
  if (escapes) return codepoints(escapes);

  const tokens = text.length <= 2000 ? text.split(/\s+/) : [];
  const allHex = tokens.length > 0 && tokens.every((t) => BARE_HEX.test(t));
  const hexCps = allHex ? tokens.map((t) => parseInt(t, 16)) : [];
  if (allHex && tokens.some((t) => /[0-9]/.test(t) && /[a-f]/i.test(t))) return codepoints(hexCps);

  const result: ParseResult = { kind: 'literal', ...splitGraphemes(text, MAX_ITEMS) };
  if (text.length <= MAX_QUERY_LENGTH && /[A-Za-z]{2,}/.test(text)) result.query = text;
  if (allHex && hexCps.every((cp) => cp <= MAX_CODE_POINT)) result.suggestion = hexCps;
  return result;
}
