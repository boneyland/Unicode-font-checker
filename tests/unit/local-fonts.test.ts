import { readFile } from 'node:fs/promises';
import { afterEach, expect, test, vi } from 'vitest';
import { source } from '../../scripts/sources.ts';
import { alternatesFont, faceWith, LETTERS, shapedVariantFont, u32, VARIANTS } from './make-font.ts';
import { localFontsSupported, scanLocalFonts } from '../../src/local-fonts.ts';

afterEach(() => vi.unstubAllGlobals());
const dejavu = new Blob([await readFile(`${await source('dejavu')}/DejaVuSans.ttf`)]);
const font = (family: string, style: string, data = dejavu, postscriptName = `${family}-${style}`) => ({
  family, style, postscriptName, fullName: `${family} ${style}`, blob: async () => data,
});
const install = (fonts: unknown) => vi.stubGlobal('queryLocalFonts', typeof fonts === 'function' ? fonts : async () => fonts);

test('support depends on the browser', () => {
  expect(localFontsSupported()).toBe(false);
  install([]);
  expect(localFontsSupported()).toBe(true);
});

test('styles group by family and broken fonts are skipped', async () => {
  install([font('Beta', 'Bold'), font('Beta', 'Regular'), font('Broken', 'Regular', new Blob(['junk'])), font('Alpha', 'Regular')]);
  const progress: number[][] = [];
  const set = await scanLocalFonts((done, total) => progress.push([done, total]));
  expect(progress.at(-1)).toEqual([4, 4]);
  expect(set.skipped).toBe(1);
  expect(await set.match([0x2603])).toEqual([
    { family: 'Alpha', color: false, support: 'single', styles: [{ name: 'Regular', postscriptName: 'Alpha-Regular' }] },
    {
      family: 'Beta', color: false, support: 'single',
      styles: [{ name: 'Bold', postscriptName: 'Beta-Bold' }, { name: 'Regular', postscriptName: 'Beta-Regular' }],
    },
  ]);
  expect(await set.match([0x4e2d])).toEqual([]);
});

test('sequences are shaped', async () => {
  install([font('Alpha', 'Regular')]);
  const set = await scanLocalFonts(() => {});
  expect((await set.match([0x65, 0x301]))[0]?.support).toBe('single');
  expect((await set.match([0x2764, 0xfe0f]))[0]?.support).toBe('single');
  expect((await set.match([0x41, 0x200d, 0x42]))[0]?.support).toBe('pieces');
  expect(await set.match([0x41, 0x4e2d])).toEqual([]);
});

test('a font with a huge picture table is still shaped', async () => {
  // Emoji fonts can pass 180 MB, nearly all of it pictures that shaping never reads.
  const bytes = new Uint8Array(await dejavu.arrayBuffer());
  const view = new DataView(bytes.buffer);
  const tag = (i: number) => String.fromCharCode(...bytes.subarray(12 + i * 16, 16 + i * 16));
  const glyf = Array.from({ length: view.getUint16(4) }, (_, i) => i).find((i) => tag(i) === 'glyf')!;
  const huge = 100 * 1024 * 1024;
  view.setUint32(12 + glyf * 16 + 12, huge);
  const big = new Blob([bytes]);
  Object.defineProperty(big, 'size', { value: bytes.length + huge });
  install([font('Big', 'Regular', big)]);
  const set = await scanLocalFonts(() => {});
  expect((await set.match([0x65, 0x301]))[0]?.support).toBe('single');
});

test('a font that can no longer be read is unchecked, not judged', async () => {
  const blob = vi.fn(async () => dejavu);
  install([{ ...font('Gone', 'Regular'), blob }]);
  const set = await scanLocalFonts(() => {});
  blob.mockRejectedValue(new Error('removed'));
  expect((await set.match([0x65, 0x301]))[0]?.support).toBe('unchecked');
});

