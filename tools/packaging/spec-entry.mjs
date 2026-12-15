// Run the unchanged extraction specifications against their built package.
// These relative imports originally named the TypeScript implementation.
import { join } from 'node:path';
export function builtSpecEntry(root) {
  const entries = new Set([
    '../index.js',
    './composition.js',
    './contracts.js',
    './external-references.js',
    './modeling-metamodel.js',
    './validation.js',
  ]);
  return {
    name: 'foundation-built-spec-entry',
    enforce: 'pre',
    resolveId(id, importer) {
      if (
        importer?.startsWith(join(root, 'src/lib/')) &&
        importer.endsWith('.spec.ts') &&
        entries.has(id)
      )
        return join(root, 'dist/index.js');
    },
  };
}
