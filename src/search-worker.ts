import { parseIndex, searchNames, type SearchEntry } from './name-search.ts';

let entries: Promise<SearchEntry[]> | undefined;

async function load(url: string): Promise<SearchEntry[]> {
  const res = await fetch(url);
  if (!res.ok) throw new Error('Could not load the search index');
  return parseIndex(await res.text());
}

self.onmessage = async ({ data }: MessageEvent<{ id: number; query: string; url: string }>) => {
  try {
    entries ??= load(data.url);
    self.postMessage({ id: data.id, hits: searchNames(await entries, data.query) });
  } catch {
    entries = undefined;
    self.postMessage({ id: data.id, error: 'Could not load the search index' });
  }
};
