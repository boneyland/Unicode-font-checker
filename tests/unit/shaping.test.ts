import { readFile } from 'node:fs/promises';
import { expect, test } from 'vitest';
import { source } from '../../scripts/sources.ts';
import { drawsAsOne } from '../../src/shaping.ts';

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
