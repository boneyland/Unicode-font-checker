import { readFile } from 'node:fs/promises';
import { afterEach, expect, test, vi } from 'vitest';
import { source } from '../../scripts/sources.ts';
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

test('files over 40 MB are not shaped', async () => {
  const blob = vi.fn(async () => dejavu);
  install([{ ...font('Big', 'Regular'), blob }]);
  const set = await scanLocalFonts(() => {});
  Object.defineProperty(dejavu, 'size', { value: 41 * 1024 * 1024, configurable: true });
  try {
    expect((await set.match([0x65, 0x301]))[0]?.support).toBe('pieces');
  } finally {
    delete (dejavu as { size?: number }).size;
  }
});

test.each([
  ['refusal', async () => { throw new DOMException('no', 'NotAllowedError'); }],
  ['an empty list, which is how Chrome reports a block', async () => []],
])('%s is permission-denied', async (_, query) => {
  install(query);
  await expect(scanLocalFonts(() => {})).rejects.toThrow('permission-denied');
});
