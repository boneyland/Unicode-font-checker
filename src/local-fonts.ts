import { requiredParts } from './font-index.ts';
import { openFace, type Face } from './sfnt.ts';
import { drawsAsOne } from './shaping.ts';
import type { LocalMatch, Seq } from './types.ts';

const MAX_SHAPED_BYTES = 40 * 1024 * 1024;

interface FontData {
  family: string;
  style: string;
  postscriptName: string;
  blob(): Promise<Blob>;
}
declare global {
  var queryLocalFonts: (() => Promise<FontData[]>) | undefined;
}

export interface LocalFontSet {
  /** Fonts that could not be read. */
  skipped: number;
  match(seq: Seq): Promise<LocalMatch[]>;
}

export const localFontsSupported = () => typeof globalThis.queryLocalFonts === 'function';

/** Reads the installed fonts' character maps. Nothing leaves the browser. */
export async function scanLocalFonts(onProgress: (done: number, total: number) => void): Promise<LocalFontSet> {
  let list: FontData[];
  try {
    list = await globalThis.queryLocalFonts!();
  } catch (e) {
    if (e instanceof DOMException && ['NotAllowedError', 'SecurityError'].includes(e.name)) throw new Error('permission-denied');
    throw e;
  }
  // Chrome returns an empty list when the site is blocked.
  if (!list.length) throw new Error('permission-denied');

  const faces: { data: FontData; face: Face }[] = [];
  let skipped = 0;
  for (const [i, data] of list.entries()) {
    try {
      faces.push({ data, face: await openFace(await data.blob(), data.postscriptName) });
    } catch {
      skipped++;
    }
    onProgress(i + 1, list.length);
  }
  faces.sort((a, b) => a.data.family.localeCompare(b.data.family) || a.data.style.localeCompare(b.data.style));

  async function shapes({ data, face }: (typeof faces)[number], seq: Seq): Promise<boolean> {
    try {
      const blob = await data.blob();
      return blob.size <= MAX_SHAPED_BYTES && (await drawsAsOne(await blob.arrayBuffer(), seq, face.index));
    } catch {
      return false;
    }
  }

  return {
    skipped,
    async match(seq) {
      const parts = requiredParts(seq);
      const families = new Map<string, LocalMatch>();
      for (const item of faces) {
        if (!parts.every(item.face.has)) continue;
        const style = { name: item.data.style, postscriptName: item.data.postscriptName };
        const known = families.get(item.data.family);
        if (known) {
          known.styles.push(style);
          continue;
        }
        // Styles of a family share their sequences, so shaping one is enough.
        const single = parts.length === 1 || (await shapes(item, seq));
        families.set(item.data.family, {
          family: item.data.family, styles: [style], color: item.face.color, support: single ? 'single' : 'pieces',
        });
      }
      return [...families.values()];
    },
  };
}
