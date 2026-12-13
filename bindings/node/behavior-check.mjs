// Exercise the repository's behavioral specifications through the candidate entries.
import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join, relative, resolve } from 'node:path';

mkdirSync('tmp', { recursive: true });
const dir = mkdtempSync('tmp/binding-specs-');
const wasm = process.argv[2] === '--wasm';
try {
  for (const name of ['modeling-core', 'modeling-metamodel']) {
    const source = join('packages', name, 'src/lib');
    const specs = readdirSync(source)
      .filter((s) => s.endsWith('.spec.ts'))
      .map((s) => join(source, s));
    if (name === 'modeling-metamodel')
      specs.push(
        'packages/modeling-metamodel/tests/assertion-provenance.spec.ts',
      );
    for (const [i, file] of specs.entries()) {
      const content = readFileSync(file, 'utf8').replace(
        /from '([^']+)'/g,
        (original, id) => {
          const internal = [
            '../index.js',
            './composition.js',
            './contracts.js',
            './external-references.js',
            './modeling-metamodel.js',
            './validation.js',
          ];
          const owner = internal.includes(id)
            ? name
            : id.replace('@anarchitects/', '');
          if (!['modeling-core', 'modeling-metamodel'].includes(owner))
            throw new Error('Review new spec import ' + id + ' in ' + file);
          if (wasm)
            return (
              "from '" +
              relative(dir, join('dist/wasm-bindings', owner, 'index.mjs')) +
              "'"
            );
          const entry = process.argv[2]
            ? join(process.argv[2], owner, 'dist/index.js')
            : join('dist/node-bindings', owner, 'index.mjs');
          return "from '" + relative(dir, entry) + "'";
        },
      );
      writeFileSync(join(dir, name + '-' + i + '.spec.ts'), content);
    }
  }
  writeFileSync(
    join(dir, 'config.mts'),
    'export default ' +
      JSON.stringify({
        test: {
          globals: true,
          include: [dir + '/*.spec.ts'],
          ...(wasm && { setupFiles: ['bindings/wasm/behavior-setup.mjs'] }),
        },
      }),
  );
  execFileSync(
    process.execPath,
    [
      resolve('node_modules/vitest/vitest.mjs'),
      'run',
      '--config',
      join(dir, 'config.mts'),
    ],
    { stdio: 'inherit' },
  );
} finally {
  rmSync(dir, { recursive: true, force: true });
}
