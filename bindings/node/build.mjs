import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import {
  bindingWorkspace,
  productManifestsByName,
  semanticCrateRoots,
} from '../cargo-workspace.mjs';
import { hostTarget } from './loader.mjs';

const targets = {
  'darwin-arm64': 'aarch64-apple-darwin',
  'linux-x64-gnu': 'x86_64-unknown-linux-gnu',
  'linux-x64-musl': 'x86_64-unknown-linux-musl',
};
const platform = hostTarget();
const triple = targets[platform];
const targetDir = resolve('dist/node-bindings/build');
const env = { ...process.env };
if (platform === 'linux-x64-musl') {
  env.CARGO_TARGET_X86_64_UNKNOWN_LINUX_MUSL_RUSTFLAGS =
    '-C target-feature=-crt-static';
}

const args = process.argv.slice(2);
if (
  args.length > 1 ||
  (args.length && !['core', 'metamodel'].includes(args[0]))
) {
  throw new Error('Expected zero arguments or one of core, metamodel.');
}
const capabilities = args.length ? args : ['core', 'metamodel'];

const digest = (file) =>
  createHash('sha256').update(readFileSync(file)).digest('hex');
function sourceFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory())
      return ['target', 'dist'].includes(entry.name) ? [] : sourceFiles(path);
    return /(?:\.rs|\.mjs|Cargo\.(?:toml|lock))$/.test(path) ? [path] : [];
  });
}
const manifests = productManifestsByName();
const inputs = [
  'Cargo.toml',
  'Cargo.lock',
  '.cargo/config.toml',
  'rust-toolchain.toml',
  'bindings/cargo-workspace.mjs',
  ...Object.values(manifests),
  ...semanticCrateRoots(manifests).flatMap(sourceFiles),
  ...sourceFiles('bindings/node'),
  ...sourceFiles('bindings/portable'),
].sort();
const sourceHash = createHash('sha256');
for (const file of new Set(inputs))
  sourceHash.update(file + '\0' + digest(file) + '\n');
const output = (program, args) =>
  execFileSync(program, args, { encoding: 'utf8' }).trim();
function darwinLinker() {
  const { status, stderr, stdout } = spawnSync('xcrun', ['ld', '-v'], {
    encoding: 'utf8',
  });
  if (status !== 0) throw new Error(stderr);
  return (stdout || stderr).trim();
}
const mac = process.platform === 'darwin';
const build = {
  sourceSha256: sourceHash.digest('hex'),
  sourceRevision: env.MODELING_SOURCE_REVISION ?? null,
  target: triple,
  platform,
  profile: 'release',
  node: process.version,
  nodeApi: process.versions.napi,
  nodeSha256: digest(process.execPath),
  rustc: output('rustc', ['-vV']),
  cargo: output('cargo', ['-V']),
  linker: mac ? darwinLinker() : output('ld', ['--version']),
  ...(!mac && {
    libc:
      platform === 'linux-x64-musl'
        ? output('apk', ['list', '--installed', 'musl'])
        : output('dpkg-query', ['-W', 'libc6']),
  }),
  rustFlags: env.RUSTFLAGS ?? null,
  targetRustFlags:
    env[
      'CARGO_TARGET_' + triple.replaceAll('-', '_').toUpperCase() + '_RUSTFLAGS'
    ] ?? null,
  ...(mac && {
    sdk: output('xcrun', ['--show-sdk-version']),
    deploymentTarget:
      env.MACOSX_DEPLOYMENT_TARGET ??
      output('rustc', ['--print', 'deployment-target', '--target', triple]),
  }),
};
for (const name of capabilities) {
  const stem = `modeling-${name}`;
  const memberManifest = `bindings/node/${name}/Cargo.toml`;
  const { lock } = bindingWorkspace(memberManifest);
  execFileSync(
    'cargo',
    [
      'build',
      '--manifest-path',
      memberManifest,
      '--package',
      stem + '-node',
      '--locked',
      '--release',
      '--target',
      triple,
      '--target-dir',
      targetDir,
    ],
    { env, stdio: 'inherit' },
  );

  const dir = resolve('dist/node-bindings', stem);
  mkdirSync(dir, { recursive: true });
  const ext = process.platform === 'darwin' ? 'dylib' : 'so';
  copyFileSync(
    `${targetDir}/${triple}/release/libmodeling_${name}_node.${ext}`,
    `${dir}/${stem}-${platform}.node`,
  );
  if (name === 'metamodel') {
    for (const file of ['arguments.mjs', 'codec-input.mjs', 'results.mjs']) {
      copyFileSync(
        join('bindings/portable/js/metamodel', file),
        join(dir, file),
      );
    }
  }
  copyFileSync('bindings/node/loader.mjs', `${dir}/loader.mjs`);
  copyFileSync(`bindings/portable/js/${name}/entry.mjs`, `${dir}/index.mjs`);
  const binary = `${stem}-${platform}.node`;
  writeFileSync(
    join(dir, `build-${platform}.json`),
    JSON.stringify(
      {
        ...build,
        bindingLockSha256: digest(lock),
        package: stem,
        binary,
        sha256: digest(join(dir, binary)),
        glue: Object.fromEntries(
          readdirSync(dir)
            .filter((file) => file.endsWith('.mjs'))
            .sort()
            .map((file) => [file, digest(join(dir, file))]),
        ),
      },
      null,
      2,
    ) + '\n',
  );
}
