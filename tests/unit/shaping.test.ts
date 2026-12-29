import { readFile } from 'node:fs/promises';
import { expect, test } from 'vitest';
import { source } from '../../scripts/sources.ts';
import { drawsAsOne, openAlternates } from '../../src/shaping.ts';
import { alternatesFont } from './make-font.ts';

const bytes = async () => new Uint8Array(await readFile(`${await source('dejavu')}/DejaVuSans.ttf`)).buffer;

test.each([
  ['e + acute', [0x65, 0x301], true],
  ['q + acute, a mark over a base', [0x71, 0x301], true],
  ['beh + fatha, right to left', [0x628, 0x64e], true],
  ['shin + qamats, right to left', [0x5e9, 0x5b8], true],
  ['beh + beh', [0x628, 0x628], false],
  ['heart + variation selector', [0x2764, 0xfe0f], true],
  ['tags the font ignores', [0x2764, 0xe0067, 0xe007f], false],
  ['two letters', [0x41, 0x42], false],
  ['a missing part', [0x41, 0x4e2d], false],
  ['parts joined by ZWJ that do not combine', [0x41, 0x200d, 0x42], false],
])('%s', async (_, seq, want) => expect(await drawsAsOne(await bytes(), seq)).toBe(want));

test('a broken font rejects or is false, and does not crash', async () => {
  expect(await drawsAsOne(new ArrayBuffer(10), [0x41, 0x42])).toBe(false);
});

test('alternate shapes of a character are named', async () => {
  const font = alternatesFont(
    // Of the glyphs, 1 is zero and 2 is one.
    [['zero', 1, 3], ['onum', 1, 4], ['ss01', 1, 5, 256], ['ss02', 1, 6, 257], ['cv03', 2, 7], ['tnum', 2, 8], ['frac', 2, 9]],
    [[256, 'Round  zero'], [257, 'SS02']],
  );
  const alternates = await openAlternates(new Uint8Array(font).buffer);
  expect(alternates.of(0x30)).toEqual(['slashed', 'old-style', 'Round zero', 'stylistic set 2']);
  // Widths and fractions are not other shapes of one character.
  expect(alternates.of(0x31)).toEqual(['character variant 3']);
  expect(alternates.of(0x32)).toEqual([]);
  expect(alternates.labels).toEqual(['slashed', 'old-style', 'character variant 3', 'Round zero', 'stylistic set 2']);
});

test('one shape reached in several ways is named once', async () => {
  const font = alternatesFont([['ss01', 1, 3], ['zero', 1, 3], ['c2sc', 1, 4], ['smcp', 1, 5]]);
  expect((await openAlternates(new Uint8Array(font).buffer)).of(0x30)).toEqual(['slashed', 'small caps']);
});

test('a font without such features has no alternate shapes', async () => {
  const font = alternatesFont([['tnum', 1, 3]]);
  expect((await openAlternates(new Uint8Array(font).buffer)).of(0x30)).toEqual([]);
});
