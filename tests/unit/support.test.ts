import { expect, test } from 'vitest';
import type { Support } from '../../src/types.ts';
import { previewPieces, summary, supportLabel } from '../../src/ui/support.ts';

const ASTRONAUT = { seq: [0x1f469, 0x200d, 0x1f680], isEmoji: true };
const VARIANT = { seq: [0x845b, 0xe0100], isEmoji: false };
const say = (supports: Support[], subject = ASTRONAUT) => summary(supports.map((support) => ({ support })), subject, 'font', 'fonts');

test.each<[Support[], string]>([
  [['single', 'pieces', 'single'], '2 fonts draw it as one image. 1 has the pieces only.'],
  [['single'], '1 font draws it as one image.'],
  [['pieces', 'pieces'], '2 fonts have the pieces only.'],
  [['single', 'pieces', 'pieces', 'unchecked'], '1 font draws it as one image. 2 have the pieces only. 1 could not be checked.'],
  [['unchecked', 'unchecked'], '2 fonts could not be checked.'],
])('an emoji sequence: %j', (supports, want) => expect(say(supports)).toBe(want));

test('anything else is counted as a whole', () => {
  expect(say(['single', 'single'], { seq: [0x1f600], isEmoji: true })).toBe('2 fonts can render it.');
  // Devanagari and the like are drawn correctly with several glyphs.
  expect(say(['single', 'pieces'], { seq: [0x915, 0x93f], isEmoji: false })).toBe('2 fonts can render it.');
});

test.each<[Support[], string]>([
  [['single', 'base', 'single'], '2 fonts have this variant. 1 has the base character only.'],
  [['base', 'unchecked', 'unchecked'], '1 font has the base character only. 2 were not checked for this variant.'],
  [['unchecked'], '1 font has the base character, but was not checked for this variant.'],
  [['unchecked', 'unchecked'], '2 fonts have the base character, but were not checked for this variant.'],
])('a variant: %j', (supports, want) => expect(say(supports, VARIANT)).toBe(want));

test('labels of a variant', () => {
  expect((['single', 'base', 'unchecked'] as const).map((s) => supportLabel(s, VARIANT))).toEqual([
    'Has this variant', 'Has the base character, but not this variant', 'Has the base character. This variant was not checked.',
  ]);
});
test('a preview shows the variant only if the font has it', () => {
  expect(previewPieces(VARIANT, 'single', false)).toEqual([[0x845b, 0xe0100]]);
  expect(previewPieces(VARIANT, 'base', false)).toEqual([[0x845b]]);
  expect(previewPieces(VARIANT, 'unchecked', false)).toEqual([[0x845b]]);
});
