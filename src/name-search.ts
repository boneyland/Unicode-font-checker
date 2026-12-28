import type { SearchHit, Seq } from './types.ts';

export interface SearchEntry {
  seq: Seq;
  name: string;
  /** Normalized with a space before every word, so ' foo' finds words starting with foo. */
  nameWords: string;
  allWords: string;
}

const normalize = (text: string) => ` ${text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()}`;

/** One entry per line: hex sequence, name, aliases, keywords, separated by tabs. */
export function parseIndex(text: string): SearchEntry[] {
  return text.split('\n').filter(Boolean).map((line) => {
    const [hex, name, aliases, keywords] = line.split('\t') as [string, string, string, string];
    const nameWords = normalize(name);
    return {
      seq: hex.split('-').map((h) => parseInt(h, 16)),
      name,
      nameWords,
      allWords: nameWords + (aliases || keywords ? normalize(`${aliases} ${keywords}`) : ''),
    };
  });
}

function compareSeq(a: Seq, b: Seq): number {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (a[i] !== b[i]) return a[i]! - b[i]!;
  }
  return a.length - b.length;
}

export function searchNames(entries: SearchEntry[], query: string): SearchHit[] {
  const whole = normalize(query);
  if (whole === ' ') return [];
  const words = whole.trim().split(' ').map((w) => ` ${w}`);
  const hits: { entry: SearchEntry; rank: number }[] = [];
  for (const entry of entries) {
    if (!words.every((w) => entry.allWords.includes(w))) continue;
    const rank = entry.nameWords === whole ? 0 : words.every((w) => entry.nameWords.includes(w)) ? 1 : 2;
    hits.push({ entry, rank });
  }
  hits.sort((a, b) => a.rank - b.rank || compareSeq(a.entry.seq, b.entry.seq));
  return hits.map(({ entry }) => ({ seq: entry.seq, name: entry.name }));
}