test('a font that neither lists nor shapes a variant has only the base character', async () => {
  install([font('Alpha', 'Regular')]);
  const set = await scanLocalFonts(() => {});
  expect((await set.match([0x2264, 0xfe00]))[0]?.support).toBe('base');
});

test.each([
  ['refusal', async () => { throw new DOMException('no', 'NotAllowedError'); }],
  ['an empty list, which is how Chrome reports a block', async () => []],
])('%s is permission-denied', async (_, query) => {
  install(query);
  await expect(scanLocalFonts(() => {})).rejects.toThrow('permission-denied');
});

test('only the last of several quick lookups reads every font', async () => {
  const blob = vi.fn(async () => dejavu);
  install(Array.from({ length: 30 }, (_, i) => ({ ...font(`Font ${i}`, 'Regular'), blob })));
  const set = await scanLocalFonts(() => {});
  blob.mockClear();
  let controller = new AbortController();
  const lookups = [0x301, 0x302, 0x303, 0x308].map((mark) => {
    controller.abort();
    controller = new AbortController();
    return set.match([0x65, mark], controller.signal).then((m) => m.length, (e: Error) => e.name);
  });
  expect(await Promise.all(lookups)).toEqual(['AbortError', 'AbortError', 'AbortError', 30]);
  expect(blob.mock.calls.length).toBeLessThanOrEqual(33);
});

test('variants are looked up in the font', async () => {
  // U+0041 with U+E0100 is listed; with U+E0101 it is not.
  install([font('Kanji', 'Regular', new Blob([new Uint8Array(faceWith([[0, 5, VARIANTS], [3, 1, LETTERS]]))]))]);
  const set = await scanLocalFonts(() => {});
  expect((await set.match([0x41, 0xe0100]))[0]?.support).toBe('single');
  expect((await set.match([0x41, 0xe0101]))[0]?.support).toBe('base');
  // Mongolian selectors work by shaping, so the table says nothing about them.
  expect((await set.match([0x41, 0x180b]))[0]?.support).toBe('unchecked');
});

test('variants drawn by shaping rules count too', async () => {
  const blob = vi.fn(async () => new Blob([new Uint8Array(shapedVariantFont())]));
  install([{ ...font('Shaped', 'Regular'), blob }]);
  const set = await scanLocalFonts(() => {});
  expect((await set.match([0x41, 0xfe00]))[0]?.support).toBe('single');
  expect((await set.match([0x42, 0xfe00]))[0]?.support).toBe('base');
  expect((await set.match([0x41, 0xfe01]))[0]?.support).toBe('base');
  blob.mockRejectedValue(new Error('removed'));
  expect((await set.match([0x41, 0xfe00]))[0]?.support).toBe('unchecked');
});

const digits = (...features: Parameters<typeof alternatesFont>[0]) => new Blob([new Uint8Array(alternatesFont(features))]);
const alternatesIn = async (set: Awaited<ReturnType<typeof scanLocalFonts>>, seq: number[], signal?: AbortSignal) =>
  set.alternates((await set.match(seq))[0]!, seq, signal);

test('alternate shapes are found for single characters, once', async () => {
  const blob = vi.fn(async () => digits(['zero', 1, 3], ['onum', 1, 4]));
  install([{ ...font('Digits', 'Regular'), blob }]);
  const set = await scanLocalFonts(() => {});
  blob.mockRejectedValueOnce(new Error('busy'));
  await expect(alternatesIn(set, [0x30])).rejects.toThrow('busy');
  expect(await alternatesIn(set, [0x30])).toEqual(['slashed', 'old-style']);
  expect(await alternatesIn(set, [0x31])).toEqual([]);
  expect(await alternatesIn(set, [0x30, 0x31])).toEqual([]);
  blob.mockClear();
  expect(await alternatesIn(set, [0x30])).toEqual(['slashed', 'old-style']);
  expect(blob).not.toHaveBeenCalled();
});

