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

// Both Node receipts fingerprint the semantic crates, both addons and shared glue.
export function nodeSourceRoots(manifests) {
  return [
    dirname(manifests['modeling-core']),
    dirname(manifests['modeling-metamodel']),
    dirname(manifests['modeling-core-node']),
    dirname(manifests['modeling-metamodel-node']),
    'bindings/node',
    'bindings/portable',
  ];
}
