declare const __DATA_DIR__: string | undefined;

/** Named after its contents in a build, so files from two versions of the data are never mixed. */
const DIR = typeof __DATA_DIR__ === 'string' ? __DATA_DIR__ : 'data';
export const OUTDATED = 'This page has been updated since you opened it. Reload it to continue.';

const cache = new Map<string, Promise<unknown>>();

export const dataPath = (path: string) => `./${DIR}/${path}`;

async function load<T>(path: string, failure: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(dataPath(path));
    if (res.ok) return (await res.json()) as T;
  } catch {
    throw new Error(failure);
  }
  throw new Error(res.status === 404 ? OUTDATED : failure);
}

/** Fetches a generated JSON file once. A failed fetch is not remembered. */
export function getJson<T>(path: string, failure: string): Promise<T> {
  let pending = cache.get(path) as Promise<T> | undefined;
  if (!pending) {
    pending = load<T>(path, failure);
    pending.catch(() => cache.delete(path));
    cache.set(path, pending);
  }
  return pending;
}
