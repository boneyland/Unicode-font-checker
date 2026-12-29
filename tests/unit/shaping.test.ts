import { readFile } from 'node:fs/promises';
import { expect, test } from 'vitest';
import { source } from '../../scripts/sources.ts';
import { drawsAsOne, openAlternates } from '../../src/shaping.ts';
import { alternatesFont, type Box } from './make-font.ts';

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
  expect(alternates.labels()).toEqual([]);
  expect(alternates.of(0x30)).toEqual(['slashed', 'old-style', 'Round zero', 'stylistic set 2']);
  // Widths and fractions are not other shapes of one character.
  expect(alternates.of(0x31)).toEqual(['character variant 3']);
  expect(alternates.of(0x32)).toEqual([]);
  expect(alternates.labels()).toEqual(['slashed', 'old-style', 'character variant 3', 'Round zero', 'stylistic set 2']);
});

test('one shape reached in several ways is named once', async () => {
  const font = alternatesFont([['ss01', 1, 3], ['zero', 1, 3], ['c2sc', 1, 4], ['smcp', 1, 5]]);
  expect((await openAlternates(new Uint8Array(font).buffer)).of(0x30)).toEqual(['slashed', 'small caps']);
});

test('a font without such features has no alternate shapes', async () => {
  const font = alternatesFont([['tnum', 1, 3]]);
  expect((await openAlternates(new Uint8Array(font).buffer)).of(0x30)).toEqual([]);
});

const shapesOf = async (cp: number, ...args: Parameters<typeof alternatesFont>) =>
  (await openAlternates(new Uint8Array(alternatesFont(...args)).buffer)).of(cp);

test("names that are not the feature's own are not used", async () => {
  // Id 0 means "no name", but leads to the copyright notice.
  expect(await shapesOf(0x30, [['ss01', 1, 3, 0]], [[0, 'Copyright 2020']])).toEqual(['stylistic set 1']);
  // Ids that are out of date lead to the names of styles and axes. The test font is named "Digits".
  const names = ['ExtraLight', 'Bold Italic', 'Weight', 'Digits-Light', 'Light trap'];
  expect(await shapesOf(0x30, names.map((_, i) => [`ss0${i + 1}`, 1, i + 3, 256 + i]), names.map((name, i) => [256 + i, name])))
    .toEqual(['stylistic set 1', 'stylistic set 2', 'stylistic set 3', 'stylistic set 4', 'Light trap']);
});

test('a character variant can offer several shapes', async () => {
  expect(await shapesOf(0x30, [['cv01', 1, [3, 4, 5]]])).toEqual(['character variant 1', 'character variant 1 (2)', 'character variant 1 (3)']);
  expect(await shapesOf(0x30, [['cv01', 1, [3, 4], 256, [257, 2]]], [[256, 'Naught'], [257, 'Dotted'], [258, 'Open']])).toEqual(['Naught: Dotted', 'Naught: Open']);
  // The first choice can be the usual shape, whether or not the choices have names.
  expect(await shapesOf(0x30, [['cv01', 1, [1, 4]]])).toEqual(['character variant 1 (2)']);
  expect(await shapesOf(0x30, [['cv01', 1, [1, 4], 0, [257, 2]]], [[257, 'Plain'], [258, 'Open']])).toEqual(['Open']);
});

test('features that a font has only for Latin text count for digits', async () => {
  // U+0301 is an accent.
  for (const zero of [0x30, 0x301]) {
    expect(await shapesOf(zero, [['ss01', 1, 3], ['zero', 1, 4]], [], { only: ['zero'], zero })).toEqual(['slashed', 'stylistic set 1']);
  }
});

test('features that a font has only for one script count for characters without a script of their own', async () => {
  // An Arabic digit, which other scripts use too, an accent, and a private-use character.
  for (const [zero, script] of [[0x662, 'arab'], [0x301, 'dev2'], [0xe000, 'latn']] as const) {
    expect(await shapesOf(zero, [['ss01', 1, 3]], [], { only: ['ss01'], script, zero })).toEqual(['stylistic set 1']);
  }
  // A Latin letter is never Arabic text.
  expect(await shapesOf(0x41, [['ss01', 1, 3]], [], { only: ['ss01'], script: 'arab', zero: 0x41 })).toEqual([]);
});

test("a shape's own name replaces a number, whichever feature it comes from", async () => {
  expect(await shapesOf(0x30, [['cv05', 1, 3], ['cv06', 1, 4], ['ss01', 1, 3, 256]], [[256, 'Round zero']])).toEqual(['character variant 6', 'Round zero']);
});

test('shapes that look the same are one shape', async () => {
  const zero: Box = [50, 0, 550, 700];
  const boxes: Box[] = [null, zero, zero, [80, 0, 580, 700], [50, 0, 530, 700], [50, 0, 550, 500], [50, 0, 530, 700], zero];
  // A moved copy, then a slightly narrower one, which is no other figure style, then a real old-style one.
  expect(await shapesOf(0x30, [['ss01', 1, 3]], [], { boxes })).toEqual([]);
  expect(await shapesOf(0x30, [['lnum', 1, 4], ['onum', 1, 5]], [], { boxes })).toEqual(['old-style']);
  // Two glyphs with one look.
  expect(await shapesOf(0x30, [['ss01', 1, 4], ['ss02', 1, 6]], [], { boxes })).toEqual(['stylistic set 1']);
});

test('a blank character has no other shapes', async () => {
  expect(await shapesOf(0x20, [['ss01', 1, 3]], [], { zero: 0x20 })).toEqual([]);
});

test('labels are tidied', async () => {
  const label = async (text: string) => (await shapesOf(0x30, [['ss01', 1, 3, 256]], [[256, text]]))[0];
  expect(await label('Name:')).toBe('stylistic set 1');
  expect(await label('Name: Alternate r')).toBe('Alternate r');
  expect(await label('ss01 - alt ampersand')).toBe('alt ampersand');
  expect(await label('Stylistic Set 1')).toBe('stylistic set 1');
  expect(await label('Stylistic Set Numbers')).toBe('Stylistic Set Numbers');
  // A choice with the same name as its feature.
  expect(await shapesOf(0x30, [['cv01', 1, 3, 256, [257, 1]]], [[256, 'Filled dots'], [257, 'Filled Dots']])).toEqual(['Filled Dots']);
});

test('names are kept when a later copy of the feature has none', async () => {
  const names: [number, string][] = [[256, 'Dotted'], [257, 'Open']];
  expect(await shapesOf(0x30, [['cv01', 1, [3, 4], 0, [256, 2]], ['cv01', 1, [3, 4]]], names)).toEqual(['Dotted', 'Open']);
});
