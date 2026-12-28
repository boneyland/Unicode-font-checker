/** Builds tiny font files, with only the tables that the page reads. */
export const u16 = (...v: number[]) => v.flatMap((n) => [(n >> 8) & 255, n & 255]);
export const u32 = (...v: number[]) => v.flatMap((n) => [(n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255]);
export const ascii = (s: string) => Array.from(s, (c) => c.charCodeAt(0));

type Subtable = [platform: number, encoding: number, bytes: number[]];

function cmapOf(subtables: Subtable[]): number[] {
  let at = 4 + subtables.length * 8;
  const records = subtables.flatMap(([platform, encoding, bytes]) => {
    at += bytes.length;
    return [...u16(platform, encoding), ...u32(at - bytes.length)];
  });
  return [...u16(0, subtables.length), ...records, ...subtables.flatMap(([, , bytes]) => bytes)];
}

export function faceWith(subtables: Subtable[], name = 'Test', offset = 0): number[] {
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

/** cmap format 6: A to E. */
export const LETTERS = [...u16(6, 20, 0, 0x41, 5), ...u16(1, 2, 3, 4, 5)];

const u24 = (n: number) => [(n >> 16) & 255, (n >> 8) & 255, n & 255];
/** cmap format 14, for U+E0100: A to C keep their usual glyph, and E has one of its own. */
export const VARIANTS = [
  ...u16(14), ...u32(10 + 11 + 8 + 9, 1),
  ...u24(0xe0100), ...u32(21, 29),
  ...u32(1), ...u24(0x41), 2,
  ...u32(1), ...u24(0x45), ...u16(5),
];
