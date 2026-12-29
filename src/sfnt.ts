/** Reads just enough of a TrueType, OpenType or collection file to know which characters it has. */
export interface Face {
  index: number;
  color: boolean;
  has(cp: number): boolean;
  /** Whether the font lists shapes chosen by variant selectors (cmap format 14). */
  hasVariantTable: boolean;
  hasVariant(cp: number, selector: number): boolean;
  /** The tags of the font's GSUB features, which swap glyphs for others. */
  features: string[];
  /**
   * A small font with only what shaping text needs. Pictures and outlines can take 100 MB or more. To find alternate
   * shapes it also has the names, and the outlines if the font is not too large with them. A color font's outlines are
   * left out: they are not what it draws.
   */
  shapingFont(blob: Blob, forAlternates?: boolean): Promise<ArrayBuffer>;
}

const COLOR_TABLES = ['COLR', 'CBDT', 'sbix', 'SVG '];
const SHAPING_TABLES = [
  'GDEF', 'GPOS', 'GSUB', 'OS/2', 'cmap', 'feat', 'head', 'hhea', 'hmtx', 'kern', 'kerx', 'maxp', 'morx', 'mort', 'trak',
];
const OUTLINE_TABLES = ['CFF ', 'CFF2', 'glyf', 'loca'];
const SIGNATURES = [0x00010000, 0x4f54544f /* OTTO */, 0x74727565 /* true */];
const COLLECTION = 0x74746366; /* ttcf */

const MAX_SHAPING_BYTES = 40 * 1024 * 1024;

type Tables = Map<string, { offset: number; length: number }>;

async function read(blob: Blob, offset: number, length: number): Promise<DataView> {
  if (offset + length > blob.size) throw new Error('Truncated font');
  return new DataView(await blob.slice(offset, offset + length).arrayBuffer());
}

async function readTables(blob: Blob, offset: number): Promise<Tables> {
  const head = await read(blob, offset, 12);
  if (!SIGNATURES.includes(head.getUint32(0))) throw new Error('Not a font');
  const count = head.getUint16(4);
  const dir = await read(blob, offset + 12, count * 16);
  const tables: Tables = new Map();
  for (let i = 0; i < count * 16; i += 16) {
    const tag = String.fromCharCode(dir.getUint8(i), dir.getUint8(i + 1), dir.getUint8(i + 2), dir.getUint8(i + 3));
    tables.set(tag, { offset: dir.getUint32(i + 8), length: dir.getUint32(i + 12) });
  }
  return tables;
}

async function readTable(blob: Blob, tables: Tables, tag: string): Promise<DataView> {
  const t = tables.get(tag);
  if (!t) throw new Error(`No ${tag} table`);
  return read(blob, t.offset, t.length);
}

async function featureTags(blob: Blob, tables: Tables): Promise<string[]> {
  const gsub = tables.get('GSUB');
  if (!gsub) return [];
  try {
    const at = gsub.offset + (await read(blob, gsub.offset, 8)).getUint16(6);
    const count = (await read(blob, at, 2)).getUint16(0);
    const list = await read(blob, at + 2, count * 6);
    const tag = (i: number) => String.fromCharCode(...[0, 1, 2, 3].map((j) => list.getUint8(i * 6 + j)));
    return [...new Set(Array.from({ length: count }, (_, i) => tag(i)))];
  } catch {
    return []; // The table is damaged, but the font's characters can still be read.
  }
}

/** Name ids for the PostScript names of a variable font's ready-made styles, which can differ from the font's own. */
async function styleNameIds(blob: Blob, tables: Tables): Promise<number[]> {
  if (!tables.has('fvar')) return [];
  try {
    const fvar = await readTable(blob, tables, 'fvar');
    const [axes, axisSize, styles, styleSize] = [fvar.getUint16(8), fvar.getUint16(10), fvar.getUint16(12), fvar.getUint16(14)];
    const nameAt = 4 + axes * 4;
    if (styleSize < nameAt + 2) return []; // The names are optional.
    const start = fvar.getUint16(4) + axes * axisSize;
    return Array.from({ length: styles }, (_, i) => fvar.getUint16(start + i * styleSize + nameAt));
  } catch {
    return []; // The table is damaged, but the font's own name still works.
  }
}

