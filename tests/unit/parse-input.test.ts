import { describe, expect, test } from 'vitest';
import { formatCp, parseInput, seqToString, splitGraphemes } from '../../src/parse-input.ts';

const cps = (text: string) => {
  const r = parseInput(text);
  return r.kind === 'codepoints' ? r.seqs : r.kind;
};

describe('code point input', () => {
  test.each([
    ['U+1F600', [[0x1f600]]],
    ['u+e9', [[0xe9]]],
    ['0x1F600', [[0x1f600]]],
    ['1F600', [[0x1f600]]],
    ['\\u00e9', [[0xe9]]],
    ['\\u{1F600}', [[0x1f600]]],
    ['\\U{1F600}', [[0x1f600]]],
    ['\\U0001F600', [[0x1f600]]],
    ['\\U0001F469\\u200d\\U0001F680', [[0x1f469, 0x200d, 0x1f680]]],
    ['\\U00E9', [[0xe9]]],
    ['\\uD83D\\uDE00', [[0x1f600]]],
    ['&#233;', [[0xe9]]],
    ['&#xE9;', [[0xe9]]],
    ['\\uD83D', [[0xd83d]]],
    ['U+1F469 U+200D U+1F680', [[0x1f469, 0x200d, 0x1f680]]],
    ['U+1F469U+200DU+1F680', [[0x1f469, 0x200d, 0x1f680]]],
    ['1F469 200D 1F680', [[0x1f469, 0x200d, 0x1f680]]],
    ['U+0041 U+0042', [[0x41], [0x42]]],
    [' U+0041\n', [[0x41]]],
    ['U+0020', [[0x20]]],
    ['U+0000', [[0]]],
  ])('%s', (text, want) => expect(cps(text)).toEqual(want));

  test.each(['U+110000', '\\u{110000}', '&#x110000;', '0x110000'])('%s is out of range', (text) => {
    expect(parseInput(text)).toEqual({
      kind: 'error',
      message: 'U+110000 is out of range. The highest code point is U+10FFFF.',
    });
  });
});

describe('literal input', () => {
  test('digits stay literal, with a suggestion', () => {
    expect(parseInput('1234')).toMatchObject({ kind: 'literal', suggestion: [0x1234] });
    expect(parseInput('1234')).not.toHaveProperty('query');
  });
  test('words that happen to be hex search, with a suggestion', () => {
    expect(parseInput('face')).toMatchObject({ kind: 'literal', query: 'face', suggestion: [0xface] });
  });
  test('no suggestion beyond the last code point', () => {
    expect(parseInput('999999')).not.toHaveProperty('suggestion');
  });
  test('a single character', () => {
    expect(parseInput('A')).toEqual({ kind: 'literal', seqs: [[0x41]], truncated: false });
  });
  test('words become a name query', () => {
    expect(parseInput('arrow left')).toMatchObject({ kind: 'literal', query: 'arrow left' });
  });
  test('non-ASCII text does not search', () => {
    expect(parseInput('é中')).not.toHaveProperty('query');
  });
  test('long text does not search', () => {
    expect(parseInput('word '.repeat(50))).not.toHaveProperty('query');
  });
  test('an emoji sequence is one item', () => {
    expect(parseInput('👩🏽‍🚀')).toMatchObject({ seqs: [[0x1f469, 0x1f3fd, 0x200d, 0x1f680]] });
  });
  test('surrounding whitespace is dropped unless it is all there is', () => {
    expect(parseInput('é\n')).toMatchObject({ seqs: [[0xe9]] });
    expect(parseInput(' ')).toMatchObject({ seqs: [[0x20]] });
    expect(parseInput(' \n')).toMatchObject({ seqs: [[0x20]] });
    expect(parseInput('\u00a0')).toMatchObject({ seqs: [[0xa0]] });
    expect(parseInput('\u3000')).toMatchObject({ seqs: [[0x3000]] });
  });
  test('empty', () => expect(parseInput('')).toEqual({ kind: 'empty' }));
  test('1 MB of text is cut at 200 characters quickly', () => {
    const text = 'é中😀 '.repeat(250_000);
    const start = performance.now();
    const r = parseInput(text);
    expect(performance.now() - start).toBeLessThan(200);
    expect(r).toMatchObject({ kind: 'literal', truncated: true });
    expect(r.kind === 'literal' && r.seqs.length).toBe(200);
  });
});

test('long runs of whitespace inside text are handled quickly', () => {
  const start = performance.now();
  parseInput(`a${'\t'.repeat(50_000)}b`);
  expect(performance.now() - start).toBeLessThan(200);
});

test('splitGraphemes reports truncation only when something was cut', () => {
  expect(splitGraphemes('abc', 3)).toEqual({ seqs: [[0x61], [0x62], [0x63]], truncated: false });
  expect(splitGraphemes('abcd', 3).truncated).toBe(true);
});

test('formatting', () => {
  expect(formatCp(0x41)).toBe('U+0041');
  expect(formatCp(0x1f600)).toBe('U+1F600');
  expect(seqToString([0x1f600, 0x41])).toBe('😀A');
});

test('a long list of code points reports that it was cut', () => {
  expect(parseInput('U+4E2D '.repeat(201))).toMatchObject({ kind: 'codepoints', truncated: true });
  expect(parseInput('U+4E2D '.repeat(200))).toMatchObject({ kind: 'codepoints', truncated: false });
});
