import { appendFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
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
  prepared.files = prepared.files.filter(
    (pattern) => pattern !== 'dist/**/*.js',
  );
  prepared.files.push(...payloadPaths, 'THIRD-PARTY-NOTICES.txt');
  appendFileSync(
    join(stage, 'README.md'),
    [
      '',
      '## Rust-backed package imports',
      '',
      'On supported Node 24 hosts, import named operations directly from `' +
        manifest.name +
        '`. The root and `./native` load the same prebuilt Node-API addon on Apple Silicon macOS and Linux x64 (glibc or musl). Other targets and unloadable addons fail at import.',
      '',
      'In a browser, import `init` and the named operations from `' +
        manifest.name +
        '`. Configure your bundler for browser resolution, or map the package name to its installed `wasm/index.mjs` in an import map. Serve the adjacent WASM assets over HTTP. Await `init()` before calling modeling functions. The explicit `./wasm` entry uses the same module.',
      '',
      'Bundled dependency notices are in THIRD-PARTY-NOTICES.txt and docs/rust/COPYRIGHT-library.html.',
      '',
    ].join('\n'),
  );
  writeFileSync(
    join(stage, 'package.json'),
    JSON.stringify(prepared, null, 2) + '\n',
  );
  return prepared;
}
