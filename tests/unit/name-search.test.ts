import { expect, test } from 'vitest';
import { parseIndex, searchNames } from '../../src/name-search.ts';

const index = parseIndex(
  [
    '0041\tLATIN CAPITAL LETTER A\t\t',
    '2190\tLEFTWARDS ARROW\t\t',
    '2603\tSNOWMAN\tsnowy weather\t',
    '26C4\tSNOWMAN WITHOUT SNOW\t\tcold|snow',
    '2744\tSNOWFLAKE\t\tcold|snow',
    '1F9CA\tICE\tsnowman cube\t',
    '0000\tNULL\tNUL\t',
    '1F469-200D-1F680\twoman astronaut\t\trocket',
  ].join('\n') + '\n',
);
const find = (q: string) => searchNames(index, q).map((h) => h.seq[0]);

test('exact name, then name match, then alias or keyword', () => {
  expect(find('snowman')).toEqual([0x2603, 0x26c4, 0x1f9ca]);
});
test('a tie sorts by code point', () => expect(find('cold')).toEqual([0x26c4, 0x2744]));
test('word order and case do not matter', () => {
  expect(find('arrow LEFT')).toEqual([0x2190]);
  expect(find('left arrow')).toEqual([0x2190]);
});
test('words match from their start only', () => {
  expect(find('snowm')).toContain(0x2603);
  expect(find('owman')).toEqual([]);
});
test('every word must match', () => expect(find('snowman rocket')).toEqual([]));
test('words may match across name and keywords', () => {
  expect(searchNames(index, 'woman rocket')).toEqual([{ seq: [0x1f469, 0x200d, 0x1f680], name: 'woman astronaut' }]);
});
test('aliases are searched', () => expect(find('nul')).toEqual([0]));
test('punctuation alone finds nothing', () => expect(find('--')).toEqual([]));
