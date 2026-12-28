import { readdir, readFile } from 'node:fs/promises';
import { expect, test } from 'vitest';
import { loadChar, loadEmoji } from '../../src/char-data.ts';
import { stringToSeq } from '../../src/parse-input.ts';
import { source, UNICODE_VERSION } from '../../scripts/sources.ts';
import { parseRanges } from '../../scripts/ucd-parse.ts';
import { serveFiles } from './file-fetch.ts';

serveFiles();

test('A', async () => {
  expect(await loadChar(0x41)).toMatchObject({
    name: 'LATIN CAPITAL LETTER A', block: 'Basic Latin', script: 'Latin', category: 'Lu', lower: [0x61], age: '1.1', status: 'assigned',
  });
});
test('é decomposes', async () => {
  expect((await loadChar(0xe9)).decomposition).toEqual({ type: 'canonical', to: [0x65, 0x301] });
});
test('ß has a special uppercase', async () => {
  expect((await loadChar(0xdf)).upper).toEqual([0x53, 0x53]);
});
test('NUL', async () => {
  const c = await loadChar(0);
  expect(c).toMatchObject({ category: 'Cc', status: 'assigned' });
  expect(c.aliases).toEqual(expect.arrayContaining(['NULL', 'NUL']));
});
test('ZWJ', async () => {
  const c = await loadChar(0x200d);
  expect(c).toMatchObject({ name: 'ZERO WIDTH JOINER', category: 'Cf' });
  expect(c.aliases).toContain('ZWJ');
});
test('中', async () => {
  const c = await loadChar(0x4e2d);
  expect(c).toMatchObject({ name: 'CJK UNIFIED IDEOGRAPH-4E2D', han: { mandarin: 'zhōng', korean: '중' } });
  expect(c.han?.definition).toMatch(/middle/);
});
test('가', async () => expect((await loadChar(0xac00)).name).toBe('HANGUL SYLLABLE GA'));
test.each([
  [0xe000, 'private'], [0x10fffd, 'private'], [0xd83d, 'surrogate'], [0xffff, 'noncharacter'], [0xfdd0, 'noncharacter'],
  [0x10ffff, 'noncharacter'], [0x0378, 'unassigned'], [0x50000, 'unassigned'],
])('status of %i is %s', async (cp, status) => expect(await loadChar(cp)).toMatchObject({ cp, status }));
test('the Unicode version comes from the pinned sources', async () => {
  expect((await loadChar(0x0378)).unicodeVersion).toBe('18.0');
  expect(UNICODE_VERSION).toBe('18.0.0');
});
test('😀', async () => {
  expect(await loadEmoji([0x1f600])).toMatchObject({ name: 'grinning face', group: 'Smileys & Emotion', version: '1.0' });
  expect((await loadEmoji([0x1f600]))!.keywords.length).toBeGreaterThan(1);
});
test.each(['👩🏽‍🚀', '🇲🇾', '1️⃣'])('%s is found with and without U+FE0F', async (text) => {
  const seq = stringToSeq(text);
  const info = await loadEmoji(seq);
  expect(info?.keywords.length).toBeGreaterThan(0);
  expect(await loadEmoji(seq.filter((cp) => cp !== 0xfe0f))).toEqual(info);
});
test('a letter is not an emoji', async () => expect(await loadEmoji([0x41])).toBeNull());

test('every assigned character is present', async () => {
  const dir = await source('ucd');
  const special = (cp: number) =>
    (cp >= 0xd800 && cp <= 0xf8ff) || cp >= 0xf0000 || (cp & 0xfffe) === 0xfffe || (cp >= 0xfdd0 && cp <= 0xfdef);
  let want = 0;
  for (const [from, to] of parseRanges(await readFile(`${dir}/DerivedAge.txt`, 'utf8'))) {
    for (let cp = from; cp <= to; cp++) if (!special(cp)) want++;
  }
  let have = 0;
  const out = new URL('../../public/data/chars/', import.meta.url);
  for (const f of await readdir(out)) have += Object.keys(JSON.parse(await readFile(new URL(f, out), 'utf8'))).length;
  expect(have).toBe(want);
  expect(want).toBeGreaterThan(150_000);
});
