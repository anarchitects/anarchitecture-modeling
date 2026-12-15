import { defineConfig } from 'vitest/config';

import { builtSpecEntry } from '../../tools/packaging/spec-entry.mjs';

export default defineConfig(() => ({
  plugins: [builtSpecEntry(import.meta.dirname)],
  root: import.meta.dirname,
  cacheDir: '../../node_modules/.vite/packages/modeling-metamodel',
  test: {
    name: 'modeling-metamodel',
    watch: false,
    globals: true,
    environment: 'node',
    include: ['{src,tests}/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'],
    reporters: ['default'],
    coverage: {
      reportsDirectory: './test-output/vitest/coverage',
      provider: 'v8' as const,
    },
  },
}));
