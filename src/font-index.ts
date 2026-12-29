import { getJson } from './data.ts';
import type { PublicFont, PublicMatch, Seq } from './types.ts';

const FAILURE = 'Could not load the font index';

export interface FontShard {
  /** Range-encoded font ids. Code points with the same fonts share a set. */
  sets: string[];
  map: Record<string, number>;
  /** Set if some of the characters have alternate shapes, which are in a file of their own. */
  hasAlternates?: true;
}

/** Names of alternate shapes to the characters that have one. Fonts with the same ones share an entry. Range-encoded. */
export type AlternatesShard = [fonts: string, shapes: Record<string, string>][];

/** Reads "32,160-162". Throws if malformed. */
export function parseCoverage(ranges: string): [number, number][] {
  return ranges.split(',').map((part) => {
    const m = /^(\d+)(?:-(\d+))?$/.exec(part);
    const from = Number(m?.[1]);
    const to = m?.[2] === undefined ? from : Number(m[2]);
    if (!m || to < from || to > 0x10ffff) throw new Error(`Bad range: ${JSON.stringify(part)}`);
    return [from, to];
  });
}

const isTag = (cp: number) => cp >= 0xe0020 && cp <= 0xe007f;
const isEmojiSelector = (cp: number) => cp === 0xfe0e || cp === 0xfe0f;
/** Asks for one particular shape of the character before it. */
const isVariantSelector = (cp: number) =>
  (cp >= 0xfe00 && cp <= 0xfe0d) || (cp >= 0xe0100 && cp <= 0xe01ef) || isMongolianSelector(cp);
/** Fonts handle these by shaping, so their table of variants says nothing about them. */
const isMongolianSelector = (cp: number) => (cp >= 0x180b && cp <= 0x180d) || cp === 0x180f;
/** These shape the characters around them, and fonts work without having a glyph for them. */
const needsNoGlyph = (cp: number) =>
  cp === 0x200c || cp === 0x200d || isTag(cp) || isEmojiSelector(cp) || isVariantSelector(cp);

/** Self-hosted fonts have these in each of their slices. */
export const isMarkOrJoiner = (cp: number) => cp === 0x200c || cp === 0x200d || /^\p{M}$/u.test(String.fromCodePoint(cp));

/** The code points a font must cover to render the sequence. */
export function requiredParts(seq: Seq): Seq {
  const parts = seq.filter((cp) => !needsNoGlyph(cp));
  return parts.length ? parts : seq;
}

/** Whether a font could have every part and still not draw the whole, as with flags and joined emoji. */
export const isSequence = (seq: Seq) => requiredParts(seq).length > 1 || (seq.length > 1 && seq.some(isTag));

/** Whether this is one character with a selector for a particular shape, such as a Japanese name kanji. */
export const isVariant = (seq: Seq) => seq.length > 1 && !isSequence(seq) && seq.some(isVariantSelector);

/** The character and selector to look up in a font's table of variants, or null if that can't settle it. */
export function variantOf(seq: Seq): { base: number; selector: number } | null {
  const [base, selector] = seq;
  if (seq.length !== 2 || !isVariantSelector(selector!) || isMongolianSelector(selector!)) return null;
  return { base: base!, selector: selector! };
}

const expand = (set: string) => parseCoverage(set).flatMap(([a, b]) => Array.from({ length: b - a + 1 }, (_, i) => a + i));

async function shardFor(cp: number): Promise<FontShard | null> {
  const shard = cp >> 8;
  if (!(await getJson<number[]>('font-shards.json', FAILURE)).includes(shard)) return null;
  return getJson<FontShard>(`fonts/${shard.toString(16)}.json`, FAILURE);
}

async function idsFor(cp: number): Promise<number[]> {
  const shard = await shardFor(cp);
  const set = shard?.map[cp];
  return set === undefined ? [] : expand(shard!.sets[set]!);
}

const includes = (ranges: string, cp: number) => parseCoverage(ranges).some(([from, to]) => cp >= from && cp <= to);

/** Font ids to the names of their other shapes for a character. */
async function alternatesFor(cp: number): Promise<Map<number, string[]>> {
  const found = new Map<number, string[]>();
  if (!(await shardFor(cp))?.hasAlternates) return found;
  for (const [fonts, shapes] of await getJson<AlternatesShard>(`alternates/${(cp >> 8).toString(16)}.json`, FAILURE)) {
    const labels = Object.keys(shapes).filter((label) => includes(shapes[label]!, cp));
    if (labels.length) for (const id of expand(fonts)) found.set(id, labels);
  }
  return found;
}

/** Key for font-seqs.json: hex without U+FE0F. */
export const seqKey = (seq: Seq) =>
  seq.filter((cp) => cp !== 0xfe0f).map((cp) => cp.toString(16).toUpperCase().padStart(4, '0')).join('-');

/** The fonts that have every part of a sequence. */
export async function publicFontsWith(seq: Seq): Promise<PublicFont[]> {
  const parts = requiredParts(seq);
  const [first = [], ...rest] = await Promise.all([...new Set(parts)].map(idsFor));
  const others = rest.map((ids) => new Set(ids));
  const ids = first.filter((id) => others.every((set) => set.has(id)));
  if (!ids.length) return [];
  const all = await getJson<PublicFont[]>('fonts.json', FAILURE);
  return ids.map((id) => all[id]!);
}

/** The same fonts, with how each draws the sequence and its other shapes for a single character. */
export async function publicFontsFor(seq: Seq): Promise<PublicMatch[]> {
  const fonts = await publicFontsWith(seq);
  if (!fonts.length) return [];
  if (isVariant(seq)) {
    const inTable = variantOf(seq) !== null;
    return fonts.map((font) => ({ font, support: inTable && font.noVariants ? 'base' : 'unchecked', alternates: [] }));
  }
  let single: Set<number> | null = null;
  if (isSequence(seq)) {
    const set = (await getJson<Record<string, string>>('font-seqs.json', FAILURE))[seqKey(seq)];
    single = new Set(set ? expand(set) : []);
  }
  // The fonts are worth listing even if their alternate shapes can't be loaded.
  const alternates = seq.length === 1 ? await alternatesFor(seq[0]!).catch(() => null) : new Map<number, string[]>();
  return fonts.map((font) => ({
    font,
    support: !single || single.has(font.id) ? 'single' : 'pieces',
    alternates: alternates && (alternates.get(font.id) ?? []),
  }));
}
