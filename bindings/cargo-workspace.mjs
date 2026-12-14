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
