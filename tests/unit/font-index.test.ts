import { afterEach, expect, test, vi } from 'vitest';
import { alternatesOf, buildAlternates, buildShards, plainFile, sliceMembers, toRanges, variantFor } from '../../scripts/font-shards.ts';
import { isSequence, isVariant, parseCoverage, publicFontsFor, requiredParts } from '../../src/font-index.ts';
import type { PublicFont } from '../../src/types.ts';

afterEach(() => vi.unstubAllGlobals());

test('parseCoverage reads values and ranges', () => {
  expect(parseCoverage('32,160-162')).toEqual([[32, 32], [160, 162]]);
});
test.each(['5-2', 'x', '1,', '', '1114112', '1-2-3'])('parseCoverage rejects %j', (text) => {
  expect(() => parseCoverage(text)).toThrow();
});
test('toRanges sorts and merges', () => expect(toRanges([5, 1, 2, 3, 3])).toBe('1-3,5'));
test('toRanges and parseCoverage agree', () => {
  expect(parseCoverage(toRanges([1, 2, 9]))).toEqual([[1, 2], [9, 9]]);
});

const fonts: PublicFont[] = ['Heart', 'Woman', 'Both'].map((family, id) => ({
  id, family, category: 'Display', color: false, license: 'OFL', source: 'google', url: '',
}));
const shards = buildShards(['10084', '128105', '10084,128105,128640'].map(parseCoverage));
const alternates = buildAlternates(shards, [{ slashed: '10084' }, {}, { slashed: '128105', 'old-style': '10084,128105' }]);

function serve(missing: string[] = [], extra: Record<number, Partial<PublicFont>> = {}) {
  vi.stubGlobal('fetch', async (url: string) => {
    const path = url.replace('./data/', '');
    if (missing.includes(path)) return new Response('', { status: 500 });
    const files: Record<string, unknown> = {
      'fonts.json': fonts.map((f) => ({ ...f, ...extra[f.id] })),
      'font-shards.json': [...shards.keys()],
      'font-seqs.json': { '1F469-200D-1F680': '2' },
      ...Object.fromEntries([...shards].map(([k, v]) => [`fonts/${k.toString(16)}.json`, v])),
      ...Object.fromEntries([...alternates].map(([k, v]) => [`alternates/${k.toString(16)}.json`, v])),
    };
    return path in files ? Response.json(files[path]) : new Response('', { status: 404 });
  });
}
const list = async (seq: number[]) => (await publicFontsFor(seq)).map((m) => `${m.font.family}:${m.support}`);

test('publicFontsFor', async () => {
  serve(['fonts/27.json']);
  await expect(list([0x2764])).rejects.toThrow('Could not load the font index');
  serve();
  expect(await list([0x2764])).toEqual(['Heart:single', 'Both:single']);
  expect(await list([0x2764, 0xfe0f])).toEqual(['Heart:single', 'Both:single']);
  expect(await list([0x1f469, 0x200d, 0x1f680])).toEqual(['Both:single']);
  expect(await list([0x1f469, 0x2764])).toEqual(['Both:pieces']);
  expect(await list([0x1f469, 0xfe00])).toEqual(['Woman:unchecked', 'Both:unchecked']);
  serve([], { 0: { noVariants: true } });
  vi.resetModules();
  const fresh = await import('../../src/font-index.ts');
  expect((await fresh.publicFontsFor([0x2764, 0xfe00])).map((m) => m.support)).toEqual(['base', 'unchecked']);
  expect((await fresh.publicFontsFor([0x2764, 0x180b])).map((m) => m.support)).toEqual(['unchecked', 'unchecked']);
  serve();
  expect(await list([0x1f469, 0x200c])).toEqual(['Woman:single', 'Both:single']);
  expect(await list([0x1f469, 0xe0067, 0xe007f])).toEqual(['Woman:pieces', 'Both:pieces']);
  expect(await list([0x200d])).toEqual([]);
  expect(await list([0x50000])).toEqual([]);
});

