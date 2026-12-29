import { readFile } from 'node:fs/promises';
import { expect, test } from 'vitest';
import { source } from '../../scripts/sources.ts';
import { openFace } from '../../src/sfnt.ts';
import { ascii, faceWith, LETTERS, u16, u32, VARIANTS } from './make-font.ts';

const CMAPS = {
  0: [...u16(0, 262, 0), ...Array.from({ length: 256 }, (_, i) => (i === 65 ? 7 : 0))],
  // Segments: 0x41-0x43 by delta (0x43 lands on glyph 0), 0x61-0x62 through the glyph array (0x62 is glyph 0).
  4: [
    ...u16(4, 44, 0, 6, 0, 0, 0), ...u16(0x43, 0x62, 0xffff), ...u16(0), ...u16(0x41, 0x61, 0xffff),
    ...u16(0x10000 - 0x43, 0, 1), ...u16(0, 4, 0), ...u16(9, 0),
  ],
  6: [...u16(6, 14, 0, 0x41, 2), ...u16(5, 0)],
  12: [...u16(12, 0), ...u32(28, 0, 1), ...u32(0x1f600, 0x1f601, 3)],
};

const face = (format: keyof typeof CMAPS, name: string, offset: number) =>
  faceWith([[3, format === 12 ? 10 : 1, CMAPS[format]]], name, offset);

const blob = (bytes: number[]) => new Blob([new Uint8Array(bytes)]);

test.each([
  [0, [65], [66, 0x100]],
  [4, [0x41, 0x42, 0x61], [0x40, 0x43, 0x62, 0x44, 0xffff]],
  [6, [0x41], [0x42, 0x43]],
  [12, [0x1f600, 0x1f601], [0x1f5ff, 0x1f602]],
] as const)('cmap format %i', async (format, present, absent) => {
  const f = await openFace(blob(face(format, 'Test', 0)));
  expect(present.map(f.has)).toEqual(present.map(() => true));
  expect(absent.map(f.has)).toEqual(absent.map(() => false));
});

test('a table in a format we cannot read gives way to one we can', async () => {
  const unreadable = u16(10, 0, 0, 0);
  const f = await openFace(blob(faceWith([[0, 3, CMAPS[6]], [3, 1, CMAPS[0]], [3, 10, unreadable]])));
  expect([f.has(65), f.has(0x1f600)]).toEqual([true, false]);
  await expect(openFace(blob(faceWith([[3, 10, unreadable]])))).rejects.toThrow('Unsupported');
});
test('a table that points outside the font does not hide a good one', async () => {
  const bytes = faceWith([[3, 1, CMAPS[6]], [3, 10, []]]);
  bytes.splice(44 + 4 + 8 + 4, 4, ...u32(0xffff));
  expect((await openFace(blob(bytes))).has(0x41)).toBe(true);
});

test('the variant table lists variants with a glyph of their own and those with the usual one', async () => {
  const f = await openFace(blob(faceWith([[0, 5, VARIANTS], [3, 1, LETTERS]])));
  const has = [[0x41, 0xe0100], [0x42, 0xe0100], [0x43, 0xe0100], [0x44, 0xe0100], [0x45, 0xe0100], [0x41, 0xe0101], [0x41, 0xfe00]];
  expect(has.map(([cp, selector]) => f.hasVariant(cp!, selector!))).toEqual([true, true, true, false, true, false, false]);
  expect(f.has(0x41)).toBe(true);
  expect(f.hasVariantTable).toBe(true);
  const plain = await openFace(blob(faceWith([[3, 1, LETTERS]])));
  expect([plain.hasVariantTable, plain.hasVariant(0x41, 0xe0100)]).toEqual([false, false]);
});
test('a broken variant table does not lose the font', async () => {
  const f = await openFace(blob(faceWith([[0, 5, VARIANTS.slice(0, 12)], [3, 1, LETTERS]])));
  expect([f.has(0x41), f.hasVariant(0x41, 0xe0100)]).toEqual([true, false]);
});

test('a collection is searched by PostScript name', async () => {
  const head = 12 + 8;
  const first = face(6, 'First', head);
  const second = face(12, 'Second', head + first.length);
  const ttc = blob([...ascii('ttcf'), ...u32(0x10000, 2, head, head + first.length), ...first, ...second]);
  const f = await openFace(ttc, 'Second');
  expect(f.index).toBe(1);
  expect(f.has(0x1f600)).toBe(true);
  expect((await openFace(ttc, 'First')).has(0x1f600)).toBe(false);
  await expect(openFace(ttc, 'Missing')).rejects.toThrow();
});

