import type { Seq } from './types.ts';
import { seqToString } from './parse-input.ts';
import type { Feature } from 'harfbuzzjs';

const isTag = (cp: number) => cp >= 0xe0020 && cp <= 0xe007f;

const REMOVE_DEFAULT_IGNORABLES = 8;
const DO_NOT_INSERT_DOTTED_CIRCLE = 16;
/** Selects what a font does for a script when the language is not one that it treats specially. */
const DEFAULT_LANGUAGE = 0xffff;

/** Opens a font once so that many sequences can be shaped with it. */
async function openFont(data: ArrayBuffer) {
  const hb = await import('harfbuzzjs');
  const face = new hb.Face(new hb.Blob(data));
  const font = new hb.Font(face);
  // Reused, because a buffer is only freed once the page is idle, and an index build shapes a million times in one go.
  const buffer = new hb.Buffer();
  const glyphsOf = (seq: Seq, features?: Feature[], script?: string) => {
    buffer.reset();
    buffer.addText(seqToString(seq));
    // Scripts such as Devanagari put a lone mark on a dotted circle, which other scripts don't.
    buffer.setFlags(script ? REMOVE_DEFAULT_IGNORABLES | DO_NOT_INSERT_DOTTED_CIRCLE : REMOVE_DEFAULT_IGNORABLES);
    if (script) buffer.setScript(script);
    buffer.guessSegmentProperties();
    hb.shape(font, buffer, features);
    return buffer.getGlyphInfosAndPositions();
  };
  return { hb, face, font, glyphsOf };
}

