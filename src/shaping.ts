import type { Seq } from './types.ts';
import { seqToString } from './parse-input.ts';

const REMOVE_DEFAULT_IGNORABLES = 8;

/** Opens a font once so that many sequences can be tested against it. */
export async function openShaper(data: ArrayBuffer, faceIndex = 0): Promise<(seq: Seq) => boolean> {
  const hb = await import('harfbuzzjs');
  const font = new hb.Font(new hb.Face(new hb.Blob(data), faceIndex));
  return (seq) => {
    const buffer = new hb.Buffer();
    buffer.addText(seqToString(seq));
    buffer.setFlags(REMOVE_DEFAULT_IGNORABLES);
    buffer.guessSegmentProperties();
    hb.shape(font, buffer);
    const glyphs = buffer.getGlyphInfosAndPositions();
    if (!glyphs.length || glyphs.some((g) => g.codepoint === 0)) return false;
    // Marks are placed over the glyph before them, so they take no width of their own.
    return glyphs.slice(1).every((g) => g.xAdvance === 0);
  };
}

/** Whether the font draws the sequence as one image rather than several side by side. */
export async function drawsAsOne(data: ArrayBuffer, seq: Seq, faceIndex = 0): Promise<boolean> {
  return (await openShaper(data, faceIndex))(seq);
}
