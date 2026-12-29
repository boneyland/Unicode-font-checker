/**
 * Builds the public font index.
 *   node scripts/build-fonts.ts            refresh data/font-coverage.json from Google Fonts, then build
 *   node scripts/build-fonts.ts --offline  build from the committed data/font-coverage.json
 */
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import subsetFont from 'subset-font';
import { isSequence, parseCoverage, requiredParts, seqKey, variantOf } from '../src/font-index.ts';
import { seqToString } from '../src/parse-input.ts';
import { openFace } from '../src/sfnt.ts';
import { changesShape, openAlternates, openShaper, openVariantShaper } from '../src/shaping.ts';
import type { EmojiInfo, PublicFont, Seq } from '../src/types.ts';
import { alternatesOf, buildAlternates, buildShards, plainFile, sliceMembers, toRanges, variantFor } from './font-shards.ts';
import { renameFont } from './rename-font.ts';
import { CACHE, source, type SourceName } from './sources.ts';
import { parseUnicodeData } from './ucd-parse.ts';

const OUT = new URL('../public/data/', import.meta.url);
const COVERAGE = new URL('../data/font-coverage.json', import.meta.url);
const LIST = 'https://fonts.google.com/metadata/fonts';
const DOWNLOAD = 'https://fonts.google.com/download/list?family=';
const CONCURRENCY = 6;
const TRIES = 3;
const MAX_DROP = 0.05;
const MAX_UNREAD = 0.05;
const LICENSES: Record<string, string> = { ofl: 'SIL Open Font License 1.1', apache2: 'Apache License 2.0', ufl: 'Ubuntu Font License 1.0' };

interface Family {
  family: string;
  category: string;
  color: boolean;
  license: string;
  variant?: string;
  coverage: string;
  /** Names of other shapes, such as "slashed", to the characters that have one. */
  alternates?: Record<string, string>;
}
interface Coverage {
  families: Family[];
  /** Emoji sequence to the families that draw it as one image. */
  sequences: Record<string, string[]>;
}

const readJson = async (url: URL) => JSON.parse(await readFile(url, 'utf8'));
const emojiSeqs: Seq[] = ((await readJson(new URL('emoji.json', OUT))) as EmojiInfo[])
  .map((e) => e.seq)
  .filter(isSequence);

/** Downloads something. Reading it is part of each try, because a connection can also break partway. */
async function get<T>(url: string, read: (res: Response) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'font-index-build' }, signal: AbortSignal.timeout(60_000) });
      if (!res.ok) throw new Error(`${res.status} ${url}`);
      return await read(res);
    } catch (e) {
      if (attempt === TRIES) throw e;
      await new Promise((r) => setTimeout(r, 1000 * attempt));
    }
  }
}

const getText = (url: string) => get(url, (res) => res.text());
const getBytes = (url: string) => get(url, (res) => res.arrayBuffer());

async function fontFile(family: string, variant?: string): Promise<ArrayBuffer> {
  const spec = encodeURIComponent(family) + (variant ? `:${variant}` : '');
  const css = await getText(`https://fonts.googleapis.com/css2?family=${spec}`);
  const urls = [...css.matchAll(/url\((https:[^)]+\.(?:ttf|otf))\)/g)];
  if (urls.length !== 1) throw new Error(`Expected one font file for ${family}, got ${urls.length}`);
  return getBytes(urls[0]![1]!);
}

async function readCharacterMap(data: ArrayBuffer | Buffer): Promise<number[]> {
  const { Blob, Face } = await import('harfbuzzjs');
  return Array.from(new Face(new Blob(data)).collectUnicodes());
}

/** Google's responses start with a line that stops them from running as a script. */
const parseGuarded = (text: string) => JSON.parse(text.replace(/^\)\]\}'\s*/, ''));

/** The file that people download. The web API's files have most of their alternate shapes removed. */
async function downloadedFile(family: string): Promise<ArrayBuffer> {
  const list = parseGuarded(await getText(DOWNLOAD + encodeURIComponent(family)));
  const url = plainFile(list.manifest?.fileRefs ?? []);
  if (!url) throw new Error(`No font file to download for ${family}`);
  return getBytes(url);
}

