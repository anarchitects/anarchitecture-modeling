import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import {
  bindingWorkspace,
  productManifestsByName,
  semanticCrates,
} from '../cargo-workspace.mjs';
import { pathToFileURL } from 'node:url';

const capability = process.argv[2];
if (!['core', 'metamodel'].includes(capability))
  throw new Error('Expected core or metamodel.');
const name = 'modeling-' + capability;
const pkg = 'packages/' + name;
const adapter = pkg + '/bindings/wasm';
const shared = 'bindings/portable/js/' + capability;
const memberManifest = join(adapter, 'Cargo.toml');
const workspace = bindingWorkspace(memberManifest);
const target = 'wasm32-unknown-unknown';
const root = resolve('dist/wasm-bindings');
const build = join(root, 'build');
const wasmBindgen = process.env.WASM_BINDGEN ?? 'wasm-bindgen';
const output = (command, args) =>
  execFileSync(command, args, { encoding: 'utf8' }).trim();
const digest = (file) =>
  createHash('sha256').update(readFileSync(file)).digest('hex');
const cli = output(wasmBindgen, ['--version']);
const rustc = output(process.env.RUSTC ?? 'rustc', ['-vV']);
const cargo = output('cargo', ['-V']);
if (
  cli !== 'wasm-bindgen 0.2.130' ||
  !rustc.includes('release: 1.100.1\n') ||
  !cargo.startsWith('cargo 1.100.1 ')
)
  throw new Error('Expected Rust/Cargo 1.100.1 and wasm-bindgen-cli 0.2.130.');

execFileSync(
  'cargo',
  [
    'build',
    '--manifest-path',
    memberManifest,
    '-p',
    name + '-wasm',
    '--target',
    target,
    '--target-dir',
    build,
    '--release',
    '--locked',
  ],
  { stdio: 'inherit' },
);
const stage = mkdtempSync(join(root, name + '-'));
try {
  execFileSync(
    wasmBindgen,
    [
      join(build, target, 'release', `modeling_${capability}_wasm.wasm`),
      '--target',
      'web',
      '--no-typescript',
      '--out-name',
      'backend',
      '--out-dir',
      stage,
    ],
    { stdio: 'inherit' },
  );
  renameSync(join(stage, 'backend.js'), join(stage, 'backend.mjs'));
  for (const file of readdirSync(shared))
    copyFileSync(join(shared, file), join(stage, file));
  for (const file of ['loader.mjs', 'transport.mjs'])
    copyFileSync(join('bindings/wasm', file), join(stage, file));
  copyFileSync(join(adapter, 'adapter.mjs'), join(stage, 'adapter.mjs'));
  if (capability === 'metamodel') {
    // Constants are available at import, even before a browser fetches its module.
    const wire = await import(pathToFileURL(join(stage, 'backend.mjs')));
    wire.initSync({ module: readFileSync(join(stage, 'backend_bg.wasm')) });
    writeFileSync(
      join(stage, 'constants.mjs'),
      'export const constants = ' + wire.contracts() + ';\n',
    );
  }
  const api = await import(pathToFileURL(join(stage, 'entry.mjs')));
  const entry = [
    "import * as api from './entry.mjs';",
    "import { synchronous } from './loader.mjs';",
    "export { init } from './loader.mjs';",
    ...Object.entries(api).map(
      ([key, v]) =>
        `export const ${key} = ${typeof v === 'function' ? 'synchronous(api.' + key + ')' : 'api.' + key};`,
    ),
  ];
  writeFileSync(join(stage, 'index.mjs'), entry.join('\n') + '\n');
  writeFileSync(
    join(stage, 'index.d.ts'),
    "export * from '../dist/index.js';\nexport declare function init(): Promise<void>;\n",
  );
  function sources(dir) {
    return readdirSync(dir, { withFileTypes: true }).flatMap((f) => {
      const path = join(dir, f.name);
      return f.isDirectory() ? sources(path) : [path];
    });
  }
  const manifests = productManifestsByName();
  const semantic = semanticCrates(Object.keys(manifests));
  const semanticSources = (name) =>
    sources(join(dirname(manifests[semantic[name]]), 'src'));
  const inputs = [
    '.cargo/config.toml',
    'Cargo.toml',
    'Cargo.lock',
    'rust-toolchain.toml',
    ...semanticSources('modeling-core'),
    ...sources('bindings/portable/core'),
    ...sources(shared),
    ...sources(adapter),
    ...Object.values(manifests),
    workspace.manifest,
    workspace.lock,
    'bindings/cargo-workspace.mjs',
    'bindings/wasm/build.mjs',
    'bindings/wasm/loader.mjs',
    'bindings/wasm/transport.rs',
    'bindings/wasm/transport.mjs',
    ...(capability === 'metamodel'
      ? [
          ...semanticSources('modeling-metamodel'),
          ...sources('bindings/portable/metamodel'),
          'bindings/portable/equality.rs',
        ]
      : []),
  ].sort();
  const hashes = (files, dir = '.') =>
    Object.fromEntries(files.map((f) => [f, digest(join(dir, f))]));
  const metadata = {
    package: '@anarchitects/' + name,
    entry: './wasm',
    destination: 'wasm/',
    semanticCrate: semantic[name],
    target,
    profile: 'release',
    wasmBindgen: cli,
    rustc,
    cargo,
    rustFlags: process.env.RUSTFLAGS ?? null,
    targetRustFlags:
      process.env.CARGO_TARGET_WASM32_UNKNOWN_UNKNOWN_RUSTFLAGS ?? null,
    inputs: hashes(inputs),
    artifacts: hashes(readdirSync(stage).sort(), stage),
  };
  writeFileSync(
    join(stage, 'build.json'),
    JSON.stringify(metadata, null, 2) + '\n',
  );
  const final = join(root, name);
  mkdirSync(final, { recursive: true });
  for (const file of readdirSync(stage))
    copyFileSync(join(stage, file), join(final, file));
} finally {
  rmSync(stage, { recursive: true, force: true });
}