/** Tells whether a font draws a sequence as one image. */
export async function openShaper(data: ArrayBuffer): Promise<(seq: Seq) => boolean> {
  const { glyphsOf } = await openFont(data);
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
  const { glyphsOf } = await openFont(data);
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

/** Where a font's own names start. Lower ids are for its copyright, family and so on, and 0 also means "no name". */
const FIRST_OWN_NAME = 256;
/** Some fonts' label ids are out of date and lead to the names of the font's styles instead. */
const STYLE_NAME =
  /^((extra|ultra|semi|demi)[- ]?)?(thin|light|regular|normal|book|medium|bold|black|heavy|italic|oblique|roman|weight|width|slant|optical size)( italic)?$/i;
/** Some labels start with "Name:" or the feature's tag. */
const LABEL_PREFIX = /^(name\s*:|(ss|cv)\d\d\s*[-–—:.])\s*/i;
/** These say no more than our own numbered labels. */
const NUMBERED_NAME = /^(stylistic set|character variant)\s*\d*$/i;
/** Far more shapes than any character variant offers. */
const MAX_VALUE = 100;

export interface Alternates {
  /** Names the other shapes that the font has for a character. */
  of(cp: number): string[];
  /** Every name given so far, in order. */
  labels(): string[];
}

/** Names a character's other shapes. Those that look the same are told apart only if the font has no outlines. */
export async function openAlternates(data: ArrayBuffer): Promise<Alternates> {
  const { hb, face, font, glyphsOf } = await openFont(data);
  type Glyphs = ReturnType<typeof glyphsOf>;
  const ownPrefix = `${face.getName(6, 'en').split('-', 1)[0]}-`;
  const nameOf = (id: number | undefined) => {
    if (id === undefined || id < FIRST_OWN_NAME) return '';
    const name = face.getName(id, 'en').replace(/\s+/g, ' ').trim().replace(LABEL_PREFIX, '');
    // Some fonts give the tag itself as the name.
    return changesShape(name.toLowerCase()) || NUMBERED_NAME.test(name) || STYLE_NAME.test(name) || name.startsWith(ownPrefix) ? '' : name;
  };

  const named = new Map<string, { name: string; values: string[] }>();
  for (const [i, tag] of face.getTableFeatureTags('GSUB').entries()) {
    if (!changesShape(tag)) continue;
    const ids = face.getFeatureNameIds('GSUB', i);
    // The same feature is there once for each script, and may have names only in some.
    const known = named.get(tag);
    named.set(tag, {
      name: known?.name || nameOf(ids?.uiLabelNameId),
      values: known?.values.some(Boolean) ? known.values : (ids?.paramUiLabelNameIds ?? []).map(nameOf),
    });
  }
  const features = [...named]
    .sort(([a], [b]) => orderOf(a) - orderOf(b) || (a < b ? -1 : 1))
    .map(([tag, { name, values }]) => ({
      tag, name, values,
      label: name || SHAPE_FEATURES[orderOf(tag)]![1](parseInt(tag.slice(2), 10)),
      numbered: !name && /\d$/.test(tag),
      // Only character variants offer a choice of several shapes.
      last: tag.startsWith('cv') ? MAX_VALUE : 1,
    }));
  if (!features.length) return { labels: () => [], of: () => [] };

  const onlyDefault = [undefined];
  // Digits, punctuation, accents and private-use characters have no script of their own, so features that the font has
  // only for text in some script need asking for.
  const scriptTags = face.getTableScriptTags('GSUB');
  const everyScript = [undefined, ...new Set(scriptTags
    .filter((tag, i) => tag !== 'DFLT' && face.getLanguageFeatureTags('GSUB', i, DEFAULT_LANGUAGE).some(changesShape))
    // Without default rules, Latin ones are used instead.
    .filter((tag) => tag !== 'latn' || scriptTags.includes('DFLT'))
    .map((tag) => hb.otTagToScript(tag)))];

  const idsOf = (glyphs: Glyphs) => glyphs.map((g) => g.codepoint).join();
  /** The outline, wherever it sits, so that a copy with other spacing is the same shape. */
  const lookOf = (glyphs: Glyphs) => {
    let pen = 0;
    const path = glyphs.flatMap((g) => {
      const x = pen + (g.xOffset ?? 0);
      pen += g.xAdvance ?? 0;
      return font.glyphToJson(g.codepoint).map(({ type, values }) => ({ type, values: values.map((v, i) => v + (i % 2 ? (g.yOffset ?? 0) : x)) }));
    });
    if (!path.length) return { key: idsOf(glyphs), heights: null };
    const heights = path.flatMap(({ values }) => values.filter((_, i) => i % 2));
    const left = path.reduce((min, { values }) => values.reduce((m, v, i) => (i % 2 ? m : Math.min(m, v)), min), Infinity);
    return {
      key: path.map(({ type, values }) => type + values.map((v, i) => (i % 2 ? v : v - left)).join()).join(''),
      heights: { top: Math.max(...heights), bottom: Math.min(...heights) },
    };
  };
  type Look = ReturnType<typeof lookOf>;
  /** Old-style and lining figures differ in height. Some fonts swap in a copy that is only a little wider or narrower. */
  const isSameFigure = (a: Look, b: Look) =>
    a.heights !== null && b.heights !== null &&
    Math.max(Math.abs(a.heights.top - b.heights.top), Math.abs(a.heights.bottom - b.heights.bottom)) <= face.upem / 100;

  interface Shape {
    label: string;
    numbered: boolean;
    order: number;
  }
  const order = new Map<string, number>();
  const describe = (feature: (typeof features)[number], value: number): Shape => {
    const own = feature.values[value - 1];
    const isSame = own?.toLowerCase() === feature.name.toLowerCase();
    const label = own ? (feature.name && !isSame ? `${feature.name}: ${own}` : own) : value === 1 ? feature.label : `${feature.label} (${value})`;
    // Two features can share a label, and then share the place of the first.
    const place = features.findIndex((f) => f.label === feature.label) * (MAX_VALUE + 1) + value;
    return { label, numbered: feature.numbered && !own, order: place };
  };

  return {
    labels: () => [...order].sort(([, a], [, b]) => a - b).map(([label]) => label),
    of(cp) {
      const char = String.fromCodePoint(cp);
      if (/^\p{White_Space}$/u.test(char)) return [];
      const usual = (/^[\p{Script=Common}\p{Script=Inherited}\p{Co}]$/u.test(char) ? everyScript : onlyDefault)
        .map((script) => ({ script, glyphs: glyphsOf([cp], [], script) }));
      if (usual.some(({ glyphs }) => !glyphs.length || glyphs.some((g) => g.codepoint === 0))) return [];
      const seenIds = new Map<string, Shape | null>(usual.map(({ glyphs }) => [idsOf(glyphs), null]));
      let looks: Map<string, Shape | null> | undefined;
      let usualLooks: Look[] = [];
      const shapes = new Set<Shape>();
      for (const feature of features) {
        for (const { script, glyphs: plain } of usual) {
          let previous = idsOf(plain);
          for (let value = 1; value <= feature.last; value++) {
            const glyphs = glyphsOf([cp], [new hb.Feature(feature.tag, value)], script);
            const ids = idsOf(glyphs);
            // The first choice can be the usual shape, so one unchanged value is not the end.
            if (ids === previous && value >= Math.max(2, feature.values.length)) break;
            previous = ids;
            if (!seenIds.has(ids)) {
              // Outlines are slow to compare, and most features leave most characters alone.
              if (!looks) {
                usualLooks = usual.map((u) => lookOf(u.glyphs));
                looks = new Map(usualLooks.map((l) => [l.key, null]));
              }
              const look = lookOf(glyphs);
              if (/^[ol]num$/.test(feature.tag) && usualLooks.some((l) => isSameFigure(l, look))) continue;
              if (!looks.has(look.key)) {
                const shape = describe(feature, value);
                shapes.add(shape);
                looks.set(look.key, shape);
              }
              seenIds.set(ids, looks.get(look.key)!);
            }
            const known = seenIds.get(ids);
            // A name says more than a number, whichever feature it comes from.
            if (known?.numbered) {
              const other = describe(feature, value);
              if (!other.numbered) Object.assign(known, other);
            }
          }
        }
      }
      const found = [...shapes].sort((a, b) => a.order - b.order);
      for (const { label, order: at } of found) order.set(label, Math.min(at, order.get(label) ?? Infinity));
      return [...new Set(found.map(({ label }) => label))];
    },
  };
}
