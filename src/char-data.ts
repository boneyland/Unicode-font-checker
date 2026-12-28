import { getJson } from './data.ts';
import type { CharInfo, EmojiInfo, Seq } from './types.ts';

const FAILURE = 'Could not load character data';
interface Meta {
  unicode: string;
  blocks: [number, number, string][];
  shards: number[];
}

export function specialStatus(cp: number): CharInfo['status'] | null {
  if (cp >= 0xd800 && cp <= 0xdfff) return 'surrogate';
  if ((cp & 0xfffe) === 0xfffe || (cp >= 0xfdd0 && cp <= 0xfdef)) return 'noncharacter';
  if ((cp >= 0xe000 && cp <= 0xf8ff) || cp >= 0xf0000) return 'private';
  return null;
}

const SPECIAL = {
  surrogate: { label: 'surrogate', category: 'Cs' },
  noncharacter: { label: 'noncharacter', category: 'Cn' },
  private: { label: 'private-use', category: 'Co' },
  unassigned: { label: 'unassigned', category: 'Cn' },
} as const;

export async function loadChar(cp: number): Promise<CharInfo> {
  const meta = await getJson<Meta>('meta.json', FAILURE);
  const block = meta.blocks.find(([from, to]) => cp >= from && cp <= to)?.[2] ?? 'No block';
  const base = { cp, block, aliases: [], related: [], notes: [], unicodeVersion: meta.unicode };

  let status = specialStatus(cp);
  const shard = cp >> 10;
  if (!status && meta.shards.includes(shard)) {
    const records = await getJson<Record<string, Partial<CharInfo>>>(`chars/${shard.toString(16)}.json`, FAILURE);
    const record = records[cp];
    if (record) return { name: '', script: 'Unknown', category: 'Cn', age: null, ...base, ...record, status: 'assigned' };
  }
  status ??= 'unassigned';
  const { label, category } = SPECIAL[status as keyof typeof SPECIAL];
  const hex = cp.toString(16).toUpperCase().padStart(4, '0');
  return { ...base, name: `<${label}-${hex}>`, script: 'Unknown', category, age: null, status };
}

/** The name to show people: control characters have no formal name, only aliases. */
export function displayName(info: CharInfo): string {
  return info.category === 'Cc' && info.aliases[0] ? info.aliases[0] : info.name;
}

const emojiKey = (seq: Seq) => seq.filter((cp) => cp !== 0xfe0f).join();
let emojiIndex: Promise<Map<string, EmojiInfo>> | undefined;

export async function loadEmoji(seq: Seq): Promise<EmojiInfo | null> {
  emojiIndex ??= getJson<EmojiInfo[]>('emoji.json', FAILURE).then((list) => new Map(list.map((e) => [emojiKey(e.seq), e])));
  try {
    return (await emojiIndex).get(emojiKey(seq)) ?? null;
  } catch (e) {
    emojiIndex = undefined;
    throw e;
  }
}
