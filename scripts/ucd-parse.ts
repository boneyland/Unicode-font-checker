import type { Seq } from '../src/types.ts';

export interface UnicodeDataEntry {
  category: string;
  decomposition?: { type: string; to: Seq };
  upper?: Seq;
  lower?: Seq;
  title?: Seq;
}

export const parseSeq = (text: string): Seq => text.trim().split(/\s+/).map((h) => parseInt(h, 16));

/** Lines of a UCD file without comments or blanks, split into trimmed fields. */
export function* fields(text: string): Generator<string[]> {
  for (const raw of text.split('\n')) {
    const line = raw.split('#', 1)[0]!.trim();
    if (line) yield line.split(';').map((f) => f.trim());
  }
}

export function parseRanges(text: string): [number, number, string][] {
  return Array.from(fields(text), ([range, value]) => {
    const [from, to] = range!.split('..').map((h) => parseInt(h, 16));
    return [from!, to ?? from!, value!];
  });
}

export function parseUnicodeData(text: string): Map<number, UnicodeDataEntry> {
  const out = new Map<number, UnicodeDataEntry>();
  let first = 0;
  for (const f of fields(text)) {
    const cp = parseInt(f[0]!, 16);
    const entry: UnicodeDataEntry = { category: f[2]! };
    if (f[1]!.endsWith(', First>')) {
      first = cp;
      continue;
    }
    if (f[1]!.endsWith(', Last>')) {
      for (let c = first; c <= cp; c++) out.set(c, entry);
      continue;
    }
    if (f[5]) {
      const m = /^(?:<(\w+)> )?(.+)$/.exec(f[5])!;
      entry.decomposition = { type: m[1] ?? 'canonical', to: parseSeq(m[2]!) };
    }
    if (f[12]) entry.upper = parseSeq(f[12]);
    if (f[13]) entry.lower = parseSeq(f[13]);
    if (f[14] && f[14] !== f[12]) entry.title = parseSeq(f[14]);
    out.set(cp, entry);
  }
  return out;
}

export function parseNames(text: string): Map<number, { name: string; generated: boolean }> {
  const out = new Map<number, { name: string; generated: boolean }>();
  for (const [from, to, pattern] of parseRanges(text)) {
    for (let cp = from; cp <= to; cp++) {
      const name = pattern.replace('*', cp.toString(16).toUpperCase().padStart(4, '0'));
      out.set(cp, { name, generated: pattern.endsWith('*') || pattern.startsWith('HANGUL SYLLABLE ') });
    }
  }
  return out;
}

export interface NamesListEntry {
  aliases: string[];
  notes: string[];
  related: number[];
}

export function parseNamesList(text: string): Map<number, NamesListEntry> {
  const out = new Map<number, NamesListEntry>();
  let cp: number | null = null;
  for (const line of text.split('\n')) {
    const head = /^([0-9A-F]{4,6})\t/.exec(line);
    if (head) {
      cp = parseInt(head[1]!, 16);
      continue;
    }
    if (!line.startsWith('\t')) {
      cp = null;
      continue;
    }
    const item = /^\t([=*x]) (.+)$/.exec(line);
    if (cp === null || !item) continue;
    let entry = out.get(cp);
    if (!entry) out.set(cp, (entry = { aliases: [], notes: [], related: [] }));
    const value = item[2]!.trim();
    if (item[1] === '=') entry.aliases.push(value);
    else if (item[1] === '*') entry.notes.push(value);
    else {
      const ref = /([0-9A-F]{4,6})\)?$/.exec(value);
      if (ref) entry.related.push(parseInt(ref[1]!, 16));
    }
  }
  return out;
}

export function parseNameAliases(text: string): Map<number, string[]> {
  const out = new Map<number, string[]>();
  for (const [hex, alias] of fields(text)) {
    const cp = parseInt(hex!, 16);
    out.set(cp, [...(out.get(cp) ?? []), alias!]);
  }
  return out;
}

export function parseSpecialCasing(text: string): Map<number, { lower: Seq; title: Seq; upper: Seq }> {
  const out = new Map<number, { lower: Seq; title: Seq; upper: Seq }>();
  for (const [hex, lower, title, upper, condition] of fields(text)) {
    if (condition) continue;
    out.set(parseInt(hex!, 16), { lower: parseSeq(lower!), title: parseSeq(title!), upper: parseSeq(upper!) });
  }
  return out;
}

const UNIHAN_FIELDS = {
  kDefinition: 'definition', kMandarin: 'mandarin', kCantonese: 'cantonese', kJapanese: 'japanese', kHangul: 'korean',
} as const;
export type HanField = (typeof UNIHAN_FIELDS)[keyof typeof UNIHAN_FIELDS];

export function parseUnihanLine(line: string): { cp: number; field: HanField; value: string } | null {
  const [cp, key, value] = line.split('\t');
  const field = UNIHAN_FIELDS[key as keyof typeof UNIHAN_FIELDS];
  if (!field || !value) return null;
  return { cp: parseInt(cp!.slice(2), 16), field, value: field === 'korean' ? value.replace(/:\w+/g, '') : value };
}

export interface EmojiTestEntry {
  seq: Seq;
  name: string;
  version: string;
  group: string;
  subgroup: string;
}

export function parseEmojiTest(text: string): EmojiTestEntry[] {
  const out: EmojiTestEntry[] = [];
  let group = '';
  let subgroup = '';
  for (const line of text.split('\n')) {
    const heading = /^# (group|subgroup): (.+)$/.exec(line);
    if (heading) {
      if (heading[1] === 'group') group = heading[2]!;
      else subgroup = heading[2]!;
      continue;
    }
    const m = /^([0-9A-F ]+?)\s*; (?:fully-qualified|component)\s*# \S+ E(\S+) (.+)$/.exec(line);
    if (m) out.push({ seq: parseSeq(m[1]!), name: m[3]!.trim(), version: m[2]!, group, subgroup });
  }
  return out;
}
