import { isSequence, isVariant, requiredParts, variantOf } from './font-index.ts';
import { openFace, type Face } from './sfnt.ts';
import { changesShape, drawsAsOne, openAlternates, openVariantShaper } from './shaping.ts';
import type { LocalMatch, Seq, Support } from './types.ts';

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
  /** Stops reading fonts, and rejects, once the signal is aborted. */
  match(seq: Seq, signal?: AbortSignal): Promise<LocalMatch[]>;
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

  async function supportOf({ data, face }: (typeof faces)[number], seq: Seq): Promise<Support> {
    if (isVariant(seq)) {
      const variant = variantOf(seq);
      if (!variant) return 'unchecked';
      const { base, selector } = variant;
      if (face.hasVariant(base, selector)) return 'single';
      try {
        // Some fonts draw variants by shaping rules instead of listing them.
        return (await openVariantShaper(await face.shapingFont(await data.blob())))(base, selector) ? 'single' : 'base';
      } catch {
        return 'unchecked';
      }
    }
    if (!isSequence(seq)) return 'single';
    try {
      return (await drawsAsOne(await face.shapingFont(await data.blob()), seq)) ? 'single' : 'pieces';
    } catch {
      return 'unchecked';
    }
  }

  async function alternatesOf({ data, face }: (typeof faces)[number], seq: Seq): Promise<string[]> {
    if (seq.length !== 1 || !face.features.some(changesShape)) return [];
    try {
      return (await openAlternates(await face.shapingFont(await data.blob()))).of(seq[0]!);
    } catch {
      return [];
    }
  }

  return {
    skipped,
    async match(seq, signal) {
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
        // Styles of a family share their sequences and alternate shapes, so shaping one is enough.
        const support = await supportOf(item, seq);
        const alternates = await alternatesOf(item, seq);
        signal?.throwIfAborted();
        families.set(item.data.family, { family: item.data.family, styles: [style], color: item.face.color, support, alternates });
      }
      return [...families.values()];
    },
  };
}