function postscriptNames(name: DataView, ids: number[]): string[] {
  const strings = name.getUint16(4);
  const out: string[] = [];
  for (let i = 0; i < name.getUint16(2); i++) {
    const r = 6 + i * 12;
    if (!ids.includes(name.getUint16(r + 6))) continue;
    const wide = name.getUint16(r) !== 1;
    const start = strings + name.getUint16(r + 10);
    let text = '';
    for (let j = 0; j < name.getUint16(r + 8); j += wide ? 2 : 1) {
      text += String.fromCharCode(wide ? name.getUint16(start + j) : name.getUint8(start + j));
    }
    out.push(text);
  }
  return out;
}

const isColor = (tables: Tables) => COLOR_TABLES.some((t) => tables.has(t));

async function shapingFont(blob: Blob, tables: Tables, names = false, outlines = names && !isColor(tables)): Promise<ArrayBuffer> {
  const isWhole = (tag: string) => {
    const t = tables.get(tag);
    return !t || t.offset + t.length <= blob.size;
  };
  // Shapes can be found without their outlines, and without their names, if those tables are damaged.
  if (outlines && !OUTLINE_TABLES.every(isWhole)) return shapingFont(blob, tables, names, false);
  const wanted = [...SHAPING_TABLES, ...(outlines ? OUTLINE_TABLES : [])];
  if (names && isWhole('name')) wanted.push('name');
  const kept = [...tables].filter(([tag]) => wanted.includes(tag)).sort(([a], [b]) => (a < b ? -1 : 1));
  const aligned = (n: number) => (n + 3) & ~3;
  const size = kept.reduce((sum, [, t]) => sum + aligned(t.length), 12 + kept.length * 16);
  if (size > MAX_SHAPING_BYTES && outlines) return shapingFont(blob, tables, names, false);
  if (size > MAX_SHAPING_BYTES) throw new Error('Font too large to shape');
  const bytes = new Uint8Array(size);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x00010000);
  view.setUint16(4, kept.length);
  let at = 12 + kept.length * 16;
  for (const [i, [tag, t]] of kept.entries()) {
    const entry = 12 + i * 16;
    for (let j = 0; j < 4; j++) bytes[entry + j] = tag.charCodeAt(j);
    view.setUint32(entry + 8, at);
    view.setUint32(entry + 12, t.length);
    bytes.set(new Uint8Array((await read(blob, t.offset, t.length)).buffer), at);
    at += aligned(t.length);
  }
  return bytes.buffer;
}

type Range = [from: number, to: number];

const READABLE_FORMATS = [0, 4, 6, 12];

function charactersOf(cmap: DataView): Range[] {
  // Prefer the subtable with the widest reach.
  const ORDER = ['3,10', '0,6', '0,4', '3,1', '0,3', '0,2', '0,1', '0,0'];
  const subtables = Array.from({ length: cmap.getUint16(2) }, (_, i) => {
    const r = 4 + i * 8;
    const offset = cmap.getUint32(r + 4);
    return {
      rank: ORDER.indexOf(`${cmap.getUint16(r)},${cmap.getUint16(r + 2)}`),
      offset,
      format: offset + 2 <= cmap.byteLength ? cmap.getUint16(offset) : null,
    };
  }).filter(({ rank }) => rank !== -1).sort((a, b) => a.rank - b.rank);
  if (!subtables.length) return []; // Symbol and legacy encodings say nothing about Unicode.
  const best = subtables.find(({ format }) => format !== null && READABLE_FORMATS.includes(format));
  if (!best) throw new Error(`Unsupported cmap format ${subtables[0]!.format}`);
  const { offset: at, format } = best;

  const ranges: Range[] = [];
  const add = (from: number, to = from) => {
    const last = ranges.at(-1);
    if (last && from === last[1] + 1) last[1] = to;
    else ranges.push([from, to]);
  };
  const u16 = (o: number) => cmap.getUint16(at + o);
  const u32 = (o: number) => cmap.getUint32(at + o);
  if (format === 0) {
    for (let c = 0; c < 256; c++) if (cmap.getUint8(at + 6 + c)) add(c);
  } else if (format === 4) {
    const size = u16(6);
    for (let s = 0; s < size; s += 2) {
      const end = u16(14 + s);
      const start = u16(16 + size + s);
      const delta = u16(16 + size * 2 + s);
      const offsetAt = 16 + size * 3 + s;
      const offset = u16(offsetAt);
      for (let c = start; c <= end && c < 0xffff; c++) {
        let glyph = c;
        if (offset) {
          const p = offsetAt + offset + (c - start) * 2;
          // Some fonts point the final segment outside the table.
          glyph = at + p + 2 <= cmap.byteLength ? u16(p) : 0;
          if (!glyph) continue;
        }
        if ((glyph + delta) & 0xffff) add(c);
      }
    }
  } else if (format === 6) {
    for (let i = 0; i < u16(8); i++) if (u16(10 + i * 2)) add(u16(6) + i);
  } else {
    for (let g = 0; g < u32(12); g++) {
      const r = 16 + g * 12;
      const start = u32(r) + (u32(r + 8) === 0 ? 1 : 0);
      if (start <= u32(r + 4)) add(start, u32(r + 4));
    }
  }
  return ranges;
}

