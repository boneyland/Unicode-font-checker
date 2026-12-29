import { readdir, readFile, stat } from 'node:fs/promises';
import { expect, test } from 'vitest';
import { parseCoverage, publicFontsFor } from '../../src/font-index.ts';
import { stringToSeq } from '../../src/parse-input.ts';
import type { PublicFont } from '../../src/types.ts';
import { serveFiles } from './file-fetch.ts';

serveFiles();
const DATA = new URL('../../public/data/', import.meta.url);
const matches = async (text: string) => new Map((await publicFontsFor(stringToSeq(text))).map((m) => [m.font.family, m]));

test('there are over 1,900 fonts with licenses and links', async () => {
  const fonts = (await (await fetch('./data/fonts.json')).json()) as PublicFont[];
  expect(fonts.length).toBeGreaterThan(1900);
  expect(fonts.filter((f) => !f.license || !f.url || !f.category)).toEqual([]);
  expect(fonts.map((f) => f.id)).toEqual(fonts.map((_, i) => i));
});
test('😀', async () => {
  const m = await matches('😀');
  expect(m.get('Noto Color Emoji')?.font.color).toBe(true);
  expect(m.get('Noto Emoji')?.font.color).toBe(false);
  expect(m.has('Roboto')).toBe(false);
});
test.each(['👩🏽‍🚀', '🇲🇾', '1️⃣', '🏴󠁧󠁢󠁥󠁮󠁧󠁿'])('Noto Color Emoji draws %s as one image', async (text) => {
  expect((await matches(text)).get('Noto Color Emoji')?.support).toBe('single');
});
test('GNU Unifont draws keycaps as one image', async () => {
  const m = await Promise.all([...'0123456789#*'].map((c) => matches(`${c}\ufe0f\u20e3`)));
  expect(m.map((x) => x.get('GNU Unifont')?.support)).toEqual(Array(12).fill('single'));
});
test('Unifont has only the pieces of a flag', async () => {
  expect((await matches('🇲🇾')).get('GNU Unifont Upper')?.support).toBe('pieces');
});
test('a font with a black flag does not draw England', async () => {
  const m = await matches('\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}');
  expect(m.get('GNU Unifont Upper')?.support).toBe('pieces');
  expect(m.get('Noto Color Emoji')?.support).toBe('single');
});
test('selectors and non-joiners do not hide fonts', async () => {
  expect([...(await matches('\u845B\u{E0100}')).keys()]).toEqual([...(await matches('\u845B')).keys()]);
  expect([...(await matches('\u06CC\u200C')).keys()]).toEqual([...(await matches('\u06CC')).keys()]);
});
test('variants: GNU Unifont and DejaVu Sans have none, and Google Fonts are not checked', async () => {
  const kanji = await matches('\u845B\u{E0100}');
  expect(kanji.get('GNU Unifont')?.support).toBe('base');
  expect(kanji.get('Noto Sans JP')?.support).toBe('unchecked');
  expect((await matches('\u2268\ufe00')).get('DejaVu Sans')?.support).toBe('base');
  expect((await matches('\u1820\u180b')).get('GNU Unifont')?.support).toBe('unchecked');
});
test('alternate shapes come from the files that people download', async () => {
  const zero = await matches('0');
  expect(zero.get('Fira Code')?.alternates).toContain('slashed');
  expect(zero.get('Roboto')?.alternates).toContain('old-style');
  expect(zero.get('Inter')?.alternates).toContain('slashed');
  // Not which ones: fonts rename and add them, and that must not stop the monthly refresh.
  expect((await matches('a')).get('Inter')?.alternates).not.toEqual([]);
  expect(zero.get('GNU Unifont')?.alternates).toEqual([]);
});
test('A', async () => expect((await matches('A')).has('Roboto')).toBe(true));
test('中', async () => {
  const m = await matches('中');
  expect(m.has('Noto Sans SC')).toBe(true);
  expect(m.has('Roboto')).toBe(false);
});
test('☃', async () => {
  const m = await matches('☃');
  expect(m.has('GNU Unifont')).toBe(true);
  expect(m.has('DejaVu Sans')).toBe(true);
});
test('rare Chinese characters', async () => {
  const [extB, extJ] = [await matches('\u{26116}'), await matches('\u{323B0}')];
  expect([...extB.keys()]).toEqual(['Jigmo2', 'Plangothic P1']);
  expect([...extJ.keys()]).toEqual(expect.arrayContaining(['Jigmo3', 'Plangothic P2']));
});
test('Plangothic slices do not carry its reserved name', async () => {
  const slice = new Uint8Array(await readFile(new URL('font-files/plangothic-p1/98.woff2', DATA)));
  const { default: subsetFont } = await import('subset-font');
  const sfnt = await subsetFont(Buffer.from(slice), '\u{26116}', { targetFormat: 'sfnt' });
  const has = (text: string) => sfnt.includes(text) || sfnt.includes(Buffer.from(text, 'utf16le').swap16());
  expect(has('Font Checker Preview')).toBe(true);
  expect(has('Plangothic')).toBe(false);
  expect(has('遍黑')).toBe(false);
});
test('unassigned code points have no fonts', async () => {
  expect(await publicFontsFor([0x50000])).toEqual([]);
});
test('no index file is over 500 KB', async () => {
  for (const dir of ['fonts/', 'alternates/']) {
    for (const f of await readdir(new URL(dir, DATA))) {
      expect((await stat(new URL(dir + f, DATA))).size, dir + f).toBeLessThan(500_000);
    }
  }
});
test('slices share marks that are newer than Node', async () => {
  const fonts = (await (await fetch('./data/fonts.json')).json()) as PublicFont[];
  const shared = (family: string) => parseCoverage(fonts.find((f) => f.family === family)!.shared!);
  const has = (family: string, cp: number) => shared(family).some(([from, to]) => cp >= from && cp <= to);
  expect([0x301, 0x200d, 0x1ade].map((cp) => has('GNU Unifont', cp))).toEqual([true, true, true]);
  expect(has('GNU Unifont Upper', 0x10ef9)).toBe(true);
  expect(has('GNU Unifont', 0x61)).toBe(false);
});
test('every slice of a self-hosted font exists', async () => {
  const fonts = (await (await fetch('./data/fonts.json')).json()) as PublicFont[];
  const self = fonts.filter((f) => f.source === 'self');
  expect(self.map((f) => f.family)).toEqual(['GNU Unifont', 'GNU Unifont Upper', 'DejaVu Sans', 'Jigmo2', 'Jigmo3', 'Plangothic P1', 'Plangothic P2']);
  for (const f of self) for (const s of f.slices!) await stat(new URL(f.file!.replace('{shard}', s.toString(16)), DATA));
});
