// Assemble the reviewed local candidates independently of the release executor.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  appendFileSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
  renameSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  bindingWorkspace,
  productManifestsByName,
  nodeSourceRoots,
} from '../../bindings/cargo-workspace.mjs';
import { digest } from '../boundaries/policy.mjs';
import { stagePackage, packStage } from '../publishing/prepare.mjs';
import { verifyLegalFiles } from '../publishing/legal.mjs';

const read = (f) => JSON.parse(readFileSync(f));
const pins = read('tools/binding-candidates/inputs.json');
const name = process.argv[2];
assert.ok(Object.hasOwn(pins.packages, name), 'Expected a capability name');
// CI consumes the authenticated artifacts from its own prerequisite jobs.
const canonical = process.env.MODELING_SOURCE_REVISION !== undefined;
const sourceRevision = canonical
  ? process.env.MODELING_SOURCE_REVISION
  : pins.source;
assert.match(sourceRevision, /^[a-f0-9]{40}$/);
const pin = pins.packages[name];
const pkg = 'packages/' + name;
const manifest = read(pkg + '/package.json');
const manifests = productManifestsByName();
const nodeWorkspace = bindingWorkspace(manifests[name + '-node']);
const wasmWorkspace = bindingWorkspace(pkg + '/bindings/wasm/Cargo.toml');
const coreVersion = read('packages/modeling-core/package.json').version;
const output = resolve(
  process.argv[3] ?? join('dist/binding-candidates', name),
);
const nativeGlue = [
  'index.mjs',
  'loader.mjs',
  ...(name === 'modeling-metamodel'
    ? ['arguments.mjs', 'codec-input.mjs', 'results.mjs']
    : []),
].sort();
const wasmFiles = [
  'backend.mjs',
  'backend_bg.wasm',
  'adapter.mjs',
  'entry.mjs',
  'index.mjs',
  'index.d.ts',
  'loader.mjs',
  'transport.mjs',
  ...(name === 'modeling-metamodel'
    ? ['arguments.mjs', 'codec-input.mjs', 'results.mjs', 'constants.mjs']
    : []),
].sort();
const platforms = [
  ['darwin-arm64', 'aarch64-apple-darwin', 'dist/node-bindings'],
  [
    'linux-x64-gnu',
    'x86_64-unknown-linux-gnu',
    'dist/binding-inputs/node-addons-ubuntu-x64',
  ],
  [
    'linux-x64-musl',
    'x86_64-unknown-linux-musl',
    'dist/binding-inputs/node-addons-alpine-x64',
  ],
];
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const checked = (file, hash) => {
  const bytes = readFileSync(file);
  assert.equal(digest(bytes), hash, 'Input digest differs: ' + file);
  return bytes;
};
const nativeRoots = nodeSourceRoots(manifests);
function objectsAreCurrent() {
  const paths = [
    'Cargo.toml',
    'Cargo.lock',
    '.cargo/config.toml',
    'rust-toolchain.toml',
    ...nativeRoots,
    'bindings/cargo-workspace.mjs',
    nodeWorkspace.manifest,
    nodeWorkspace.lock,
    wasmWorkspace.manifest,
    wasmWorkspace.lock,
    pkg + '/bindings',
    pkg + '/src',
    pkg + '/package.json',
    'packages/modeling-core/package.json',
    pkg + '/README.md',
    'docs/consumer',
    'LICENSE',
    'NOTICE',
    'yarn.lock',
  ];
  git('diff', '--exit-code', '--no-ext-diff', sourceRevision, '--', ...paths);
}
objectsAreCurrent();
if (canonical) assert.equal(git('rev-parse', 'HEAD'), sourceRevision);
function buildManifest(file, baseline) {
  return JSON.parse(canonical ? readFileSync(file) : checked(file, baseline));
}
// Recreate the producer's path-and-content fingerprint from the tracked source.
const nativeInputs = git(
  'ls-files',
  'bindings/cargo-workspace.mjs',
  ...nativeRoots,
)
  .split('\n')
  .filter((path) => /(?:\.rs|\.mjs|Cargo\.(?:toml|lock))$/.test(path));
