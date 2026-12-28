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
test('a self-hosted font loads only the slices it needs', async () => {
  await loadPreview({ ...google, source: 'self', file: 'font-files/u/{shard}.woff2', slices: [0, 8, 0x7c, 0x7d] }, [0x1f469, 0x200d, 0x1f680]);
  expect(faces.filter((f) => f.src.includes('font-files')).map((f) => f.src)).toEqual([
    'url("./data/font-files/u/8.woff2")', 'url("./data/font-files/u/7d.woff2")',
  ]);
  expect(fetched).toEqual([]);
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
