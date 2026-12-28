import { readFile } from 'node:fs/promises';
import { expect, test } from 'vitest';
import { parseIndex, searchNames } from '../../src/name-search.ts';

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
  expect(keys('hangul syllable ga')).toEqual([]);
});
test('a search is fast', () => {
  searchNames(entries, 'letter');
  const start = performance.now();
  searchNames(entries, 'latin small letter');
  expect(performance.now() - start).toBeLessThan(100);
});
