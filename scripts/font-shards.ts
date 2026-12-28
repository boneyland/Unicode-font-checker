import type { FontShard } from '../src/font-index.ts';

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

/** The css2 axis spec for a family without a regular style, from keys such as "300" and "700i". */
export function variantFor(styles: string[]): string | undefined {
  if (styles.includes('400')) return undefined;
  const upright = styles.find((s) => !s.endsWith('i'));
  if (upright) return `wght@${upright}`;
  const weight = parseInt(styles[0]!, 10);
  return weight === 400 ? 'ital@1' : `ital,wght@1,${weight}`;
}
