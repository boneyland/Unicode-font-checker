import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { PublicFont } from '../../src/types.ts';

const google: PublicFont = { id: 1, family: 'Noto Sans SC', category: 'Sans Serif', color: false, license: 'OFL', source: 'google', url: '' };
let loadPreview: typeof import('../../src/preview.ts').loadPreview;
let faces: { family: string; src: string; descriptors?: FontFaceDescriptors }[];
let fetched: string[];

beforeEach(async () => {
  vi.resetModules();
  faces = [];
  fetched = [];
  vi.stubGlobal('document', { fonts: { add: () => {} } });
  vi.stubGlobal('FontFace', class {
    constructor(public family: string, public src: string, public descriptors?: FontFaceDescriptors) {
      faces.push(this);
    }
    async load() {
      if (this.src.includes('broken')) throw new Error('bad font');
      return this;
    }
  });
  vi.stubGlobal('fetch', async (url: string) => {
    fetched.push(url);
    return new Response("@font-face { font-family: 'X'; src: url(https://fonts.gstatic.com/l/font?kit=abc&v=1) format('woff2'); }");
  });
  ({ loadPreview } = await import('../../src/preview.ts'));
});
afterEach(() => vi.unstubAllGlobals());

test('a Google font is fetched with only the characters shown', async () => {
  const family = await loadPreview(google, [0x1f600, 0x26]);
  expect(fetched).toEqual(['https://fonts.googleapis.com/css2?family=Noto%20Sans%20SC&text=%F0%9F%98%80%26']);
  expect(faces.map((f) => f.src)).toContain('url("https://fonts.gstatic.com/l/font?kit=abc&v=1")');
  expect(family).toMatch(/^"[^"]+", "Adobe Blank 2"$/);
});
test('a font without a regular weight asks for the one it has', async () => {
  await loadPreview({ ...google, variant: 'wght@300' }, [0x41]);
  expect(fetched[0]).toBe('https://fonts.googleapis.com/css2?family=Noto%20Sans%20SC:wght@300&text=A');
});
const self: PublicFont = { ...google, source: 'self', file: 'font-files/u/{shard}.woff2', slices: [0, 6, 8, 0x7c, 0x7d], shared: '6878,8205,8400-8432,65039' };
const files = () => faces.filter((f) => f.src.includes('font-files')).map((f) => [f.src, f.descriptors?.unicodeRange]);
test.each([
  ['a letter and a mark from another block', [0x61, 0x20d7], '0'],
  ['a letter and a mark too new for the browser, U+1ADE', [0x61, 0x1ade], '0'],
  ['a keycap', [0x31, 0xfe0f, 0x20e3], '0'],
  ['joined characters of one slice', [0x1f469, 0x200d, 0x1f680], '7d'],
])('a self-hosted font draws %s from the first character\'s slice alone', async (_, seq, slice) => {
  await loadPreview(self, seq);
  expect(files()).toEqual([[`url("./data/font-files/u/${slice}.woff2")`, undefined]]);
  expect(fetched).toEqual([]);
});
test('a self-hosted font without marks draws its characters', async () => {
  await loadPreview({ ...self, shared: undefined }, [0x61]);
  expect(files()).toEqual([['url("./data/font-files/u/0.woff2")', undefined]]);
});
test('a self-hosted font has no preview for a mark that is missing from its slices', async () => {
  await expect(loadPreview(self, [0x61, 0x301, 0x5b8])).rejects.toThrow();
  expect(files()).toEqual([]);
});
test('a self-hosted font has no preview for a sequence that needs two slices', async () => {
  await expect(loadPreview(self, [0x1f469, 0x1f3fd])).rejects.toThrow();
  expect(files()).toEqual([]);
});
test('pieces shown side by side may come from several slices', async () => {
  await loadPreview(self, [0x1f469, 0x1f3fd, 0x200d, 0x1f680], true);
  expect(files()).toEqual([
    ['url("./data/font-files/u/7c.woff2")', 'U+1f000-1f3ff'], ['url("./data/font-files/u/7d.woff2")', 'U+1f400-1f7ff'],
  ]);
});
test('an installed font is used by name', async () => {
  await loadPreview({ postscriptName: 'My"Font\\X' }, [0x41]);
  expect(faces.map((f) => f.src)).toContain('local("My\\"Font\\\\X")');
});
test('a font that fails to load rejects', async () => {
  await expect(loadPreview({ postscriptName: 'broken' }, [0x41])).rejects.toThrow();
});
test('a CSS error rejects', async () => {
  vi.stubGlobal('fetch', async () => new Response('', { status: 400 }));
  await expect(loadPreview(google, [0x41])).rejects.toThrow();
});
test('the same font and sequence load once', async () => {
  const [a, b] = await Promise.all([loadPreview(google, [0x41]), loadPreview(google, [0x41])]);
  expect(a).toBe(b);
  expect(fetched.length).toBe(1);
  expect(await loadPreview(google, [0x42])).not.toBe(a);
});

test.each([
  ['a person with a skin tone', [0x1f469, 0x1f3fd, 0x200d, 0x1f680], [0x1f469, 0xfe0e, 0x1f3fd, 0x200d, 0x1f680]],
  ['an emoji that already asks for color', [0x2764, 0xfe0f, 0x200d, 0x1f525], [0x2764, 0xfe0e, 0x200d, 0x1f525]],
  ['no emoji', [0x61, 0x301], [0x61, 0x301]],
])('%s asks for text style after the first emoji', async (_, seq, want) => {
  const { asText } = await import('../../src/preview.ts');
  expect(asText(seq)).toEqual(want);
});
