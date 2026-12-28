import { readFile } from 'node:fs/promises';
import { vi } from 'vitest';

/** Serves public/ to code that calls fetch with a relative URL. */
export function serveFiles() {
  vi.stubGlobal('fetch', async (url: string) => {
    try {
      return new Response(await readFile(new URL(`../../public/${String(url).replace(/^\.?\//, '')}`, import.meta.url)));
    } catch {
      return new Response('not found', { status: 404 });
    }
  });
}