nativeInputs.push(
  ...Object.values(manifests),
  'Cargo.toml',
  'Cargo.lock',
  '.cargo/config.toml',
  'rust-toolchain.toml',
);
const nativeHash = createHash('sha256');
for (const path of new Set(nativeInputs.sort()))
  nativeHash.update(path + '\0' + digest(readFileSync(path)) + '\n');
const nativeDigest = nativeHash.digest('hex');
const records = {};
const files = new Map();
function add(path, bytes) {
  if (files.has(path))
    assert.deepEqual(files.get(path), bytes, 'Different producers for ' + path);
  else files.set(path, bytes);
}
for (const [platform, triple, root] of platforms) {
  const dir = join(root, name);
  const meta = buildManifest(
    join(dir, 'build-' + platform + '.json'),
    pin[platform].buildManifest,
  );
  assert.equal(meta.package, name);
  assert.equal(meta.platform, platform);
  assert.equal(meta.target, triple);
  assert.equal(meta.nodeApi, '10');
  assert.equal(meta.node, 'v24.24.0');
  assert.equal(
    meta.bindingLockSha256,
    digest(readFileSync(nodeWorkspace.lock)),
  );
  assert.equal(meta.sourceSha256, nativeDigest);
  assert.equal(
    meta.sourceRevision,
    canonical || platform === 'darwin-arm64'
      ? sourceRevision
      : pins.linuxSource,
  );
  assert.equal(meta.binary, name + '-' + platform + '.node');
  if (!canonical) assert.equal(meta.sha256, pin[platform].binary);
  const binary = checked(join(dir, meta.binary), meta.sha256);
  if (platform === 'darwin-arm64') {
    assert.equal(binary.readUInt32LE(0), 0xfeedfacf);
    assert.equal(binary.readUInt32LE(4), 0x0100000c);
  } else {
    assert.equal(binary.subarray(0, 6).toString('hex'), '7f454c460201');
    assert.equal(binary.readUInt16LE(18), 62);
    assert.ok(
      binary.includes(
        Buffer.from(
          platform.endsWith('musl') ? 'libc.musl-x86_64.so.1\0' : 'libc.so.6\0',
        ),
      ),
    );
  }
  assert.ok(binary.includes(Buffer.from('napi_register_module_v1\0')));
  add('native/' + meta.binary, binary);
  assert.deepEqual(Object.keys(meta.glue).sort(), nativeGlue);
  for (const f of nativeGlue)
    add('native/' + f, checked(join(dir, f), meta.glue[f]));
  records[platform] = meta;
}
const wasmDir = join('dist/wasm-bindings', name);
const wasm = buildManifest(join(wasmDir, 'build.json'), pin.wasm.buildManifest);
assert.equal(wasm.package, manifest.name);
assert.equal(wasm.target, 'wasm32-unknown-unknown');
git('diff', '--exit-code', sourceRevision, '--', ...Object.keys(wasm.inputs));
for (const file of [wasmWorkspace.manifest, wasmWorkspace.lock]) {
  assert.ok(
    Object.hasOwn(wasm.inputs, file),
    'Missing WASM build input: ' + file,
  );
}
for (const [file, hash] of Object.entries(wasm.inputs)) checked(file, hash);
assert.deepEqual(Object.keys(wasm.artifacts).sort(), wasmFiles);
if (!canonical)
  assert.equal(wasm.artifacts['backend_bg.wasm'], pin.wasm.binary);
for (const file of wasmFiles)
  add('wasm/' + file, checked(join(wasmDir, file), wasm.artifacts[file]));
assert.ok(WebAssembly.validate(files.get('wasm/backend_bg.wasm')));
records.wasm = wasm;

