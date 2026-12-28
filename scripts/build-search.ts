import { readdir, readFile, writeFile } from 'node:fs/promises';
import type { CharInfo, EmojiInfo } from '../src/types.ts';
import { source } from './sources.ts';
import { parseNames } from './ucd-parse.ts';

const DATA = new URL('../public/data/', import.meta.url);
const json = async (path: string) => JSON.parse(await readFile(new URL(path, DATA), 'utf8'));
const hexSeq = (seq: number[]) => seq.map((cp) => cp.toString(16).toUpperCase().padStart(4, '0')).join('-');
const key = (seq: number[]) => seq.filter((cp) => cp !== 0xfe0f).join();

const names = parseNames(await readFile(`${await source('ucd')}/extracted/DerivedName.txt`, 'utf8'));
const emoji = new Map(((await json('emoji.json')) as EmojiInfo[]).map((e) => [key(e.seq), e]));

const clean = (items: string[]) => items.map((s) => s.replace(/[\t\n|]/g, ' ')).join('|');
const lines: string[] = [];
const shards = (await readdir(new URL('chars/', DATA))).sort((a, b) => parseInt(a, 16) - parseInt(b, 16));
for (const file of shards) {
  const records = (await json(`chars/${file}`)) as Record<string, Partial<CharInfo>>;
  for (const [id, record] of Object.entries(records)) {
    const cp = Number(id);
    if (names.get(cp)?.generated) continue;
    const aliases = [...(record.aliases ?? [])];
    // Control characters have no formal name, so their first alias stands in.
    const name = record.category === 'Cc' && aliases[0] ? aliases.shift()! : record.name!;
    const e = emoji.get(String(cp));
    emoji.delete(String(cp));
    lines.push([hexSeq([cp]), name, clean(aliases), clean(e ? [e.name, ...e.keywords] : [])].join('\t'));
  }
}
for (const e of emoji.values()) lines.push([hexSeq(e.seq), e.name, '', clean(e.keywords)].join('\t'));
await writeFile(new URL('search.txt', DATA), `${lines.join('\n')}\n`);
console.log(`${lines.length} searchable entries`);
