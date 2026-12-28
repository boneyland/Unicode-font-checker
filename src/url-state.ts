import { MAX_CODE_POINT } from './parse-input.ts';
import type { Seq } from './types.ts';

export type UrlState = { seq: Seq } | { query: string };

const BAD_LINK = { error: "This link doesn't contain a valid character." };
const MAX_SEQ = 64;

export function readHash(hash: string): UrlState | { error: string } | null {
  const body = hash.replace(/^#/, '');
  if (!body) return null;
  if (body.startsWith('q=')) {
    try {
      const query = decodeURIComponent(body.slice(2)).slice(0, 100);
      return query ? { query } : null;
    } catch {
      return BAD_LINK;
    }
  }
  const parts = body.split('-');
  if (parts.length > MAX_SEQ || !parts.every((p) => /^[0-9a-f]{1,6}$/i.test(p))) return BAD_LINK;
  const seq = parts.map((p) => parseInt(p, 16));
  return seq.every((cp) => cp <= MAX_CODE_POINT) ? { seq } : BAD_LINK;
}

export function writeHash(state: UrlState): string {
  if ('query' in state) return `#q=${encodeURIComponent(state.query.toWellFormed())}`;
  return `#${state.seq.map((cp) => cp.toString(16).toUpperCase().padStart(4, '0')).join('-')}`;
}
