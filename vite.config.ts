import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/** A name for public/data that changes whenever its contents do. */
function dataDir(): string {
  const root = 'public/data';
  const hash = createHash('sha256');
  const files = readdirSync(root, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name));
  for (const file of files.sort()) hash.update(file).update(readFileSync(file));
  return `data-${hash.digest('hex').slice(0, 12)}`;
}

/**
 * Font ids shift when fonts are added, so a tab left open during an update must not read the new files with the old
 * list. With the folder renamed it gets a 404 instead, and asks for a reload.
 */
const versionedData = (dir: string): Plugin => ({
  name: 'versioned-data',
  writeBundle: { sequential: true, order: 'post', handler: (options) => renameSync(join(options.dir!, 'data'), join(options.dir!, dir)) },
});

/** Links the commit that the page was built from. Only GitHub Actions sets GITHUB_SHA, so a local build shows none. */
const commitLink = (sha = process.env.GITHUB_SHA): Plugin => ({
  name: 'commit-link',
  transformIndexHtml: (html) => html.replace('<!-- commit -->', sha
    ? `<a href="https://github.com/boneyland/Unicode-font-checker/commit/${sha}" aria-label="Deployed commit ${sha.slice(0, 7)}"><code>${sha.slice(0, 7)}</code></a>`
    : ''),
});

export default defineConfig(({ command }) => {
  const dir = command === 'build' ? dataDir() : null;
  return {
    base: './',
    build: { target: 'es2022' },
    define: dir ? { __DATA_DIR__: JSON.stringify(dir) } : {},
    plugins: [commitLink(), ...(dir ? [versionedData(dir)] : [])],
    worker: { format: 'es' },
    test: { include: ['tests/{unit,data}/**/*.test.ts'], testTimeout: 60_000 },
  };
});
