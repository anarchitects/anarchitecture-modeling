// Assemble runnable workspace candidates. Release packaging consumes the selected
// target directories separately once every native binary is available.
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  publishedReference,
  stageReferenceDist,
} from '../../tools/conformance/published-reference.mjs';

using reference = publishedReference();
for (const name of ['modeling-core', 'modeling-metamodel']) {
  const pkg = join('packages', name);
  const manifest = JSON.parse(readFileSync(join(pkg, 'package.json'), 'utf8'));
  const dest = join('dist/node-bindings/consumer/node_modules', manifest.name);
  mkdirSync(dest, { recursive: true });
  stageReferenceDist(reference.root, name, join(dest, 'dist'));
  cpSync(join('dist/node-bindings', name), join(dest, 'native'), {
    recursive: true,
  });
  manifest.exports['./native'] = {
    types: './dist/index.d.ts',
    import: './native/index.mjs',
  };
  manifest.files.push('native/*.mjs', 'native/*.node');
  if (name === 'modeling-metamodel') {
    const core = JSON.parse(
      readFileSync('packages/modeling-core/package.json', 'utf8'),
    );
    manifest.dependencies[core.name] = core.version;
  }
  writeFileSync(
    join(dest, 'package.json'),
    JSON.stringify(manifest, null, 2) + '\n',
  );
}
