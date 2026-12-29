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

type Table = [tag: string, bytes: number[]];

export function faceWith(subtables: Subtable[], name = 'Test', offset = 0, extra: Table[] = [], moreNames: [id: number, text: string][] = []): number[] {
  const names: [number, string][] = [[6, name], ...moreNames];
  let textAt = 0;
  const nameRecords = names.flatMap(([id, text]) => {
    textAt += text.length * 2;
    return u16(3, 1, 0x409, id, text.length * 2, textAt - text.length * 2);
  });
  const nameTable = [...u16(0, names.length, 6 + nameRecords.length), ...nameRecords, ...names.flatMap(([, text]) => ascii(text).flatMap((c) => u16(c)))];
  const tables: Table[] = [...extra, ['cmap', cmapOf(subtables)], ['name', nameTable]];
  let at = offset + 12 + tables.length * 16;
  const directory = tables.flatMap(([tag, bytes]) => {
    at += bytes.length;
    return [...ascii(tag), ...u32(0, at - bytes.length, bytes.length)];
  });
  return [...u32(0x00010000), ...u16(tables.length, 0, 0, 0), ...directory, ...tables.flatMap(([, bytes]) => bytes)];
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

/** A and B, where a GSUB rule, not the variant table, gives A another glyph before U+FE00. */
export const shapedVariantFont = () => faceWith(
  [[3, 10, [...u16(12, 0), ...u32(40, 0, 2), ...u32(0x41, 0x42, 1), ...u32(0xfe00, 0xfe00, 3)]]],
  'Shaped', 0,
  [
    ['GSUB', [
      ...u16(1, 0, 10, 30, 44),
      ...u16(1), ...ascii('DFLT'), ...u16(8), ...u16(4, 0), ...u16(0, 0xffff, 1, 0), // script list
      ...u16(1), ...ascii('ccmp'), ...u16(8), ...u16(0, 1, 0), // feature list
      ...u16(1, 4), ...u16(4, 0, 1, 8), // lookup list, with one lookup for ligatures
      ...u16(1, 18, 1, 8), ...u16(1, 4), ...u16(4, 2, 3), ...u16(1, 1, 1), // glyphs 1 and 3 become 4
    ]],
    ['maxp', [...u32(0x00005000), ...u16(5)]],
  ],
);

/** A copy of a font file that has only these characters, drawn with the given characters' glyphs. */
export function remapped(file: Uint8Array, glyphOf: (cp: number) => number, looks: Record<number, number>): Buffer {
  const groups = Object.entries(looks).map(([cp, like]) => [Number(cp), glyphOf(like)] as const).sort(([a], [b]) => a - b)
    .flatMap(([cp, glyph]) => u32(cp, cp, glyph));
  const cmap = cmapOf([[3, 10, [...u16(12, 0), ...u32(16 + groups.length, 0, groups.length / 12), ...groups]]]);
  const out = Buffer.concat([file, Buffer.alloc(-file.length & 3), Buffer.from(cmap)]);
  const entry = out.indexOf('cmap', 12, 'latin1');
  out.writeUInt32BE(out.length - cmap.length, entry + 8);
  out.writeUInt32BE(cmap.length, entry + 12);
  return out;
}

type AlternateFeature = [tag: string, from: number, to: number | number[], nameId?: number, valueNames?: [firstId: number, count: number]];

/** A box for each glyph, or nothing for a blank one. */
export type Box = [left: number, bottom: number, right: number, top: number] | null;

/** The tables for drawing glyphs, each a box, in an em of 1,000 units. */
function outlineTables(boxes: Box[]): Table[] {
  const glyphs = boxes.map((box) => {
    if (!box) return [];
    const [l, b, r, t] = box;
    return [
      ...u16(1, l, b, r, t, 3, 0), // one contour, its bounds, its last point and no instructions
      1, 1, 1, 1, ...u16(l, r - l, 0, l - r), ...u16(b, 0, t - b, 0), // four points on the curve, as steps
    ];
  });
  let at = 0;
  const loca = [0, ...glyphs.map((g) => (at += g.length))].flatMap((n) => u32(n));
  return [
    ['glyf', glyphs.flat()],
    ['head', [...u32(0x00010000, 0, 0, 0x5f0f3cf5), ...u16(0, 1000), ...u32(0, 0, 0, 0), ...u16(0, 0, 0, 0, 0, 0, 0, 1, 0)]],
    ['loca', loca],
  ];
}

/** The digits 0 and 1 as glyphs 1 and 2, with GSUB features that each swap one glyph for another. */
export function alternatesFont(
  features: AlternateFeature[], moreNames: [id: number, text: string][] = [],
  { boxes, only = [], script = 'latn', zero = 0x30 }: { boxes?: Box[]; only?: string[]; script?: string; zero?: number } = {},
): number[] {
  const sorted = features.toSorted(([a], [b]) => (a < b ? -1 : 1));
  const n = sorted.length;
  const all = sorted.map((_, i) => i);
  /** The features named in `only` are there just for text in the script. */
  const system = (on: number[]) => [...u16(4, 0), ...u16(0, 0xffff, on.length, ...on)];
  const byDefault = system(all.filter((i) => !only.includes(sorted[i]![0])));
  const scripts = only.length
    ? [...u16(2), ...ascii('DFLT'), ...u16(14), ...ascii(script), ...u16(14 + byDefault.length), ...byDefault, ...system(all)]
    : [...u16(1), ...ascii('DFLT'), ...u16(8), ...byDefault];
  const tables = sorted.map(([tag, , , nameId, valueNames], i) => {
    if (nameId === undefined) return u16(0, 1, i);
    if (!tag.startsWith('cv')) return u16(6, 1, i, 0, nameId);
    const [firstId, count] = valueNames ?? [0, 0];
    return u16(6, 1, i, 0, nameId, 0xffff, 0xffff, count, firstId, 0);
  });
  const offsetsOf = (parts: number[][], start: number) => parts.map((_, i) => start + parts.slice(0, i).flat().length);
  const featureAt = offsetsOf(tables, 2 + n * 6);
  const featureList = [...u16(n), ...sorted.flatMap(([tag], i) => [...ascii(tag), ...u16(featureAt[i]!)]), ...tables.flat()];
  const lookups = sorted.map(([, from, to]) => (Array.isArray(to)
    ? [...u16(3, 0, 1, 8), ...u16(1, 8 + 2 + to.length * 2, 1, 8), ...u16(to.length, ...to), ...u16(1, 1, from)]
    : [...u16(1, 0, 1, 8), ...u16(2, 8, 1, to), ...u16(1, 1, from)]));
  const lookupList = [...u16(n, ...offsetsOf(lookups, 2 + n * 2)), ...lookups.flat()];
  const featuresAt = 10 + scripts.length;
  return faceWith([[3, 10, [...u16(12, 0), ...u32(28, 0, 1), ...u32(zero, zero + 1, 1)]]], 'Digits', 0, [
    ['GSUB', [...u16(1, 0, 10, featuresAt, featuresAt + featureList.length), ...scripts, ...featureList, ...lookupList]],
    ['maxp', [...u32(0x00005000), ...u16(10)]],
    ...(boxes ? outlineTables(Array.from({ length: 10 }, (_, i) => boxes[i] ?? null)) : []),
  ], moreNames);
}