test('a weight of a variable collection is found by its own name', async () => {
  // Noto Sans Mono CJK SC calls itself "…sc-Regular" and its weights "…cn-Medium" and "…cn-Bold".
  const fvar = [
    ...u16(1, 0, 16, 2, 1, 20, 1, 10), // one axis, one instance of 10 bytes
    ...ascii('wght'), ...u32(0x640000, 0x1900000, 0x3840000), ...u16(0, 256),
    ...u16(257, 0), ...u32(0x1f40000), ...u16(300),
  ];
  const first = faceWith([[3, 1, LETTERS]], 'Monojp-Regular', 20);
  const second = faceWith([[3, 1, LETTERS]], 'Monosc-Regular', 20 + first.length, [['fvar', fvar]], [[300, 'Monocn-Medium']]);
  const file = new Blob([new Uint8Array([...ascii('ttcf'), ...u32(0x00010000, 2, 20, 20 + first.length), ...first, ...second])]);
  expect((await openFace(file, 'Monocn-Medium')).index).toBe(1);
  await expect(openFace(file, 'Monokr-Bold')).rejects.toThrow('No face named');
});
test('a weight of a variable collection is found by the part of the name before the hyphen', async () => {
  const head = 12 + 8;
  const first = face(6, 'SansJP-Thin', head);
  const second = face(12, 'SansSC-Thin', head + first.length);
  const ttc = blob([...ascii('ttcf'), ...u32(0x10000, 2, head, head + first.length), ...first, ...second]);
  expect((await openFace(ttc, 'SansSC-Bold')).index).toBe(1);
  await expect(openFace(ttc, 'SansKR-Bold')).rejects.toThrow();
});

test('a damaged face does not hide the others in its collection', async () => {
  const head = 12 + 12;
  const first = face(6, 'Sans-Thin', head);
  const second = face(6, 'Sans-Bold', head + first.length);
  const third = face(12, 'Sans-Black', head + first.length + second.length);
  // The name table is the last of the two, and now starts past the end of the file.
  second.splice(12 + 16 + 8, 4, ...u32(0xffffff));
  const ttc = blob([...ascii('ttcf'), ...u32(0x10000, 3, head, head + first.length, head + first.length + second.length), ...first, ...second, ...third]);
  expect((await openFace(ttc, 'Sans-Thin')).index).toBe(0);
  expect((await openFace(ttc, 'Sans-Black')).index).toBe(2);
  // Another weight must not pass for the damaged one.
  await expect(openFace(ttc, 'Sans-Bold')).rejects.toThrow('No face named');
});

test('broken files reject', async () => {
  await expect(openFace(blob([]))).rejects.toThrow();
  await expect(openFace(blob(face(4, 'Test', 0).slice(0, 80)))).rejects.toThrow();
  await expect(openFace(blob(ascii('not a font at all, really')))).rejects.toThrow();
});

test('real fonts, reading only the headers and character map', async () => {
  const dejavu = new Blob([await readFile(`${await source('dejavu')}/DejaVuSans.ttf`)]);
  let read = 0;
  const counting = {
    size: dejavu.size,
    slice: (a: number, b: number) => {
      read += b - a;
      return dejavu.slice(a, b);
    },
    arrayBuffer: () => {
      throw new Error('read the whole file');
    },
  } as unknown as Blob;
  const f = await openFace(counting, 'DejaVuSans');
  expect([f.has(0x2603), f.has(0x4e2d), f.color]).toEqual([true, false, false]);
  expect(read).toBeLessThan(dejavu.size / 5);

  const upper = await openFace(new Blob([await readFile(await source('unifont-upper'))]));
  expect(upper.has(0x1f600)).toBe(true);
});

test('a damaged feature table does not hide the characters', async () => {
  const f = await openFace(blob(faceWith([[3, 1, LETTERS]], 'Test', 0, [['GSUB', u16(1, 0, 10, 0xfff0, 0)]])));
  expect(f.features).toEqual([]);
  expect(f.has(0x41)).toBe(true);
});
