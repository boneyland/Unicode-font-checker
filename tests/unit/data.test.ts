import { afterEach, expect, test, vi } from 'vitest';
import { getJson } from '../../src/data.ts';

afterEach(() => vi.unstubAllGlobals());

test('a file missing after an update asks for a reload', async () => {
  vi.stubGlobal('fetch', async () => new Response('', { status: 404 }));
  await expect(getJson('gone.json', 'Could not load it')).rejects.toThrow('This page has been updated since you opened it. Reload it to continue.');
});
test('other failures keep their message and are retried', async () => {
  vi.stubGlobal('fetch', async () => new Response('', { status: 500 }));
  await expect(getJson('x.json', 'Could not load it')).rejects.toThrow('Could not load it');
  vi.stubGlobal('fetch', async () => Response.json(1));
  expect(await getJson('x.json', 'Could not load it')).toBe(1);
});
