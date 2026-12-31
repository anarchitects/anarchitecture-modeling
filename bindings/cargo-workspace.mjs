import { execFileSync } from 'node:child_process';
import { dirname, join, relative, resolve } from 'node:path';

// Cargo owns its local build directory. Always ask it to check freshness,
// then accept only the selected member's release product from this invocation.
export function buildBinding({
  manifest,
  member,
  target,
  targetDir,
  env,
  addon,
}) {
  // Match nx-rust's macOS install name without passing addon linker flags
  // to dependencies or embedding this checkout's Cargo scratch path.
  const installName = addon && process.platform === 'darwin';
  const messages = execFileSync(
    'cargo',
    [
      installName ? 'rustc' : 'build',
      '--locked',
      '--release',
      '--lib',
      '--manifest-path',
      manifest,
      '--package',
      member,
      '--target',
      target,
      '--target-dir',
      targetDir,
      '--message-format=json-render-diagnostics',
      ...(installName
        ? ['--', `-Clink-arg=-Wl,-install_name,@rpath/${addon}`]
        : []),
    ],
    { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] },
  );
  const library = member.replaceAll('-', '_');
  const filename =
    target === 'wasm32-unknown-unknown'
      ? library + '.wasm'
      : 'lib' + library + (process.platform === 'darwin' ? '.dylib' : '.so');
  const product = resolve(targetDir, target, 'release', filename);
  const matches = messages
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
    .filter(
      (m) =>
        m.reason === 'compiler-artifact' &&
        m.manifest_path === resolve(manifest) &&
        m.target.name === library &&
        m.target.crate_types.includes('cdylib') &&
        m.filenames.includes(product),
    );
  if (matches.length !== 1)
    throw new Error(`Expected one Cargo artifact for ${member} at ${product}`);
  console.log(
    `Cargo ${matches[0].fresh ? 'reused' : 'compiled'} ${member} (${target}, release)`,
  );
  return product;
}

// Cargo resolves explicit package.workspace pointers as well as ancestor manifests.
export function bindingWorkspace(memberManifest) {
  const workspace = execFileSync(
    'cargo',
    [
      'locate-project',
      '--workspace',
      '--manifest-path',
      memberManifest,
      '--message-format',
      'plain',
    ],
    { encoding: 'utf8' },
  ).trimEnd();
  const manifest = relative(process.cwd(), workspace);
  return { manifest, lock: join(dirname(manifest), 'Cargo.lock') };
}

// Cargo reads every member manifest when resolving the shared product lock.
export function productManifestsByName() {
  const metadata = JSON.parse(
    execFileSync(
      'cargo',
      ['metadata', '--locked', '--no-deps', '--format-version', '1'],
      { encoding: 'utf8' },
    ),
  );
  return Object.fromEntries(
    metadata.packages.map((pkg) => [
      pkg.name,
      relative(metadata.workspace_root, pkg.manifest_path),
    ]),
  );
}

// The npm package suffixes and private adapter names stay stable across the
// Cargo rename. Only accept complete pairs, including for historical proofs.
export function semanticCrates(names) {
  const found = names.filter((id) =>
    /^(anarchitects-)?modeling-(core|metamodel)$/.test(id),
  );
  const prefix = found.includes('modeling-core') ? '' : 'anarchitects-';
  const core = prefix + 'modeling-core';
  const meta = prefix + 'modeling-metamodel';
  if (found.length !== 2 || !found.includes(core) || !found.includes(meta))
    throw new Error('Expected a complete semantic crate pair');
  return { 'modeling-core': core, 'modeling-metamodel': meta };
}

// Both Node receipts fingerprint the semantic crates, both addons and shared glue.
export function nodeSourceRoots(manifests) {
  const semantic = semanticCrates(Object.keys(manifests));
  return [
    dirname(manifests[semantic['modeling-core']]),
    dirname(manifests[semantic['modeling-metamodel']]),
    dirname(manifests['modeling-core-node']),
    dirname(manifests['modeling-metamodel-node']),
    'bindings/node',
    'bindings/portable',
  ];
}
