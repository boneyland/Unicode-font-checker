const cache = new Map<string, Promise<unknown>>();

export const dataPath = (path: string) => `./data/${path}`;

/** Fetches a generated JSON file once. A failed fetch is not remembered. */
export function getJson<T>(path: string, failure: string): Promise<T> {
  let pending = cache.get(path) as Promise<T> | undefined;
  if (!pending) {
    pending = fetch(dataPath(path)).then((res) => {
      if (!res.ok) throw new Error(failure);
      return res.json() as Promise<T>;
    }).catch(() => {
      cache.delete(path);
      throw new Error(failure);
    });
    cache.set(path, pending);
  }
  return pending;
}
