import { expect, test } from 'vitest';
import {
  parseEmojiTest, parseNameAliases, parseNames, parseNamesList, parseRanges, parseSpecialCasing, parseUnicodeData, parseUnihanLine,
} from '../../scripts/ucd-parse.ts';

test('parseUnicodeData expands First/Last ranges', () => {
  const data = parseUnicodeData(
    '00C9;LATIN CAPITAL LETTER E WITH ACUTE;Lu;0;L;0045 0301;;;;N;;;;00E9;\n' +
      '00BD;VULGAR FRACTION ONE HALF;No;0;ON;<fraction> 0031 2044 0032;;;1/2;N;;;;;\n' +
      '4E00;<CJK Ideograph, First>;Lo;0;L;;;;;N;;;;;\n4E02;<CJK Ideograph, Last>;Lo;0;L;;;;;N;;;;;\n',
  );
  expect(data.get(0xc9)).toEqual({ category: 'Lu', decomposition: { type: 'canonical', to: [0x45, 0x301] }, lower: [0xe9] });
  expect(data.get(0xbd)).toEqual({ category: 'No', decomposition: { type: 'fraction', to: [0x31, 0x2044, 0x32] } });
  expect(data.get(0x4e01)).toEqual({ category: 'Lo' });
  expect(data.size).toBe(5);
});

test('parseNames fills in patterned names and marks them as generated', () => {
  const names = parseNames('0041          ; LATIN CAPITAL LETTER A\n4E00..4E01    ; CJK UNIFIED IDEOGRAPH-*\nAC00          ; HANGUL SYLLABLE GA\n');
  expect(names.get(0x41)).toEqual({ name: 'LATIN CAPITAL LETTER A', generated: false });
  expect(names.get(0x4e01)).toEqual({ name: 'CJK UNIFIED IDEOGRAPH-4E01', generated: true });
  expect(names.get(0xac00)).toEqual({ name: 'HANGUL SYLLABLE GA', generated: true });
});

test('parseNamesList collects aliases, notes and cross references', () => {
  const list = parseNamesList(
    '@@\t2600\tMiscellaneous Symbols\t26FF\n2603\tSNOWMAN\n\t= snowy weather, winter\n\t* drawn with snow\n\tx (white star - 2B51)\n\tx 26C4\n\t: 0045 0301\n@\t\tHeading\n\t* not attached\n2604\tCOMET\n',
  );
  expect(list.get(0x2603)).toEqual({ aliases: ['snowy weather, winter'], notes: ['drawn with snow'], related: [0x2b51, 0x26c4] });
  expect(list.has(0x2604)).toBe(false);
});

test('parseNameAliases keeps file order', () => {
  expect(parseNameAliases('# c\n\n0000;NULL;control\n0000;NUL;abbreviation\n').get(0)).toEqual(['NULL', 'NUL']);
});

test('parseRanges reads single values, ranges and comments', () => {
  expect(parseRanges('# x\n0041..005A    ; Latin # L& [26]\n00AA ; Old_Italic\n')).toEqual([
    [0x41, 0x5a, 'Latin'],
    [0xaa, 0xaa, 'Old_Italic'],
  ]);
});

test('parseSpecialCasing skips conditional rules', () => {
  const m = parseSpecialCasing('00DF; 00DF; 0053 0073; 0053 0053; # SHARP S\n03A3; 03C2; 03A3; 03A3; Final_Sigma; # SIGMA\n');
  expect(m.get(0xdf)).toEqual({ lower: [0xdf], title: [0x53, 0x73], upper: [0x53, 0x53] });
  expect(m.has(0x3a3)).toBe(false);
});

test('parseUnihanLine', () => {
  expect(parseUnihanLine('U+4E2D\tkMandarin\tzhōng')).toEqual({ cp: 0x4e2d, field: 'mandarin', value: 'zhōng' });
  expect(parseUnihanLine('U+4E2D\tkHangul\t중:0E 충:1N')).toEqual({ cp: 0x4e2d, field: 'korean', value: '중 충' });
  expect(parseUnihanLine('U+4E2D\tkFanqie\t陟弓')).toBeNull();
  expect(parseUnihanLine('# comment')).toBeNull();
});

test('parseEmojiTest keeps full forms and components', () => {
  const list = parseEmojiTest(
    '# group: Smileys & Emotion\n# subgroup: heart\n2764 FE0F ; fully-qualified # ❤️ E0.6 red heart\n2764 ; unqualified # ❤ E0.6 red heart\n1F3FB ; component # 🏻 E1.0 light skin tone\n',
  );
  expect(list).toEqual([
    { seq: [0x2764, 0xfe0f], name: 'red heart', version: '0.6', group: 'Smileys & Emotion', subgroup: 'heart' },
    { seq: [0x1f3fb], name: 'light skin tone', version: '1.0', group: 'Smileys & Emotion', subgroup: 'heart' },
  ]);
});