async function alternatesIn(data: ArrayBuffer, cps: number[]): Promise<Record<string, string>> {
  const blob = new Blob([data]);
  const face = await openFace(blob);
  if (!face.features.some(changesShape)) return {};
  const { labels, of } = await openAlternates(await face.shapingFont(blob, true));
  const found = new Map<string, number[]>();
  for (const cp of cps) {
    for (const label of of(cp)) {
      if (!found.has(label)) found.set(label, []);
      found.get(label)!.push(cp);
    }
  }
  return Object.fromEntries(labels().map((label) => [label, toRanges(found.get(label)!)]));
}

interface ListItem {
  family: string;
  category: string;
  fonts: Record<string, unknown>;
  colorCapabilities?: string[];
}

async function fetchFamily(item: ListItem, previous: Family | undefined, unread: string[]): Promise<Family> {
  const text = await getText(`${LIST}/${encodeURIComponent(item.family)}`);
  const detail = parseGuarded(text) as { coverage?: Record<string, string>; license?: string };
  const subsets = Object.values(detail.coverage ?? {}).filter(Boolean);
  if (!detail.coverage || !detail.license || !item.category || !Object.keys(item.fonts ?? {}).length) throw new Error(`Unexpected data for ${item.family}`);
  const variant = variantFor(Object.keys(item.fonts));
  // Google lists some families without coverage, so read those from the font itself.
  const cps = subsets.length
    ? subsets.flatMap(parseCoverage).flatMap(([a, b]) => Array.from({ length: b - a + 1 }, (_, i) => a + i))
    : await readCharacterMap(await fontFile(item.family, variant));
  if (!cps.length) throw new Error(`No characters in ${item.family}`);
  let alternates = alternatesOf(cps, previous?.alternates ?? {});
  try {
    alternates = await alternatesIn(await downloadedFile(item.family), [...new Set(cps)]);
  } catch (e) {
    // The font is still worth listing, with what the last refresh found.
    unread.push(item.family);
    console.warn(`${item.family}: alternate shapes not refreshed: ${(e as Error).message}`);
  }
  return {
    family: item.family,
    category: item.category,
    color: Boolean(item.colorCapabilities?.length),
    license: detail.license,
    ...(variant && { variant }),
    coverage: toRanges(cps),
    ...(Object.keys(alternates).length && { alternates }),
  };
}

function covers(coverage: string) {
  const ranges = parseCoverage(coverage);
  return (cp: number) => ranges.some(([a, b]) => cp >= a && cp <= b);
}

/** The keys of the emoji sequences that a font draws as one image. */
async function drawnSequences(name: string, has: (cp: number) => boolean, data: () => Promise<ArrayBuffer>): Promise<string[]> {
  if (![0x1f468, 0x1f1e6, 0x1f3f4, 0x20e3].some(has)) return [];
  const seqs = emojiSeqs.filter((seq) => requiredParts(seq).every(has));
  if (!seqs.length) return [];
  const drawn = seqs.filter(await openShaper(await data()));
  console.log(`${name}: draws ${drawn.length} of ${seqs.length} emoji sequences`);
  return drawn.map(seqKey);
}

async function shapeEmoji(families: Family[]): Promise<Coverage['sequences']> {
  const out: Coverage['sequences'] = {};
  for (const f of families) {
    for (const key of await drawnSequences(f.family, covers(f.coverage), () => fontFile(f.family, f.variant))) {
      (out[key] ??= []).push(f.family);
    }
  }
  return out;
}

