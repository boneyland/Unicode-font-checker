import { expect, test } from 'vitest';
import { encodings } from '../../src/encodings.ts';

const values = (seq: number[]) => encodings(seq).map((e) => e.value);

test('labels are in a fixed order', () => {
  expect(encodings([0x41]).map((e) => e.label)).toEqual(['UTF-8', 'UTF-16', 'HTML', 'CSS', 'JavaScript', 'Python']);
});
test('an astral character', () => {
  expect(values([0x1f600])).toEqual(['F0 9F 98 80', 'D83D DE00', '&#x1F600;', '\\1F600 ', '\\u{1F600}', '\\U0001F600']);
});
test('a character in the basic plane', () => {
  expect(values([0xe9])).toEqual(['C3 A9', '00E9', '&#xE9;', '\\E9 ', '\\u00E9', '\\u00E9']);
});
test('a lone surrogate has no UTF-8 or HTML form', () => {
  expect(values([0xd83d])).toEqual(['Not encodable', 'D83D', 'Not encodable', 'Not encodable', '\\uD83D', '\\uD83D']);
});
test('a sequence joins its parts', () => {
  expect(values([0x65, 0x301])).toEqual(['65 CC 81', '0065 0301', '&#x65;&#x301;', '\\65 \\301 ', '\\u0065\\u0301', '\\u0065\\u0301']);
});
test('NUL cannot be written as an HTML or CSS escape', () => {
  expect(values([0])).toEqual(['00', '0000', 'Not encodable', 'Not encodable', '\\u0000', '\\u0000']);
});
test('U+0080 to U+009F: only five survive as an HTML escape, and all work in CSS', () => {
  const range = Array.from({ length: 32 }, (_, i) => 0x80 + i);
  const html = (cp: number) => encodings([cp]).find((e) => e.label === 'HTML')!.value;
  expect(range.filter((cp) => html(cp) !== 'Not encodable')).toEqual([0x81, 0x8d, 0x8f, 0x90, 0x9d]);
  expect(html(0x81)).toBe('&#x81;');
  expect(html(0xa0)).toBe('&#xA0;');
  expect(values([0x41, 0x80])[2]).toBe('Not encodable');
  expect(values([0x80])[3]).toBe('\\80 ');
});
