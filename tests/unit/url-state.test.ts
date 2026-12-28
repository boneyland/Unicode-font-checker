import { expect, test } from 'vitest';
import { readHash, writeHash } from '../../src/url-state.ts';

test('reads a sequence', () => {
  expect(readHash('#1F469-1F3FD-200D-1F680')).toEqual({ seq: [0x1f469, 0x1f3fd, 0x200d, 0x1f680] });
});
test('reads a search', () => {
  expect(readHash('#q=left%20arrow')).toEqual({ query: 'left arrow' });
});
test('an empty hash is no state', () => {
  expect(readHash('')).toBeNull();
  expect(readHash('#')).toBeNull();
});
test.each(['#zzz', '#110000', '#%E0', '#q=%E0', '#41-', '#' + '41-'.repeat(200) + '41'])('%s is a bad link', (hash) => {
  expect(readHash(hash)).toEqual({ error: "This link doesn't contain a valid character." });
});
test.each([{ seq: [0x41, 0x1f600] }, { query: 'left & right #1' }])('round trip %o', (state) => {
  expect(readHash(writeHash(state))).toEqual(state);
});
test('writes four-digit hex', () => expect(writeHash({ seq: [0x41] })).toBe('#0041'));
test('half of a surrogate pair in a search is replaced, not an error', () => {
  expect(writeHash({ query: 'ab\ud83d' })).toBe('#q=ab%EF%BF%BD');
});
