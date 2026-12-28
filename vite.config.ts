import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './',
  build: { target: 'es2022' },
  worker: { format: 'es' },
  test: { include: ['tests/{unit,data}/**/*.test.ts'], testTimeout: 60_000 },
});
