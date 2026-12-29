import { parseCoverage, type AlternatesShard, type FontShard } from '../src/font-index.ts';

export function toRanges(values: Iterable<number>): string {
  const sorted = [...new Set(values)].sort((a, b) => a - b);
  const out: string[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const from = sorted[i]!;
    while (sorted[i + 1] === sorted[i]! + 1) i++;
    out.push(sorted[i] === from ? `${from}` : `${from}-${sorted[i]}`);
  }
  return out.join(',');
}

/** Inverts per-font coverage (font id is the array index) into one file per 256 code points. */
export function buildShards(coverage: [number, number][][]): Map<number, FontShard> {
  const fontsByCp = new Map<number, number[]>();
  coverage.forEach((ranges, id) => {
    for (const [from, to] of ranges) {
      for (let cp = from; cp <= to; cp++) {
        const ids = fontsByCp.get(cp);
        if (!ids) fontsByCp.set(cp, [id]);
        else if (ids.at(-1) !== id) ids.push(id);
      }
    }
  });
  const shards = new Map<number, FontShard>();
  const seen = new Map<number, Map<string, number>>();
  for (const [cp, ids] of fontsByCp) {
    const key = cp >> 8;
    if (!shards.has(key)) {
      shards.set(key, { sets: [], map: {} });
      seen.set(key, new Map());
    }
    const shard = shards.get(key)!;
    const known = seen.get(key)!;
    const set = toRanges(ids);
    if (!known.has(set)) known.set(set, shard.sets.push(set) - 1);
    shard.map[cp] = known.get(set)!;
  }
  return shards;
}

const expand = (ranges: string) => parseCoverage(ranges).flatMap(([a, b]) => Array.from({ length: b - a + 1 }, (_, i) => a + i));

/** Only the alternate shapes of these characters. */
export function alternatesOf(cps: Iterable<number>, alternates: Record<string, string>): Record<string, string> {
  const wanted = new Set(cps);
  return Object.fromEntries(Object.entries(alternates)
    .map(([label, chars]) => [label, toRanges(expand(chars).filter((cp) => wanted.has(cp)))])
    .filter(([, chars]) => chars));
}

/**
 * Each font's alternate shapes (label to range-encoded characters; font id is the array index), in one file per 256 code
 * points. They are apart from the shards, which sequences need too. Marks the shards that have such a file.
 */
export function buildAlternates(shards: Map<number, FontShard>, alternates: Record<string, string>[]): Map<number, AlternatesShard> {
  const fontsByShapes = new Map<number, Map<string, number[]>>();
  alternates.forEach((labels, id) => {
    const own = new Map<number, Record<string, string>>();
    for (const [label, chars] of Object.entries(labels)) {
      for (const [key, members] of Map.groupBy(expand(chars), (cp) => cp >> 8)) {
        if (!own.has(key)) own.set(key, {});
        own.get(key)![label] = toRanges(members);
      }
    }
    for (const [key, shapes] of own) {
      if (!fontsByShapes.has(key)) fontsByShapes.set(key, new Map());
      const known = fontsByShapes.get(key)!;
      const text = JSON.stringify(shapes);
      known.set(text, [...(known.get(text) ?? []), id]);
    }
  });
  const files = new Map<number, AlternatesShard>();
  for (const [key, known] of fontsByShapes) {
    shards.get(key)!.hasAlternates = true;
    files.set(key, [...known].map(([text, ids]) => [toRanges(ids), JSON.parse(text)]));
  }
  return files;
}

/** The file in a family's download to read alternate shapes from: its regular style, or else an upright one. */
export function plainFile(files: { filename: string; url: string }[]): string | undefined {
  const rank = (name: string) => (/-Regular\./.test(name) ? 0 : /Italic/.test(name) ? 2 : 1);
  // A shorter name has fewer qualifiers: Roboto-Regular before Roboto_Condensed-Regular.
  return files.filter((f) => /\.(ttf|otf)$/.test(f.filename))
    .sort((a, b) => rank(a.filename) - rank(b.filename) || a.filename.length - b.filename.length)[0]?.url;
}

/**
 * Splits a font's characters into slices of 1,024 code points. The shared ones that it has, marks and joiners, go in
 * every slice, because a browser only places a mark on a letter, or joins two characters, when all of them come from the
 * same file.
 */
export function sliceMembers(cps: number[], shared: Set<number>): Map<number, number[]> {
  const inAll = cps.filter((cp) => shared.has(cp));
  const slices = Map.groupBy(cps, (cp) => cp >> 10);
  for (const [slice, members] of slices) slices.set(slice, [...new Set([...members.filter((cp) => !shared.has(cp)), ...inAll])]);
  return slices;
}

/** The css2 axis spec for a family without a regular style, from keys such as "300" and "700i". */
export function variantFor(styles: string[]): string | undefined {
  if (styles.includes('400')) return undefined;
  const upright = styles.find((s) => !s.endsWith('i'));
  if (upright) return `wght@${upright}`;
  const weight = parseInt(styles[0]!, 10);
  return weight === 400 ? 'ital@1' : `ital,wght@1,${weight}`;
}
