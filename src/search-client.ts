import { dataPath } from './data.ts';
import type { SearchHit } from './types.ts';

type Reply = { id: number; hits: SearchHit[] } | { id: number; error: string };
const waiting = new Map<number, { resolve: (hits: SearchHit[]) => void; reject: (e: Error) => void }>();
let worker: Worker | undefined;
let lastId = 0;

function start(): Worker {
  const w = new Worker(new URL('./search-worker.ts', import.meta.url), { type: 'module' });
  w.onmessage = ({ data }: MessageEvent<Reply>) => {
    const request = waiting.get(data.id);
    waiting.delete(data.id);
    if ('hits' in data) request?.resolve(data.hits);
    else request?.reject(new Error(data.error));
  };
  w.onerror = () => {
    for (const { reject } of waiting.values()) reject(new Error('Could not load the search index'));
    waiting.clear();
    worker = undefined;
  };
  return w;
}

/** Finds characters by name in a background worker. The index downloads on first use. */
export function search(query: string): Promise<SearchHit[]> {
  worker ??= start();
  const id = ++lastId;
  const url = new URL(dataPath('search.txt'), document.baseURI).href;
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    worker!.postMessage({ id, query, url });
  });
}
