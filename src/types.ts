export type Seq = number[];

export type ParseResult =
  | { kind: 'empty' }
  | { kind: 'error'; message: string }
  | { kind: 'codepoints'; seqs: Seq[]; truncated: boolean }
  | { kind: 'literal'; seqs: Seq[]; truncated: boolean; query?: string; suggestion?: Seq };

export interface CharInfo {
  cp: number;
  name: string;
  aliases: string[];
  block: string;
  script: string;
  category: string;
  age: string | null;
  status: 'assigned' | 'unassigned' | 'private' | 'surrogate' | 'noncharacter';
  upper?: Seq;
  lower?: Seq;
  title?: Seq;
  decomposition?: { type: string; to: Seq };
  related: number[];
  notes: string[];
  /** The version of Unicode that all of this comes from. */
  unicodeVersion: string;
  han?: { definition?: string; mandarin?: string; cantonese?: string; japanese?: string; korean?: string };
}

export interface EmojiInfo {
  seq: Seq;
  name: string;
  version: string;
  group: string;
  subgroup: string;
  keywords: string[];
}

export interface PublicFont {
  id: number;
  family: string;
  category: string;
  color: boolean;
  license: string;
  source: 'google' | 'self';
  url: string;
  /** Google fonts without a regular style: css2 axis spec such as wght@300. */
  variant?: string;
  /** Self-hosted fonts: path with {shard}, one file per 1,024 code points. */
  file?: string;
  slices?: number[];
  /** Self-hosted fonts: the marks and joiners that are in every slice, range-encoded. Not set if it has none. */
  shared?: string;
  /** Set if the build found that the font has no variants, listed or shaped. */
  noVariants?: boolean;
}

/**
 * 'single': draws the sequence as one image, or has the variant. 'pieces': has the parts of the sequence but doesn't
 * combine them. 'base': has the character but not the variant. 'unchecked': has the parts, and that is all we know.
 */
export type Support = 'single' | 'pieces' | 'base' | 'unchecked';

export interface PublicMatch {
  font: PublicFont;
  support: Support;
  /** Names of the font's other shapes for a single character, such as "slashed". Null if they could not be loaded. */
  alternates: string[] | null;
}

export interface LocalMatch {
  family: string;
  styles: { name: string; postscriptName: string }[];
  color: boolean;
  support: Support;
}

export interface SearchHit {
  seq: Seq;
  name: string;
}
