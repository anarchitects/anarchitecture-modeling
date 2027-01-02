import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import {
  bindingWorkspace,
  buildBinding,
  productManifestsByName,
  nodeSourceRoots,
} from '../cargo-workspace.mjs';
import { hostTarget, nativeTargets } from './loader.mjs';

const platform = hostTarget();
const triple = nativeTargets[platform];
const env = { ...process.env };
if (platform === 'linux-x64-musl') {
  env.CARGO_TARGET_X86_64_UNKNOWN_LINUX_MUSL_RUSTFLAGS =
    '-C target-feature=-crt-static';
}

const args = process.argv.slice(2);
if (
  args.length > 1 ||
  (args.length && !['core', 'metamodel', 'workbench'].includes(args[0]))
) {
  throw new Error(
    'Expected zero arguments or one of core, metamodel or workbench.',
  );
}
const capabilities = args.length ? args : ['core', 'metamodel'];
const stage = (name) => resolve('dist/node-bindings', 'modeling-' + name);
for (const name of capabilities)
  rmSync(stage(name), { recursive: true, force: true });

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
  ...nodeSourceRoots(manifests).flatMap(sourceFiles),
  ...(capabilities.includes('workbench')
    ? [
        'packages/modeling-workbench/rust/src',
        'packages/modeling-workbench/bindings/napi',
      ].flatMap(sourceFiles)
    : []),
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
const targetEnv = 'CARGO_TARGET_' + triple.replaceAll('-', '_').toUpperCase();
const toolchain = {
  target: triple,
  platform,
  profile: 'release',
  node: process.version,
  nodeApi: process.versions.napi,
  nodeSha256: digest(process.execPath),
  rustc: output(env.RUSTC ?? 'rustc', ['-vV']),
  cargo: output('cargo', ['-V']),
  linker: mac ? darwinLinker() : output('ld', ['--version']),
  ...(!mac && {
    libc:
      platform === 'linux-x64-musl'
        ? output('apk', ['list', '--installed', 'musl'])
        : output('dpkg-query', ['-W', 'libc6']),
  }),
  rustFlags: env.RUSTFLAGS ?? null,
  targetRustFlags: env[targetEnv + '_RUSTFLAGS'] ?? null,
  ...(mac && {
    sdk: output('xcrun', ['--show-sdk-version']),
    deploymentTarget:
      env.MACOSX_DEPLOYMENT_TARGET ??
      output(env.RUSTC ?? 'rustc', [
        '--print',
        'deployment-target',
        '--target',
        triple,
      ]),
  }),
};
// Cargo can consider a dylib fresh after MACOSX_DEPLOYMENT_TARGET changes.
// Share its scratch space only within the same native build environment.
const context = createHash('sha256')
  .update(
    JSON.stringify([
      toolchain,
      env.CARGO_ENCODED_RUSTFLAGS,
      env[targetEnv + '_LINKER'],
      env.RUSTC,
      env.RUSTC_WRAPPER,
      env.RUSTC_WORKSPACE_WRAPPER,
      mac && output('xcrun', ['--show-sdk-path']),
    ]),
  )
  .digest('hex');
const targetDir = resolve('dist/node-bindings/build', context);
const build = {
  sourceSha256: sourceHash.digest('hex'),
  sourceRevision: env.MODELING_SOURCE_REVISION ?? null,
  ...toolchain,
};
for (const name of capabilities) {
  const stem = `modeling-${name}`;
  const memberManifest = manifests[stem + '-node'];
  const { lock } = bindingWorkspace(memberManifest);
  const dir = stage(name);
  const binary = `${stem}-${platform}.node`;
  const library = buildBinding({
    manifest: memberManifest,
    member: stem + '-node',
    target: triple,
    targetDir,
    env,
    addon: binary,
  });
  mkdirSync(dir, { recursive: true });
  copyFileSync(library, join(dir, binary));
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
  // Workspace assembly consumes only the runtime inventory and its bytes.
  // The full release receipt below must describe the current invocation.
  const runtime = {
    binary,
    sha256: digest(join(dir, binary)),
    glue: Object.fromEntries(
      readdirSync(dir)
        .filter((file) => file.endsWith('.mjs'))
        .sort()
        .map((file) => [file, digest(join(dir, file))]),
    ),
  };
  writeFileSync(
    join(dir, 'runtime.json'),
    JSON.stringify(runtime, null, 2) + '\n',
  );
  writeFileSync(
    join(dir, `build-${platform}.json`),
    JSON.stringify(
      {
        ...build,
        bindingLockSha256: digest(lock),
        package: stem,
        ...runtime,
      },
      null,
      2,
    ) + '\n',
  );
}
