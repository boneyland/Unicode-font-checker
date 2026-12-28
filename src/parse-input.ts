import type { ParseResult, Seq } from './types.ts';

export const MAX_CODE_POINT = 0x10ffff;
const MAX_ITEMS = 200;
const MAX_QUERY_LENGTH = 100;

// \U with a capital and eight digits is Python's. Any other escape may be in either case.
// U+ and 0x followed by more than eight digits is something else, such as a hash.
const ESCAPE = /(?:[Uu]\+|0[xX])([\da-fA-F]{1,8})(?![\da-fA-F])|\\[uU]\{([\da-fA-F]{1,8})\}|\\U([\da-fA-F]{8})|\\[uU]([\da-fA-F]{4})|&#[xX]([\da-fA-F]{1,8});|&#(\d{1,10});/g;
const TOUCHES_WORD = /^[A-Za-z\d][Uu0]/;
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

function trimSpaces(text: string): string {
  // Loops rather than a regular expression, which is very slow on long runs of whitespace inside the text.
  const isSpace = (i: number) => ' \t\r\n'.includes(text[i]!);
  let start = 0;
  let end = text.length;
  while (start < end && isSpace(start)) start++;
  while (end > start && isSpace(end - 1)) end--;
  return text.slice(start, end);
}

/**
 * Reads the escapes in text, such as U+0041 or \u0041, and keeps the characters around them. Null if there are none.
 * Spaces that touch an escape only show where it ends, so they are dropped.
 */
function readEscapes(text: string): number[] | null {
  const parts: { cp: number; before: string }[] = [];
  let end = 0;
  for (const m of text.matchAll(ESCAPE)) {
    // The end of a word can look like an escape, as in "menu+add" and "100x20".
    if (m.index > end && TOUCHES_WORD.test(text.slice(m.index - 1, m.index + 1))) continue;
    const hex = m.slice(1, 6).find((digits) => digits !== undefined);
    parts.push({ cp: hex === undefined ? parseInt(m[6]!, 10) : parseInt(hex, 16), before: text.slice(end, m.index) });
    end = m.index + m[0].length;
  }
  if (!parts.length) return null;
  const after = text.slice(end);
  // Among escapes alone, any kind of space is a separator. Among other text, it may be a character to look up.
  const alone = !/\S/.test(after) && parts.every(({ before }) => !/\S/.test(before));
  if (alone) return parts.map(({ cp }) => cp);
  return [...parts.flatMap(({ cp, before }) => [...stringToSeq(trimSpaces(before)), cp]), ...stringToSeq(trimSpaces(after))];
}

function codepoints(cps: number[]): ParseResult {
  const bad = cps.find((cp) => cp > MAX_CODE_POINT);
  if (bad !== undefined) {
    return { kind: 'error', message: `${formatCp(bad)} is out of range. The highest code point is U+10FFFF.` };
  }
  return { kind: 'codepoints', ...splitGraphemes(seqToString(cps), MAX_ITEMS) };
}

function trimInput(text: string): string {
  return trimSpaces(text) || text.replace(/[\r\n]/g, '') || text;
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