async function refresh(): Promise<Coverage> {
  const list = (await get(LIST, (res) => res.json())).familyMetadataList;
  if (!Array.isArray(list) || list.length < 1000) throw new Error('Unexpected Google Fonts list');
  const previous: Coverage | null = await readJson(COVERAGE).catch(() => null);
  if (previous && list.length < previous.families.length * (1 - MAX_DROP)) {
    throw new Error(`Google Fonts shrank from ${previous.families.length} to ${list.length} families`);
  }
  const known = new Map(previous?.families.map((f) => [f.family, f]));
  const unread: string[] = [];
  const families: Family[] = [];
  let next = 0;
  const work = async () => {
    while (next < list.length) {
      const i = next++;
      families[i] = await fetchFamily(list[i], known.get(list[i].family), unread);
      if ((i + 1) % 400 === 0) console.log(`${i + 1} of ${list.length} families`);
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, work));
  if (unread.length > list.length * MAX_UNREAD) throw new Error(`Could not read the alternate shapes of ${unread.length} families`);
  families.sort((a, b) => (a.family < b.family ? -1 : 1));
  const sequences = await shapeEmoji(families);
  // One family per line keeps the monthly diffs readable.
  const lines = (items: string[]) => items.join(',\n');
  await mkdir(new URL('./', COVERAGE), { recursive: true });
  await writeFile(
    COVERAGE,
    `{"families":[\n${lines(families.map((f) => JSON.stringify(f)))}\n],\n"sequences":{\n${lines(
      Object.entries(sequences).map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`),
    )}\n}}\n`,
  );
  return { families, sequences };
}

const SELF: { source: SourceName; path: string; slug: string; rename?: string; font: Omit<PublicFont, 'id' | 'source'> }[] = [
  {
    source: 'unifont', path: '', slug: 'unifont',
    font: { family: 'GNU Unifont', category: 'Bitmap', color: false, license: LICENSES.ofl!, url: 'https://unifoundry.com/unifont/' },
  },
  {
    source: 'unifont-upper', path: '', slug: 'unifont-upper',
    font: { family: 'GNU Unifont Upper', category: 'Bitmap', color: false, license: LICENSES.ofl!, url: 'https://unifoundry.com/unifont/' },
  },
  {
    source: 'dejavu', path: '/DejaVuSans.ttf', slug: 'dejavu-sans',
    font: { family: 'DejaVu Sans', category: 'Sans Serif', color: false, license: 'Bitstream Vera License', url: 'https://dejavu-fonts.github.io/' },
  },
  ...['Jigmo2', 'Jigmo3'].map((family) => ({
    source: 'jigmo' as const, path: `/${family}.ttf`, slug: family.toLowerCase(),
    font: { family, category: 'Serif', color: false, license: 'CC0 1.0', url: 'https://kamichikoichi.github.io/jigmo/' },
  })),
  // Its license reserves the name "Plangothic", which changed copies such as these slices must not carry.
  ...(['p1', 'p2'] as const).map((part) => ({
    source: `plangothic-${part}` as const, path: '', slug: `plangothic-${part}`, rename: 'Font Checker Preview',
    font: {
      family: `Plangothic ${part.toUpperCase()}`, category: 'Sans Serif', color: false, license: LICENSES.ofl!,
      url: 'https://github.com/Fitzgerald-Porthmouth-Koenigsegg/Plangothic_Project',
    },
  })),
];

interface SelfHosted {
  font: Omit<PublicFont, 'id'>;
  coverage: string;
  sequences: string[];
  alternates: Record<string, string>;
}

/** Whether a font has any variants: listed in its character map, or one of Unicode's standard ones drawn by shaping. */
async function hasVariants(data: ArrayBuffer, has: (cp: number) => boolean): Promise<boolean> {
  if ((await openFace(new Blob([data]))).hasVariantTable) return true;
  const standard = (await readFile(`${await source('ucd')}/StandardizedVariants.txt`, 'utf8')).matchAll(/^([0-9A-F]+) ([0-9A-F]+);/gm);
  const variants = [...standard].map((m) => variantOf([parseInt(m[1]!, 16), parseInt(m[2]!, 16)])).filter((v) => v !== null);
  if (!variants.length) throw new Error('No standard variants found');
  const changes = await openVariantShaper(data);
  return variants.some(({ base, selector }) => has(base) && changes(base, selector));
}

/** Read from the pinned Unicode data, because Node's own can be older and lack the newest marks. */
const marks = [...parseUnicodeData(await readFile(`${await source('ucd')}/UnicodeData.txt`, 'utf8'))]
  .filter(([, { category }]) => category.startsWith('M')).map(([cp]) => cp);
if (!marks.length) throw new Error('No marks found');
const marksAndJoiners = new Set([0x200c, 0x200d, ...marks]);

const SLICES = `${CACHE}slices/`;
const digest = (...parts: (string | Buffer)[]) => parts.reduce((h, p) => h.update(p), createHash('sha256')).digest('hex');
const lockfile = await readFile(new URL('../package-lock.json', import.meta.url));

/** Cutting a large font takes minutes, so slices are kept until the font, its contents or the tools change. */
async function writeSlice(data: Buffer, fontKey: string, members: number[], out: URL) {
  const cached = `${SLICES}${digest(fontKey, members.join())}.woff2`;
  try {
    await copyFile(cached, out);
  } catch {
    const file = await subsetFont(data, seqToString(members), { targetFormat: 'woff2' });
    await writeFile(`${cached}.part`, file);
    await rename(`${cached}.part`, cached);
    await writeFile(out, file);
  }
}

async function sliceSelfHosted(self: (typeof SELF)[number]): Promise<SelfHosted> {
  const original = await readFile((await source(self.source)) + self.path);
  const data = self.rename ? renameFont(original, self.rename, self.font.license) : original;
  const cps = await readCharacterMap(data);
  const slices = sliceMembers(cps, marksAndJoiners);
  await mkdir(new URL(`font-files/${self.slug}/`, OUT), { recursive: true });
  await mkdir(SLICES, { recursive: true });
  const fontKey = digest(lockfile, data);
  for (const [shard, members] of slices) {
    await writeSlice(data, fontKey, members, new URL(`font-files/${self.slug}/${shard.toString(16)}.woff2`, OUT));
  }
  const file = `font-files/${self.slug}/{shard}.woff2`;
  const all = new Set(cps);
  const sequences = await drawnSequences(self.font.family, (cp) => all.has(cp), async () => new Uint8Array(data).buffer);
  // Checked rather than assumed, so that a later version with variants isn't said to have none.
  const variants = await hasVariants(new Uint8Array(data).buffer, (cp) => all.has(cp));
  const shared = toRanges(cps.filter((cp) => marksAndJoiners.has(cp)));
  const font = {
    ...self.font, source: 'self' as const, file, slices: [...slices.keys()],
    ...(shared && { shared }), ...(!variants && { noVariants: true }),
  };
  return { font, coverage: toRanges(cps), sequences, alternates: await alternatesIn(new Uint8Array(data).buffer, cps) };
}

const { families, sequences } = process.argv.includes('--offline') ? ((await readJson(COVERAGE)) as Coverage) : await refresh();

await rm(new URL('fonts/', OUT), { recursive: true, force: true });
await rm(new URL('alternates/', OUT), { recursive: true, force: true });
await rm(new URL('font-files/', OUT), { recursive: true, force: true });
await mkdir(new URL('fonts/', OUT), { recursive: true });
await mkdir(new URL('alternates/', OUT), { recursive: true });

const fonts: Omit<PublicFont, 'id'>[] = families.map((f) => ({
  family: f.family,
  category: f.category,
  color: f.color,
  license: LICENSES[f.license] ?? f.license,
  ...(f.variant && { variant: f.variant }),
  source: 'google',
  url: `https://fonts.google.com/specimen/${encodeURIComponent(f.family).replaceAll('%20', '+')}`,
}));
const coverage = families.map((f) => parseCoverage(f.coverage));
const alternates = families.map((f) => f.alternates ?? {});
for (const self of SELF) {
  const built = await sliceSelfHosted(self);
  fonts.push(built.font);
  coverage.push(parseCoverage(built.coverage));
  alternates.push(built.alternates);
  for (const key of built.sequences) (sequences[key] ??= []).push(built.font.family);
}

const shards = buildShards(coverage);
for (const [shard, content] of buildAlternates(shards, alternates)) {
  await writeFile(new URL(`alternates/${shard.toString(16)}.json`, OUT), JSON.stringify(content));
}
for (const [shard, content] of shards) {
  await writeFile(new URL(`fonts/${shard.toString(16)}.json`, OUT), JSON.stringify(content));
}
await writeFile(new URL('font-shards.json', OUT), JSON.stringify([...shards.keys()]));
await writeFile(new URL('fonts.json', OUT), JSON.stringify(fonts.map((f, id) => ({ id, ...f }))));
const idOf = new Map(fonts.map((f, id) => [f.family, id]));
const seqIds = Object.entries(sequences).map(([key, names]) => [key, toRanges(names.map((n) => idOf.get(n)!))]);
await writeFile(new URL('font-seqs.json', OUT), JSON.stringify(Object.fromEntries(seqIds)));
console.log(`${fonts.length} fonts, ${shards.size} index files, ${seqIds.length} emoji sequences`);
