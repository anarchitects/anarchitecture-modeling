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
const metamodel = metadata.packages.find(
  (pkg) => pkg.name === 'modeling-metamodel',
);
assert.ok(metamodel, 'Expected the modeling-metamodel workspace member');
const probe = join(
  dirname(metamodel.manifest_path),
  'dist/native/dev/binding_probe',
);
const crate = execFileSync(probe, { encoding: 'utf8' }).trimEnd();
assert.equal(manifest.name, '@anarchitects/' + crate);
console.log('Native process and npm metadata both identify ' + crate);
