import { OUTDATED } from './data.ts';
import { parseIndex, searchNames, type SearchEntry } from './name-search.ts';

const FAILURE = 'Could not load the search index';
let entries: Promise<SearchEntry[]> | undefined;

async function load(url: string): Promise<SearchEntry[]> {
  const res = await fetch(url);
  if (res.status === 404) throw new Error(OUTDATED);
  if (!res.ok) throw new Error(FAILURE);
  return parseIndex(await res.text());
}

self.onmessage = async ({ data }: MessageEvent<{ id: number; query: string; url: string }>) => {
  try {
    entries ??= load(data.url);
    self.postMessage({ id: data.id, hits: searchNames(await entries, data.query) });
  } catch (e) {
    entries = undefined;
    self.postMessage({ id: data.id, error: e instanceof Error && e.message === OUTDATED ? OUTDATED : FAILURE });
  }
};
