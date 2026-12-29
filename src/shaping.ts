import type { Seq } from './types.ts';
import { seqToString } from './parse-input.ts';
import type { Feature } from 'harfbuzzjs';

const isTag = (cp: number) => cp >= 0xe0020 && cp <= 0xe007f;

const REMOVE_DEFAULT_IGNORABLES = 8;

/** Opens a font once so that many sequences can be shaped with it. */
async function openGlyphs(data: ArrayBuffer) {
  const hb = await import('harfbuzzjs');
  const font = new hb.Font(new hb.Face(new hb.Blob(data)));
  return (seq: Seq, features?: Feature[]) => {
    const buffer = new hb.Buffer();
    buffer.addText(seqToString(seq));
    buffer.setFlags(REMOVE_DEFAULT_IGNORABLES);
    buffer.guessSegmentProperties();
    hb.shape(font, buffer, features);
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

/** Font features that swap a character's shape, in the order to list them. */
const SHAPE_FEATURES: [tag: RegExp, label: (n: number) => string][] = [
  [/^zero$/, () => 'slashed'],
  [/^onum$/, () => 'old-style'],
  [/^lnum$/, () => 'lining'],
  [/^(smcp|c2sc)$/, () => 'small caps'],
  // These say what they change more precisely than stylistic sets, which often gather several of them.
  [/^cv\d\d$/, (n) => `character variant ${n}`],
  [/^ss\d\d$/, (n) => `stylistic set ${n}`],
];
const orderOf = (tag: string) => SHAPE_FEATURES.findIndex(([pattern]) => pattern.test(tag));

export const changesShape = (tag: string) => orderOf(tag) !== -1;

export interface Alternates {
  /** Every label that a character can have, in order. */
  labels: string[];
  /** Names the other shapes that the font has for a character. */
  of(cp: number): string[];
}

export async function openAlternates(data: ArrayBuffer): Promise<Alternates> {
  const hb = await import('harfbuzzjs');
  const face = new hb.Face(new hb.Blob(data));
  const names = new Map<string, string>();
  for (const [i, tag] of face.getTableFeatureTags('GSUB').entries()) {
    // The same feature is there once for each script, and may have a name only in some.
    if (!changesShape(tag) || names.get(tag)) continue;
    const id = face.getFeatureNameIds('GSUB', i)?.uiLabelNameId;
    const name = id === undefined ? '' : face.getName(id, 'en').replace(/\s+/g, ' ').trim();
    // Some fonts give the tag itself as the name.
    names.set(tag, changesShape(name.toLowerCase()) ? '' : name);
  }
  const features = [...names]
    .sort(([a], [b]) => orderOf(a) - orderOf(b) || (a < b ? -1 : 1))
    .map(([tag, name]) => ({
      label: name || SHAPE_FEATURES[orderOf(tag)]![1](parseInt(tag.slice(2), 10)),
      on: [new hb.Feature(tag)],
    }));
  if (!features.length) return { labels: [], of: () => [] };

  const glyphsOf = await openGlyphs(data);
  const ids = (cp: number, on?: Feature[]) => glyphsOf([cp], on).map((g) => g.codepoint);
  return {
    labels: [...new Set(features.map((f) => f.label))],
    of(cp) {
      const usual = ids(cp);
      if (!usual.length || usual.includes(0)) return [];
      const seen = new Set([usual.join()]);
      const labels = new Set<string>();
      for (const { label, on } of features) {
        const shape = ids(cp, on).join();
        if (seen.has(shape)) continue;
        seen.add(shape);
        labels.add(label);
      }
      return [...labels];
    },
  };
}
