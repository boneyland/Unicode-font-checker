import { createReadStream } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import cldr from 'cldr-annotations-full/annotations/en/annotations.json' with { type: 'json' };
import cldrDerived from 'cldr-annotations-derived-full/annotationsDerived/en/annotations.json' with { type: 'json' };
import type { CharInfo } from '../src/types.ts';
import { seqToString } from '../src/parse-input.ts';
import { source, UNICODE_VERSION } from './sources.ts';
import {
  parseEmojiTest, parseNameAliases, parseNames, parseNamesList, parseRanges, parseSpecialCasing, parseUnicodeData, parseUnihanLine,
} from './ucd-parse.ts';

const OUT = new URL('../public/data/', import.meta.url);
const ucd = await source('ucd');
const read = (file: string) => readFile(`${ucd}/${file}`, 'utf8');

const data = parseUnicodeData(await read('UnicodeData.txt'));
const names = parseNames(await read('extracted/DerivedName.txt'));
const namesList = parseNamesList(await read('NamesList.txt'));
const nameAliases = parseNameAliases(await read('NameAliases.txt'));
const casing = parseSpecialCasing(await read('SpecialCasing.txt'));

const perCp = (ranges: [number, number, string][]) => {
  const out = new Map<number, string>();
  for (const [from, to, value] of ranges) for (let cp = from; cp <= to; cp++) out.set(cp, value);
  return out;
};
const scripts = perCp(parseRanges(await read('Scripts.txt')));
const ages = perCp(parseRanges(await read('DerivedAge.txt')));

const han = new Map<number, NonNullable<CharInfo['han']>>();
const unihan = `${await source('unihan')}/Unihan_Readings.txt`;
for await (const line of createInterface({ input: createReadStream(unihan), crlfDelay: Infinity })) {
  const item = parseUnihanLine(line);
  if (!item) continue;
  const entry = han.get(item.cp) ?? {};
  entry[item.field] = item.value;
  han.set(item.cp, entry);
}

const hex = (cp: number) => cp.toString(16).toUpperCase().padStart(4, '0');
const shards = new Map<number, Record<string, Partial<CharInfo>>>();
for (const [cp, entry] of data) {
  if (entry.category === 'Cs' || entry.category === 'Co') continue;
  const listed = namesList.get(cp);
  const special = casing.get(cp);
  const record: Partial<CharInfo> = {
    name: names.get(cp)?.name ?? `<control-${hex(cp)}>`,
    script: (scripts.get(cp) ?? 'Unknown').replaceAll('_', ' '),
    category: entry.category,
    age: ages.get(cp) ?? null,
  };
  const aliases = [...new Set([...(nameAliases.get(cp) ?? []), ...(listed?.aliases ?? [])])];
  if (aliases.length) record.aliases = aliases;
  if (listed?.notes.length) record.notes = listed.notes;
  if (listed?.related.length) record.related = listed.related;
  if (entry.decomposition) record.decomposition = entry.decomposition;
  for (const key of ['upper', 'lower', 'title'] as const) {
    const to = special && !(special[key].length === 1 && special[key][0] === cp) ? special[key] : entry[key];
    if (to) record[key] = to;
  }
  const readings = han.get(cp);
  if (readings) record.han = readings;
  const shard = cp >> 10;
  if (!shards.has(shard)) shards.set(shard, {});
  shards.get(shard)![cp] = record;
}

await rm(new URL('chars/', OUT), { recursive: true, force: true });
await mkdir(new URL('chars/', OUT), { recursive: true });
for (const [shard, records] of shards) {
  await writeFile(new URL(`chars/${shard.toString(16)}.json`, OUT), JSON.stringify(records));
}
await writeFile(
  new URL('meta.json', OUT),
  JSON.stringify({ unicode: UNICODE_VERSION.replace(/\.0$/, ''), blocks: parseRanges(await read('Blocks.txt')), shards: [...shards.keys()] }),
);

type Annotations = Record<string, { default?: string[]; tts?: string[] }>;
const annotations: Annotations = { ...cldr.annotations.annotations, ...cldrDerived.annotationsDerived.annotations };
const emoji = parseEmojiTest(await readFile(await source('emoji-test'), 'utf8')).map((e) => ({
  ...e,
  keywords: annotations[seqToString(e.seq.filter((cp) => cp !== 0xfe0f))]?.default ?? [],
}));
await writeFile(new URL('emoji.json', OUT), JSON.stringify(emoji));
console.log(`${data.size} code points in ${shards.size} files, ${emoji.length} emoji`);