test('matching a single character reads no fonts, nor do alternate shapes of a font without any', async () => {
  const blob = vi.fn(async () => digits(['zero', 1, 3]));
  const plain = vi.fn(async () => digits(['tnum', 1, 3]));
  install([{ ...font('Digits', 'Regular'), blob }, { ...font('Plain', 'Regular'), blob: plain }]);
  const set = await scanLocalFonts(() => {});
  blob.mockClear();
  plain.mockClear();
  const matches = await set.match([0x30]);
  expect(matches).toHaveLength(2);
  expect(await set.alternates(matches[1]!, [0x30])).toEqual([]);
  expect(blob).not.toHaveBeenCalled();
  expect(plain).not.toHaveBeenCalled();
});

test('alternate shapes come from the style that the preview shows', async () => {
  install([font('Digits', 'Italic', digits(['onum', 1, 3])), font('Digits', 'Regular', digits(['zero', 1, 3]))]);
  expect(await alternatesIn(await scanLocalFonts(() => {}), [0x30])).toEqual(['slashed']);
});

test('a cancelled search for alternate shapes reads no more fonts', async () => {
  const blob = vi.fn(async () => digits(['zero', 1, 3]));
  install(['One', 'Two'].map((family) => ({ ...font(family, 'Regular'), blob })));
  const set = await scanLocalFonts(() => {});
  const matches = await set.match([0x30]);
  blob.mockClear();
  const controller = new AbortController();
  const found = matches.map((m) => set.alternates(m, [0x30], controller.signal).catch((e: Error) => e.name));
  controller.abort();
  expect(await Promise.all(found)).toEqual(['AbortError', 'AbortError']);
  expect(blob).not.toHaveBeenCalled();
  // Later searches still work.
  expect(await set.alternates(matches[0]!, [0x30])).toEqual(['slashed']);
});

test('support comes from the style that the preview shows', async () => {
  const variants = new Blob([new Uint8Array(faceWith([[0, 5, VARIANTS], [3, 1, LETTERS]]))]);
  install([font('Kanji', 'Bold', new Blob([new Uint8Array(faceWith([[3, 1, LETTERS]]))])), font('Kanji', 'Regular', variants)]);
  const set = await scanLocalFonts(() => {});
  expect(await set.match([0x41, 0xe0100])).toMatchObject([{ support: 'single', styles: [{ name: 'Bold' }, { name: 'Regular' }] }]);
});

test('a damaged name table does not stop a font from being shaped', async () => {
  const bytes = new Uint8Array(await dejavu.arrayBuffer());
  const view = new DataView(bytes.buffer);
  const entry = Array.from({ length: view.getUint16(4) }, (_, i) => 12 + i * 16).find((at) => String.fromCharCode(...bytes.subarray(at, at + 4)) === 'name')!;
  view.setUint32(entry + 12, bytes.length);
  install([font('Damaged', 'Regular', new Blob([bytes]))]);
  const set = await scanLocalFonts(() => {});
  expect((await set.match([0x65, 0x301]))[0]?.support).toBe('single');
  await expect(alternatesIn(set, [0x30])).resolves.toBeInstanceOf(Array);
});

test('damaged outlines do not stop alternate shapes from being found', async () => {
  const bytes = alternatesFont([['zero', 1, 3]], [], { boxes: [null, [50, 0, 550, 700], null, [50, 0, 550, 500]] });
  const entry = Array.from({ length: bytes[5]! }, (_, i) => 12 + i * 16).find((at) => String.fromCharCode(...bytes.slice(at, at + 4)) === 'glyf')!;
  bytes.splice(entry + 12, 4, ...u32(bytes.length));
  install([font('Damaged', 'Regular', new Blob([new Uint8Array(bytes)]))]);
  expect(await alternatesIn(await scanLocalFonts(() => {}), [0x30])).toEqual(['slashed']);
});
