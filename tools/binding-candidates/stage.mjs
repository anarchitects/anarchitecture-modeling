import { appendFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { rustRootReadme } from '../publishing/documentation.mjs';
import { stagePackage } from '../publishing/prepare.mjs';

export function stageBindingPackage(
  stage,
  name,
  manifest,
  coreVersion,
  sourceRevision,
  payloadPaths,
) {
  const prepared = stagePackage(
    stage,
    name,
    manifest,
    manifest.version,
    coreVersion,
    sourceRevision,
    { declarationsOnly: true },
  );
  const native = { types: './dist/index.d.ts', import: './native/index.mjs' };
  const wasm = { types: './wasm/index.d.ts', import: './wasm/index.mjs' };
  prepared.main = prepared.module = native.import;
  prepared.browser = wasm.import;
  prepared.exports = {
    ...prepared.exports,
    '.': { node: native, default: wasm },
    './native': native,
    './wasm': wasm,
  };
  prepared.files.push(...payloadPaths, 'THIRD-PARTY-NOTICES.txt');
  appendFileSync(join(stage, 'README.md'), rustRootReadme(manifest.name));
  writeFileSync(
    join(stage, 'package.json'),
    JSON.stringify(prepared, null, 2) + '\n',
  );
  return prepared;
}
