import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import manifest from '@anarchitects/modeling-metamodel/package.json' with { type: 'json' };

const probe = fileURLToPath(
  new URL(
    '../../crates/modeling-metamodel/dist/native/dev/binding_probe',
    import.meta.url,
  ),
);
const crate = execFileSync(probe, { encoding: 'utf8' }).trimEnd();
assert.equal(manifest.name, '@anarchitects/' + crate);
console.log('Native process and npm metadata both identify ' + crate);
