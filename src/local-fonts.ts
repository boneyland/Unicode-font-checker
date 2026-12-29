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
  /** Names a matching font's other shapes for a single character. Reads the font, so ask only for fonts that are shown. Rejects if it can't. */
  alternates(match: LocalMatch, seq: Seq, signal?: AbortSignal): Promise<string[]>;
}

/** The style that stands for a family: its regular one, or else the first. */
export const plainStyle = (styles: LocalMatch['styles']) =>
  styles.find((s) => /^(regular|book|roman|normal)$/i.test(s.name)) ?? styles[0]!;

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

  const faces: { data: FontData; face: Face; alternates: Map<number, string[]> }[] = [];
  let skipped = 0;
  for (const [i, data] of list.entries()) {
    try {
      faces.push({ data, face: await openFace(await data.blob(), data.postscriptName), alternates: new Map() });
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

  async function alternatesOf({ data, face, alternates }: (typeof faces)[number], cp: number): Promise<string[]> {
    const known = alternates.get(cp);
    if (known) return known;
    const found = (await openAlternates(await face.shapingFont(await data.blob(), true))).of(cp);
    alternates.set(cp, found);
    return found;
  }

  const itemOf = new WeakMap<LocalMatch['styles'][number], (typeof faces)[number]>();
  /** Fonts are read one at a time, because several large ones at once could fill the memory. */
  let queue: Promise<unknown> = Promise.resolve();

  return {
    skipped,
    async match(seq, signal) {
      const parts = requiredParts(seq);
      const families = new Map<string, LocalMatch['styles']>();
      for (const item of faces) {
        if (!parts.every(item.face.has)) continue;
        const style = { name: item.data.style, postscriptName: item.data.postscriptName };
        itemOf.set(style, item);
        const styles = families.get(item.data.family);
        if (styles) styles.push(style);
        else families.set(item.data.family, [style]);
      }
      const matches: LocalMatch[] = [];
      for (const [family, styles] of families) {
        // Styles of a family mostly share their sequences, so shaping the one that is shown is enough.
        const item = itemOf.get(plainStyle(styles))!;
        const support = await supportOf(item, seq);
        signal?.throwIfAborted();
        matches.push({ family, styles, color: item.face.color, support });
      }
      return matches;
    },
    async alternates({ styles }, seq, signal) {
      const item = itemOf.get(plainStyle(styles))!;
      if (seq.length !== 1 || !item.face.features.some(changesShape)) return [];
      const found = queue.then(() => {
        signal?.throwIfAborted();
        return alternatesOf(item, seq[0]!);
      });
      queue = found.catch(() => {});
      return found;
    },
  };
}
