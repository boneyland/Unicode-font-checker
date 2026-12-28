import { isSequence } from '../font-index.ts';
import type { Seq, Support } from '../types.ts';

export interface Subject {
  seq: Seq;
  isEmoji: boolean;
}

export const count = (n: number, one: string, many: string) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;

/** How many fonts can render it. Fonts with only the pieces of an emoji are counted apart from those that combine them. */
export function summary(matches: { support: Support }[], s: Subject, one: string, many: string): string {
  if (!s.isEmoji || !isSequence(s.seq)) return `${count(matches.length, one, many)} can render it.`;
  const of = (support: Support) => matches.filter((m) => m.support === support).length;
  const groups = ([
    [of('single'), 'draws it as one image', 'draw it as one image'],
    [of('pieces'), 'has the pieces only', 'have the pieces only'],
    [of('unchecked'), 'could not be checked', 'could not be checked'],
  ] as const).filter(([n]) => n > 0);
  return groups.map(([n, does, do_], i) =>
    `${i === 0 ? count(n, one, many) : n.toLocaleString('en')} ${n === 1 ? does : do_}.`).join(' ');
}
