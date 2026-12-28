import type { Seq } from './types.ts';
import { seqToString } from './parse-input.ts';

const NOT_ENCODABLE = 'Not encodable';
const hex = (n: number, width = 0) => n.toString(16).toUpperCase().padStart(width, '0');
const isSurrogate = (cp: number) => cp >= 0xd800 && cp <= 0xdfff;

/**
 * Browsers read an HTML escape for U+0080 to U+009F as the Windows-1252 character with that byte, so &#x80; is a euro
 * sign. These five have no such character and are left alone.
 */
const UNCHANGED = [0x81, 0x8d, 0x8f, 0x90, 0x9d];
const changesInHtml = (cp: number) => cp >= 0x80 && cp <= 0x9f && !UNCHANGED.includes(cp);

export function encodings(seq: Seq): { label: string; value: string }[] {
  const text = seqToString(seq);
  const encodable = !seq.some(isSurrogate);
  const markup = encodable && !seq.includes(0); // HTML and CSS turn an escaped NUL into U+FFFD
  const join = (f: (cp: number) => string, sep = '') => seq.map(f).join(sep);
  const units = Array.from({ length: text.length }, (_, i) => hex(text.charCodeAt(i), 4));
  return [
    { label: 'UTF-8', value: encodable ? Array.from(new TextEncoder().encode(text), (b) => hex(b, 2)).join(' ') : NOT_ENCODABLE },
    { label: 'UTF-16', value: units.join(' ') },
    { label: 'HTML', value: markup && !seq.some(changesInHtml) ? join((cp) => `&#x${hex(cp)};`) : NOT_ENCODABLE },
    { label: 'CSS', value: markup ? join((cp) => `\\${hex(cp)} `) : NOT_ENCODABLE },
    { label: 'JavaScript', value: join((cp) => (cp > 0xffff ? `\\u{${hex(cp)}}` : `\\u${hex(cp, 4)}`)) },
    { label: 'Python', value: join((cp) => (cp > 0xffff ? `\\U${hex(cp, 8)}` : `\\u${hex(cp, 4)}`)) },
  ];
}
