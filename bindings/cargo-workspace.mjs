import { execFileSync } from 'node:child_process';
import { dirname, join, relative } from 'node:path';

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
