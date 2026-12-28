import { dataPath, OUTDATED } from './data.ts';
import workerUrl from './search-worker.ts?worker&url';
import type { SearchHit } from './types.ts';

type Reply = { id: number; hits: SearchHit[] } | { id: number; error: string };
const waiting = new Map<number, { resolve: (hits: SearchHit[]) => void; reject: (e: Error) => void }>();
let worker: Worker | undefined;
let lastId = 0;

/** The error event says nothing about the cause, so ask for the file again. After an update it is gone. */
async function whyItFailed(): Promise<string> {
  const res = await fetch(workerUrl, { method: 'HEAD', cache: 'no-store' }).catch(() => null);
  return res?.status === 404 ? OUTDATED : 'Could not load the search index';
}

function start(): Worker {
  const w = new Worker(workerUrl, { type: 'module' });
  w.onmessage = ({ data }: MessageEvent<Reply>) => {
    const request = waiting.get(data.id);
    waiting.delete(data.id);
    if ('hits' in data) request?.resolve(data.hits);
    else request?.reject(new Error(data.error));
  };
  w.onerror = async () => {
    const failed = [...waiting.values()];
    waiting.clear();
    worker = undefined;
    const message = await whyItFailed();
    for (const { reject } of failed) reject(new Error(message));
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
