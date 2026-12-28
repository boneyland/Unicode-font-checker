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

const LEADS = ['G', 'GG', 'N', 'D', 'DD', 'R', 'M', 'B', 'BB', 'S', 'SS', '', 'J', 'JJ', 'C', 'K', 'T', 'P', 'H'];
const VOWELS = [
  'A', 'AE', 'YA', 'YAE', 'EO', 'E', 'YEO', 'YE', 'O', 'WA', 'WAE', 'OE', 'YO', 'U', 'WEO', 'WE', 'WI', 'YU', 'EU', 'YI', 'I',
];
const TAILS = [
  '', 'G', 'GG', 'GS', 'N', 'NJ', 'NH', 'D', 'L', 'LG', 'LM', 'LB', 'LS', 'LT', 'LP', 'LH', 'M', 'B', 'BS', 'S', 'SS', 'NG',
  'J', 'C', 'K', 'T', 'P', 'H',
];
let syllables: SearchEntry[] | undefined;

/** The 11,172 Korean syllables, named by rule. They are left out of the index file. */
function koreanSyllables(): SearchEntry[] {
  return LEADS.flatMap((lead) => VOWELS.flatMap((vowel) => TAILS.map((tail) => lead + vowel + tail))).map((sound, i) => {
    const words = ` hangul syllable ${sound.toLowerCase()}`;
    return { seq: [0xac00 + i], name: `HANGUL SYLLABLE ${sound}`, nameWords: words, allWords: words };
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
  // Only on request, or a search for "syllable" would find little else.
  const all = words.includes(' hangul') ? entries.concat((syllables ??= koreanSyllables())) : entries;
  for (const entry of all) {
    if (!words.every((w) => entry.allWords.includes(w))) continue;
    const rank = entry.nameWords === whole ? 0 : words.every((w) => entry.nameWords.includes(w)) ? 1 : 2;
    hits.push({ entry, rank });
  }
  hits.sort((a, b) => a.rank - b.rank || compareSeq(a.entry.seq, b.entry.seq));
  return hits.map(({ entry }) => ({ seq: entry.seq, name: entry.name }));
}