/** The variant table (cmap format 14), copied so that the rest of the character map can be freed. */
function variantTable(cmap: DataView): DataView | null {
  for (let i = 0; i < cmap.getUint16(2); i++) {
    const r = 4 + i * 8;
    const at = cmap.getUint32(r + 4);
    if (cmap.getUint16(r) !== 0 || cmap.getUint16(r + 2) !== 5) continue;
    if (at + 10 > cmap.byteLength || cmap.getUint16(at) !== 14) continue;
    const start = cmap.byteOffset + at;
    return new DataView(cmap.buffer.slice(start, start + cmap.getUint32(at + 2)));
  }
  return null;
}

function listsVariant(table: DataView, cp: number, selector: number): boolean {
  const u24 = (o: number) => (table.getUint16(o) << 8) | table.getUint8(o + 2);
  /** Whether a list of fixed-size entries has the character. */
  const lists = (at: number, size: number, extra: (o: number) => number) => {
    if (!at) return false;
    for (let i = 0; i < table.getUint32(at); i++) {
      const o = at + 4 + i * size;
      if (cp >= u24(o) && cp <= u24(o) + extra(o)) return true;
    }
    return false;
  };
  try {
    for (let i = 0; i < table.getUint32(6); i++) {
      const r = 10 + i * 11;
      if (u24(r) !== selector) continue;
      // First the characters whose usual glyph is this variant, in ranges, then those with a glyph of its own.
      return lists(table.getUint32(r + 3), 4, (o) => table.getUint8(o + 3)) || lists(table.getUint32(r + 7), 5, () => 0);
    }
  } catch {
    // The table is damaged.
  }
  return false;
}

const prefix = (name: string) => name.split('-', 1)[0];

export async function openFace(blob: Blob, postscriptName?: string): Promise<Face> {
  const head = await read(blob, 0, 12);
  let index = 0;
  let tables: Tables;
  if (head.getUint32(0) === COLLECTION) {
    const count = head.getUint32(8);
    const offsets = await read(blob, 12, count * 4);
    const faces: { tables: Tables | null; names: string[] }[] = [];
    for (let i = 0; i < count; i++) {
      try {
        const found = await readTables(blob, offsets.getUint32(i * 4));
        const ids = [6, ...(await styleNameIds(blob, found))];
        faces.push({ tables: found, names: postscriptNames(await readTable(blob, found, 'name'), ids) });
      } catch {
        faces.push({ tables: null, names: [] }); // This face is damaged, but the others can still be read.
      }
    }
    if (postscriptName) {
      index = faces.findIndex((f) => f.names.includes(postscriptName));
      // Weights of a variable font have names of their own that share only the part before the hyphen.
      // The one asked for could be a damaged face, though, and then another must not stand in for it.
      if (index === -1 && faces.every((f) => f.tables)) index = faces.findIndex((f) => f.names.some((n) => prefix(n) === prefix(postscriptName)));
    }
    const face = faces[index];
    if (!face) throw new Error(`No face named ${postscriptName}`);
    if (!face.tables) throw new Error('Damaged face');
    tables = face.tables;
  } else {
    tables = await readTables(blob, 0);
  }

  const cmap = await readTable(blob, tables, 'cmap');
  const variants = variantTable(cmap);
  const ranges = charactersOf(cmap).sort((a, b) => a[0] - b[0]);
  return {
    index,
    color: isColor(tables),
    hasVariantTable: variants !== null,
    hasVariant: (cp, selector) => variants !== null && listsVariant(variants, cp, selector),
    features: await featureTags(blob, tables),
    shapingFont: (source, forAlternates) => shapingFont(source, tables, forAlternates),
    has(cp) {
      let lo = 0;
      let hi = ranges.length - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const [from, to] = ranges[mid]!;
        if (cp < from) hi = mid - 1;
        else if (cp > to) lo = mid + 1;
        else return true;
      }
      return false;
    },
  };
}
