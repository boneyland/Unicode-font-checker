import { dataPath } from './data.ts';
import { parseCoverage, requiredParts } from './font-index.ts';
import { seqToString } from './parse-input.ts';
import type { PublicFont, Seq } from './types.ts';

/** Last in every preview's font list: it draws nothing, so the browser never substitutes another font. */
const BLANK = 'Adobe Blank 2';

export type PreviewTarget = PublicFont | { postscriptName: string };

let blank: Promise<unknown> | undefined;
const loaded = new Map<string, Promise<string>>();
let count = 0;

async function load(family: string, src: string, descriptors?: FontFaceDescriptors) {
  document.fonts.add(await new FontFace(family, src, descriptors).load());
}

async function googleFile(font: PublicFont, seq: Seq): Promise<string> {
  const family = encodeURIComponent(font.family) + (font.variant ? `:${font.variant}` : '');
  const res = await fetch(`https://fonts.googleapis.com/css2?family=${family}&text=${encodeURIComponent(seqToString(seq))}`);
  const url = res.ok && /url\((https:\/\/fonts\.gstatic\.com\/[^)"]+)\)/.exec(await res.text())?.[1];
  if (!url) throw new Error(`No preview for ${font.family}`);
  return url;
}

/** Loads the slices with the sequence's characters, each used only for its own range, so no two are drawn together. */
async function loadPieces(font: PublicFont, family: string, seq: Seq) {
  const slices = [...new Set(seq.map((cp) => cp >> 10))].filter((s) => font.slices!.includes(s)).sort((a, b) => a - b);
  await Promise.all(slices.map((s) => load(family, sliceUrl(font, s), {
    unicodeRange: `U+${(s << 10).toString(16)}-${((s << 10) + 0x3ff).toString(16)}`,
  })));
}

/** Loads the first character's slice, which must have the rest: characters from two files are never drawn as one. */
async function loadWhole(font: PublicFont, family: string, seq: Seq) {
  const [first, ...rest] = requiredParts(seq);
  const slice = first! >> 10;
  const shared = font.shared ? parseCoverage(font.shared) : [];
  const isShared = (cp: number) => shared.some(([from, to]) => cp >= from && cp <= to);
  if (!font.slices!.includes(slice) || !rest.every((cp) => cp >> 10 === slice || isShared(cp))) {
    throw new Error(`No single slice of ${font.family} has the whole sequence`);
  }
  await load(family, sliceUrl(font, slice));
}

const sliceUrl = (font: PublicFont, slice: number) => `url("${dataPath(font.file!.replace('{shard}', slice.toString(16)))}")`;

async function start(target: PreviewTarget, seq: Seq, split: boolean): Promise<string> {
  const family = `preview-${++count}`;
  if ('postscriptName' in target) {
    await load(family, `local("${target.postscriptName.replace(/["\\]/g, '\\$&')}")`);
  } else if (target.source === 'google') {
    await load(family, `url("${await googleFile(target, seq)}")`);
  } else {
    await (split ? loadPieces(target, family, requiredParts(seq)) : loadWhole(target, family, seq));
  }
  return `"${family}", "${BLANK}"`;
}

/**
 * Loads one font for one sequence, or for its characters shown side by side when `split`. Resolves to a font-family
 * value, or rejects if the font can't load.
 */
export async function loadPreview(target: PreviewTarget, seq: Seq, split = false): Promise<string> {
  blank ??= load(BLANK, 'url("./fonts/AdobeBlank2.woff")').catch((e) => {
    blank = undefined;
    throw e;
  });
  await blank;
  const key = `${'postscriptName' in target ? `local:${target.postscriptName}` : target.id}/${split ? 'split/' : ''}${seq.join()}`;
  let pending = loaded.get(key);
  if (!pending) {
    pending = start(target, seq, split);
    pending.catch(() => loaded.delete(key));
    loaded.set(key, pending);
  }
  return pending;
}

/** Asks for text style, not color, after the first emoji: U+FE0E. */
export function asText(seq: Seq): Seq {
  const at = seq.findIndex((cp) => /^\p{Extended_Pictographic}$/u.test(String.fromCodePoint(cp)));
  if (at === -1) return seq;
  const rest = seq.slice(at + 1);
  return [...seq.slice(0, at + 1), 0xfe0e, ...(rest[0] === 0xfe0f ? rest.slice(1) : rest)];
}

let canvas: CanvasRenderingContext2D | null | undefined;
const getCanvas = () =>
  (canvas ??= Object.assign(document.createElement('canvas'), { width: 64, height: 64 }).getContext('2d', { willReadFrequently: true }));

/** Whether a sequence takes no more room than its first character, as when a sign goes around a number. */
export function fitsInFirst(family: string, seq: Seq): boolean {
  const canvas = getCanvas();
  if (!canvas) return false;
  canvas.font = `100px ${family}`;
  return canvas.measureText(seqToString(seq)).width < canvas.measureText(seqToString(seq.slice(0, 1))).width + 1;
}

/** Draws text small and counts its solid pixels that pass a test. */
function countPixels(family: string, seq: Seq, ink: string, test: (r: number, g: number, b: number) => boolean): number {
  const canvas = getCanvas();
  if (!canvas) return 0;
  canvas.clearRect(0, 0, 64, 64);
  canvas.font = `32px ${family}`;
  canvas.fillStyle = ink;
  canvas.fillText(seqToString(seq), 8, 44);
  const { data } = canvas.getImageData(0, 0, 64, 64);
  let found = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3]! > 200 && test(data[i]!, data[i + 1]!, data[i + 2]!)) found++;
  }
  return found;
}

/**
 * Whether text in a loaded font comes out in color. Firefox draws some emoji with the system's color font even when a
 * black-and-white font has them, so color from such a font means that another one was used.
 */
export function drawsInColor(family: string, seq: Seq): boolean {
  // Not the slight noise that privacy settings add to what a page can read back. Light and dark skin tones are not far
  // from gray.
  return countPixels(family, seq, '#000', (r, g, b) => Math.max(r, g, b) - Math.min(r, g, b) > 25) > 20;
}

/** Whether a font's own colors are used, grays included, and not just the text color. */
export function hasOwnColors(family: string, seq: Seq): boolean {
  return countPixels(family, seq, '#f00', (r, g, b) => r < 200 || g > 50 || b > 50) > 20;
}
