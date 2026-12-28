import { expect, test } from 'vitest';
import type { Support } from '../../src/types.ts';
import { summary } from '../../src/ui/counts.ts';

const ASTRONAUT = { seq: [0x1f469, 0x200d, 0x1f680], isEmoji: true };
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
