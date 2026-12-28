import { dataPath } from './data.ts';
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

async function start(target: PreviewTarget, seq: Seq): Promise<string> {
  const family = `preview-${++count}`;
  if ('postscriptName' in target) {
    await load(family, `local("${target.postscriptName.replace(/["\\]/g, '\\$&')}")`);
  } else if (target.source === 'google') {
    await load(family, `url("${await googleFile(target, seq)}")`);
  } else {
    const shards = [...new Set(seq.map((cp) => cp >> 10))].filter((s) => target.slices!.includes(s)).sort((a, b) => a - b);
    await Promise.all(shards.map((s) => load(
      family,
      `url("${dataPath(target.file!.replace('{shard}', s.toString(16)))}")`,
      { unicodeRange: `U+${(s << 10).toString(16)}-${((s << 10) + 0x3ff).toString(16)}` },
    )));
  }
  return `"${family}", "${BLANK}"`;
}

/** Loads one font for one sequence. Resolves to a font-family value, or rejects if the font can't load. */
export async function loadPreview(target: PreviewTarget, seq: Seq): Promise<string> {
  blank ??= load(BLANK, 'url("./fonts/AdobeBlank2.woff")').catch((e) => {
    blank = undefined;
    throw e;
  });
  await blank;
  const key = `${'postscriptName' in target ? `local:${target.postscriptName}` : target.id}/${seq.join()}`;
  let pending = loaded.get(key);
  if (!pending) {
    pending = start(target, seq);
    pending.catch(() => loaded.delete(key));
    loaded.set(key, pending);
  }
  return pending;
}
