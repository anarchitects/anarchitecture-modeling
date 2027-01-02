// Only a full matrix can produce a public npm candidate.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { hostTarget, nativeTargets } from '../../bindings/node/loader.mjs';
import { assertNativePayload } from '../binding-candidates/stage.mjs';
import { digest } from '../boundaries/policy.mjs';
import { packStage } from '../publishing/prepare.mjs';

const read = (file) => JSON.parse(readFileSync(file));
const root = 'packages/modeling-workbench';
const manifest = read(root + '/package.json');
const out = resolve('dist/workbench');
const stage = mkdtempSync(join(tmpdir(), 'workbench-stage-'));
const native = { types: './dist/index.d.ts', import: './native/index.mjs' };
const wasm = { types: './wasm/index.d.ts', import: './wasm/index.mjs' };
const sources = {
  'darwin-arm64': 'dist/node-bindings',
  'darwin-x64': 'dist/binding-inputs/node-addons-macos-x64',
  'linux-arm64-gnu': 'dist/binding-inputs/node-addons-debian-arm64',
  'linux-x64-gnu': 'dist/binding-inputs/node-addons-ubuntu-x64',
  'linux-x64-musl': 'dist/binding-inputs/node-addons-alpine-x64',
};
const matrix = process.env.WORKBENCH_MATRIX === 'true';
const platforms = matrix ? Object.keys(nativeTargets) : [hostTarget()];
const copy = (file, to, hash) => {
  if (hash !== undefined) assert.equal(digest(readFileSync(file)), hash, file);
  copyFileSync(file, join(stage, to));
};
try {
  mkdirSync(out, { recursive: true });
  for (const dir of ['native', 'wasm', 'dist']) mkdirSync(join(stage, dir));
  for (const file of ['LICENSE', 'NOTICE']) copy(file, file);
  copy(root + '/README.md', 'README.md');
  copy(root + '/src/index.d.ts', 'dist/index.d.ts');
  execFileSync(
    'python3',
    ['tools/binding-candidates/notices.py', stage, 'Cargo.lock', 'Cargo.lock'],
    { stdio: 'inherit' },
  );
  const local = 'dist/node-bindings/modeling-workbench';
  const base = read(local + '/build-' + hostTarget() + '.json');
  for (const file of ['loader.mjs', 'index.mjs'])
    copy(local + '/' + file, 'native/' + file, base.glue[file]);
  for (const platform of platforms) {
    const from = matrix ? sources[platform] + '/modeling-workbench' : local;
    const receipt = read(from + '/build-' + platform + '.json');
    const binary = 'modeling-workbench-' + platform + '.node';
    assert.equal(receipt.binary, binary);
    assert.ok(receipt.sha256);
    assert.equal(receipt.package, 'modeling-workbench');
    assert.equal(receipt.platform, platform);
    assert.equal(receipt.target, nativeTargets[platform]);
    assert.equal(receipt.sourceSha256, base.sourceSha256);
    assert.equal(receipt.sourceRevision, base.sourceRevision);
    assert.deepEqual(receipt.glue, base.glue);
    assertNativePayload(platform, readFileSync(from + '/' + binary));
    copy(from + '/' + binary, 'native/' + binary, receipt.sha256);
  }
  const web = 'dist/wasm-bindings/modeling-workbench';
  const build = read(web + '/build.json');
  assert.equal(build.package, manifest.name);
  for (const file of [
    'adapter.mjs',
    'entry.mjs',
    'index.mjs',
    'loader.mjs',
    'backend.mjs',
    'backend_bg.wasm',
    'index.d.ts',
  ]) {
    assert.ok(build.artifacts[file]);
    copy(web + '/' + file, 'wasm/' + file, build.artifacts[file]);
  }
  if (matrix) {
    assert.match(base.sourceRevision, /^[a-f0-9]{40}$/);
    assert.equal(base.sourceRevision, process.env.MODELING_SOURCE_REVISION);
  }
  const prepared = {
    ...manifest,
    private: !matrix,
    description:
      'Headless modeling authoring and projections for Node and browser hosts.',
    repository: {
      type: 'git',
      url: 'git+https://github.com/anarchitects/anarchitecture-modeling.git',
      directory: root,
    },
    main: native.import,
    module: native.import,
    browser: wasm.import,
    ...(matrix
      ? {
          publishConfig: {
            registry: 'https://registry.npmjs.org',
            access: 'public',
            provenance: true,
          },
        }
      : {}),
    types: native.types,
    exports: {
      '.': { node: native, default: wasm },
      './native': native,
      './wasm': wasm,
      './package.json': './package.json',
    },
    dependencies: Object.fromEntries(
      ['modeling-core', 'modeling-metamodel'].map((name) => [
        '@anarchitects/' + name,
        read('packages/' + name + '/package.json').version,
      ]),
    ),
  };
  writeFileSync(
    join(stage, 'package.json'),
    JSON.stringify(prepared, null, 2) + '\n',
  );
  const crate = execFileSync('python3', ['tools/workbench/native.py', 'pack'], {
    stdio: ['ignore', 'pipe', 'inherit'],
    encoding: 'utf8',
  }).trim();
  const rust = { file: crate, sha256: digest(readFileSync(join(out, crate))) };
  const packed = packStage(stage, out, prepared);
  if (matrix) {
    assert.deepEqual(packStage(stage, out, prepared), packed);
    const payloads = Object.fromEntries(
      packed.files
        .filter((f) => /\.(node|wasm)$/.test(f.path))
        .map((f) => [f.path, digest(readFileSync(join(stage, f.path)))]),
    );
    writeFileSync(
      join(out, 'payloads.json'),
      JSON.stringify(payloads, null, 2) + '\n',
    );
  }
  writeFileSync(
    join(out, 'proof.json'),
    JSON.stringify({ platforms, rust, ...packed }, null, 2) + '\n',
  );
  console.log(packed.file, platforms, packed.sha256);
} finally {
  rmSync(stage, { recursive: true, force: true });
}