test('alternate shapes belong to one font and one character', async () => {
  serve();
  const list = async (seq: number[]) => (await publicFontsFor(seq)).map((m) => m.alternates);
  expect(await list([0x2764])).toEqual([['slashed'], ['old-style']]);
  expect(await list([0x1f469])).toEqual([[], ['slashed', 'old-style']]);
  expect(await list([0x1f469, 0x2764])).toEqual([[]]);
  // Only a single character that may have some needs the file with them.
  serve(['alternates/27.json', 'alternates/1f4.json', 'alternates/1f6.json']);
  expect(await list([0x1f469, 0x2764])).toEqual([[]]);
  expect(await list([0x1f680])).toEqual([[]]);
});

test('fonts are still listed when their alternate shapes fail to load', async () => {
  vi.resetModules();
  const fresh = await import('../../src/font-index.ts');
  serve(['alternates/27.json']);
  expect((await fresh.publicFontsFor([0x2764])).map((m) => [m.font.family, m.alternates])).toEqual([['Heart', null], ['Both', null]]);
  serve();
  expect((await fresh.publicFontsFor([0x2764])).map((m) => m.alternates)).toEqual([['slashed'], ['old-style']]);
});

test('alternate shapes kept from an earlier build are only those of characters that the font still has', () => {
  expect(alternatesOf([48, 50, 65], { slashed: '48', 'old-style': '48-57', 'small caps': '97-122' })).toEqual({ slashed: '48', 'old-style': '48,50' });
});

test('alternate shapes are read from the regular style, or else an upright one', () => {
  const pick = (...names: string[]) => plainFile(names.map((filename) => ({ filename, url: filename })));
  expect(pick('OFL.txt', 'static/Roboto_Condensed-Regular.ttf', 'static/Roboto-Thin.ttf', 'static/Roboto-Regular.ttf')).toBe('static/Roboto-Regular.ttf');
  expect(pick('Buda-LightItalic.ttf', 'Buda-Light.ttf')).toBe('Buda-Light.ttf');
  expect(pick('Molle-Italic.ttf')).toBe('Molle-Italic.ttf');
  expect(pick('OFL.txt')).toBeUndefined();
});

test('selectors, joiners and tags need no glyph', () => {
  for (const cp of [0x200c, 0x200d, 0xfe00, 0xfe0f, 0xe0100, 0xe01ef, 0x180b, 0x180f, 0xe0067]) {
    expect(requiredParts([0x41, cp])).toEqual([0x41]);
    expect(requiredParts([cp])).toEqual([cp]);
  }
});
test('kinds of sequence', () => {
  expect([[0x41], [0x2764, 0xfe0f], [0x1f3f4, 0xe0067, 0xe007f], [0x65, 0x301]].map(isSequence)).toEqual([false, false, true, true]);
  expect([[0x41], [0x2764, 0xfe0f], [0x845b, 0xe0100], [0x2268, 0xfe00]].map(isVariant)).toEqual([false, false, true, true]);
});

test.each([
  [['400', '700'], undefined], [['300', '700'], 'wght@300'], [['700'], 'wght@700'], [['400i'], 'ital@1'], [['300i'], 'ital,wght@1,300'],
])('variantFor %j', (keys, want) => expect(variantFor(keys)).toBe(want));

test('every slice of a font has all of its marks and joiners', () => {
  // Which characters are marks is up to the caller: U+1ADE is too new for Node 22.
  const shared = [0x301, 0x200d, 0x20d7, 0xfe0f, 0x1ade];
  const slices = sliceMembers([0x41, ...shared, 0x4e2d], new Set([...shared, 0x302]));
  expect(slices.get(0)).toEqual([0x41, ...shared]);
  expect(slices.get(0x4e2d >> 10)).toEqual([0x4e2d, ...shared]);
  expect([...slices.keys()].sort((a, b) => a - b)).toEqual([0, 0x6, 0x8, 0x13, 0x3f]);
});
