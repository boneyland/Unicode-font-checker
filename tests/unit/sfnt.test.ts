import { readFile } from 'node:fs/promises';
import { expect, test } from 'vitest';
import { source } from '../../scripts/sources.ts';
import { openFace } from '../../src/sfnt.ts';

const u16 = (...v: number[]) => v.flatMap((n) => [(n >> 8) & 255, n & 255]);
const u32 = (...v: number[]) => v.flatMap((n) => [(n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255]);
const ascii = (s: string) => Array.from(s, (c) => c.charCodeAt(0));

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

type Subtable = [platform: number, encoding: number, bytes: number[]];

function cmapOf(subtables: Subtable[]): number[] {
  let at = 4 + subtables.length * 8;
  const records = subtables.flatMap(([platform, encoding, bytes]) => {
    at += bytes.length;
    return [...u16(platform, encoding), ...u32(at - bytes.length)];
  });
  return [...u16(0, subtables.length), ...records, ...subtables.flatMap(([, , bytes]) => bytes)];
}

const face = (format: keyof typeof CMAPS, name: string, offset: number) =>
  faceWith([[3, format === 12 ? 10 : 1, CMAPS[format]]], name, offset);

function faceWith(subtables: Subtable[], name = 'Test', offset = 0): number[] {
  const cmap = cmapOf(subtables);
  const nameTable = [...u16(0, 1, 18), ...u16(3, 1, 0x409, 6, name.length * 2, 0), ...ascii(name).flatMap((c) => u16(c))];
  const start = offset + 12 + 32;
  return [
    ...u32(0x00010000), ...u16(2, 0, 0, 0),
    ...ascii('cmap'), ...u32(0, start, cmap.length),
    ...ascii('name'), ...u32(0, start + cmap.length, nameTable.length),
    ...cmap, ...nameTable,
  ];
}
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

test('a weight of a variable collection is found by the part of the name before the hyphen', async () => {
  const head = 12 + 8;
  const first = face(6, 'SansJP-Thin', head);
  const second = face(12, 'SansSC-Thin', head + first.length);
  const ttc = blob([...ascii('ttcf'), ...u32(0x10000, 2, head, head + first.length), ...first, ...second]);
  expect((await openFace(ttc, 'SansSC-Bold')).index).toBe(1);
  await expect(openFace(ttc, 'SansKR-Bold')).rejects.toThrow();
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
