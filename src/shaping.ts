import type { Seq } from './types.ts';
import { seqToString } from './parse-input.ts';

const isTag = (cp: number) => cp >= 0xe0020 && cp <= 0xe007f;

const REMOVE_DEFAULT_IGNORABLES = 8;

/** Opens a font once so that many sequences can be shaped with it. */
async function openGlyphs(data: ArrayBuffer) {
  const hb = await import('harfbuzzjs');
  const font = new hb.Font(new hb.Face(new hb.Blob(data)));
  return (seq: Seq) => {
    const buffer = new hb.Buffer();
    buffer.addText(seqToString(seq));
    buffer.setFlags(REMOVE_DEFAULT_IGNORABLES);
    buffer.guessSegmentProperties();
    hb.shape(font, buffer);
    return buffer.getGlyphInfosAndPositions();
  };
}

/** Tells whether a font draws a sequence as one image. */
export async function openShaper(data: ArrayBuffer): Promise<(seq: Seq) => boolean> {
  const glyphsOf = await openGlyphs(data);
  return (seq) => {
    const glyphs = glyphsOf(seq);
    if (!glyphs.length || glyphs.some((g) => g.codepoint === 0)) return false;
    if (seq.some(isTag)) {
      // A font that ignores the tags draws the same glyphs without them: a black flag instead of England's.
      const plain = glyphsOf(seq.filter((cp) => !isTag(cp)));
      if (plain.map((g) => g.codepoint).join() === glyphs.map((g) => g.codepoint).join()) return false;
    }
    // Marks are placed over a letter, so they take no width of their own. In right-to-left text they come before it.
    return glyphs.filter((g) => g.xAdvance !== 0).length <= 1;
  };
}

/** Whether the font draws the sequence as one image rather than several side by side. */
export async function drawsAsOne(data: ArrayBuffer, seq: Seq): Promise<boolean> {
  return (await openShaper(data))(seq);
}

/** Tells whether a variant selector changes how a font draws a character. */
export async function openVariantShaper(data: ArrayBuffer): Promise<(base: number, selector: number) => boolean> {
  const glyphsOf = await openGlyphs(data);
  const ids = (seq: Seq) => glyphsOf(seq).map((g) => g.codepoint).join();
  return (base, selector) => ids([base, selector]) !== ids([base]);
}