const temp = mkdtempSync(join(tmpdir(), 'modeling-binding-assembly-'));
try {
  function assemble(pass) {
    const stage = join(temp, pass, name),
      dest = join(temp, pass, 'out');
    mkdirSync(dest, { recursive: true });
    const prepared = stagePackage(
      stage,
      name,
      structuredClone(manifest),
      manifest.version,
      coreVersion,
      sourceRevision,
    );
    prepared.exports['./native'] = {
      types: './dist/index.d.ts',
      import: './native/index.mjs',
    };
    prepared.exports['./wasm'] = {
      types: './wasm/index.d.ts',
      import: './wasm/index.mjs',
    };
    prepared.files.push(...files.keys(), 'THIRD-PARTY-NOTICES.txt');
    appendFileSync(
      join(stage, 'README.md'),
      [
        '',
        '## Candidate binding entries',
        '',
        'The default import provides the existing TypeScript implementation. On Node 24, import the same named operations from `' +
          manifest.name +
          '/native`. The archive contains prebuilt Node-API 10 addons for Apple Silicon macOS and Linux x64 (glibc and musl).',
        '',
        'In a browser, import `init` and the named operations from `' +
          manifest.name +
          '/wasm`. Serve the adjacent JavaScript and WebAssembly assets over HTTP, await `init()`, then call the synchronous API.',
        '',
        'Bundled dependency notices are in THIRD-PARTY-NOTICES.txt and docs/rust/COPYRIGHT-library.html.',
        '',
      ].join('\n'),
    );
    writeFileSync(
      join(stage, 'package.json'),
      JSON.stringify(prepared, null, 2) + '\n',
    );
    for (const dir of ['native', 'wasm']) mkdirSync(join(stage, dir));
    for (const [path, bytes] of files) writeFileSync(join(stage, path), bytes);
    execFileSync(
      'python3',
      [
        'tools/binding-candidates/notices.py',
        stage,
        nodeWorkspace.lock,
        wasmWorkspace.lock,
      ],
      {
        stdio: 'inherit',
      },
    );
    const artifact = packStage(stage, dest, prepared);
    verifyLegalFiles(prepared, (path) => readFileSync(join(stage, path)), {
      spdx: 'Apache-2.0',
      licenseFile: 'LICENSE',
      noticeFile: 'NOTICE',
    });
    return artifact;
  }
  const first = assemble('one'),
    second = assemble('two');
  assert.deepEqual(first, second, 'Independent staging differs');
  mkdirSync(output, { recursive: true });
  // Write the receipt last so a reader can always validate the archive it selects.
  const source = join(temp, 'one/out', first.file);
  const staged = mkdtempSync(join(output, '.assembling-'));
  try {
    copyFileSync(source, join(staged, first.file));
    const assemblyInputs = [
      'tools/binding-candidates/assemble.mjs',
      'tools/binding-candidates/inputs.json',
      'tools/binding-candidates/notices.py',
      'tools/binding-candidates/napi-rs-LICENSE',
      'tools/publishing/prepare.mjs',
      'tools/publishing/config.json',
      'tools/publishing/documentation.mjs',
      'tools/boundaries/policy.mjs',
      'tools/boundaries/runtime-baseline.json',
      'yarn.lock',
    ];
    const { packages } = JSON.parse(
      execFileSync('cargo', [
        'metadata',
        '--no-deps',
        '--frozen',
        '--format-version',
        '1',
      ]),
    );
    const semanticCrates = Object.fromEntries(
      (name === 'modeling-core' ? [name] : ['modeling-core', name]).map(
        (crate) => [crate, packages.find((pkg) => pkg.name === crate).version],
      ),
    );
    const receipt = {
      semanticCrates,
      source: sourceRevision,
      assemblyInputs: Object.fromEntries(
        assemblyInputs.map((path) => [path, digest(readFileSync(path))]),
      ),
      yarn: read('package.json').packageManager,
      nx: read('node_modules/nx/package.json').version,
      assembly: canonical ? 'ci' : 'local',
      nativeRun: canonical ? process.env.MODELING_PRODUCER_RUN : pins.nativeRun,
      builders: records,
      node: process.version,
      npm: execFileSync('npm', ['--version'], { encoding: 'utf8' }).trim(),
      artifact: first,
    };
    writeFileSync(
      join(staged, 'assembly.json'),
      JSON.stringify(receipt, null, 2) + '\n',
    );
    for (const file of [first.file, 'assembly.json'])
      renameSync(join(staged, file), join(output, file));
  } finally {
    rmSync(staged, { recursive: true, force: true });
  }
  console.log(first.file, first.sha256, first.files.length + ' packed files');
} finally {
  rmSync(temp, { recursive: true, force: true });
}
