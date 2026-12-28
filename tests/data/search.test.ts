import { readFile } from 'node:fs/promises';
import { expect, test } from 'vitest';
import { parseIndex, searchNames } from '../../src/name-search.ts';
import { source } from '../../scripts/sources.ts';
import { parseNames } from '../../scripts/ucd-parse.ts';

const entries = parseIndex(await readFile(new URL('../../public/data/search.txt', import.meta.url), 'utf8'));
const keys = (q: string) => searchNames(entries, q).map((h) => h.seq.map((cp) => cp.toString(16)).join('-'));

test('snowman comes first', () => expect(keys('snowman')[0]).toBe('2603'));
test('word order does not matter', () => {
  expect(keys('left arrow').length).toBeGreaterThan(10);
  expect(keys('left arrow').sort()).toEqual(keys('arrow left').sort());
});
test('control characters by abbreviation', () => expect(keys('NUL')).toContain('0'));
test('emoji sequences', () => expect(keys('astronaut')).toContain('1f469-200d-1f680'));
test('emoji keywords', () => expect(keys('lol')).toContain('1f602'));
test('partial words', () => expect(keys('SNOWM')).toContain('2603'));
test('face has hits and zzzz has none', () => {
  expect(keys('face').length).toBeGreaterThan(50);
  expect(keys('zzzz')).toEqual([]);
});
test('each character appears once', () => {
  const all = entries.map((e) => e.seq.filter((cp) => cp !== 0xfe0f).join());
  expect(new Set(all).size).toBe(all.length);
});
test('patterned names are left out', () => {
  expect(keys('ideograph 4e2d')).not.toContain('4e2d');
});
test('Korean syllables are found by name', async () => {
  expect(keys('hangul syllable ga')[0]).toBe('ac00');
  expect(keys('HIH hangul')).toContain('d7a3');
  const names = parseNames(await readFile(`${await source('ucd')}/extracted/DerivedName.txt`, 'utf8'));
  const want = Array.from({ length: 11172 }, (_, i) => names.get(0xac00 + i)!.name);
  const got = new Map(searchNames(entries, 'hangul syllable').map((h) => [h.seq[0], h.name]));
  expect(want.map((_, i) => got.get(0xac00 + i))).toEqual(want);
});
test('Korean syllables do not flood other searches', () => {
  expect(keys('syllable')).not.toContain('ac00');
  expect(keys('syllable ga')).not.toContain('ac00');
});
test('a search is fast', () => {
  searchNames(entries, 'letter');
  const start = performance.now();
  searchNames(entries, 'latin small letter');
  expect(performance.now() - start).toBeLessThan(100);
  const korean = performance.now();
  searchNames(entries, 'hangul syllable ga');
  expect(performance.now() - korean).toBeLessThan(100);
});
