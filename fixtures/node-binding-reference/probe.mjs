import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import manifest from '@anarchitects/modeling-metamodel/package.json' with { type: 'json' };

const metadata = JSON.parse(
  execFileSync(
    'cargo',
    ['metadata', '--frozen', '--no-deps', '--format-version', '1'],
    {
      cwd: new URL('../..', import.meta.url),
      encoding: 'utf8',
    },
  ),
);
const defaults = metadata.packages.filter((pkg) =>
  metadata.workspace_default_members.includes(pkg.id),
);
assert.deepEqual(defaults.map((pkg) => pkg.name).sort(), [
  'anarchitects-modeling-core',
  'anarchitects-modeling-metamodel',
]);
const metamodel = defaults.find(
  (pkg) => pkg.name === 'anarchitects-modeling-metamodel',
);
const probe = join(
  dirname(metamodel.manifest_path),
  'dist/native/dev',
  process.platform === 'win32' ? 'binding_probe.exe' : 'binding_probe',
);
const crate = execFileSync(probe, { encoding: 'utf8' }).trimEnd();
assert.equal(crate, metamodel.name);
assert.equal(manifest.name, '@anarchitects/modeling-metamodel');
console.log('Native ' + crate + ' supplies ' + manifest.name);
