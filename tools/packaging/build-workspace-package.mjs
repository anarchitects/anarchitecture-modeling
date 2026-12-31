// The private workspace build targets the current Node host. Release archives
// are assembled separately from all native builds and the WASM build.
import assert from 'node:assert/strict';
import {
  cpSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { workspaceEntry, workspaceGlue } from './workspace-runtime.mjs';
import { digest } from '../boundaries/policy.mjs';
import { hostTarget } from '../../bindings/node/loader.mjs';

const name = process.argv[2];
assert.ok(['modeling-core', 'modeling-metamodel'].includes(name));
const root = join('packages', name);
const output = join(root, 'dist');
const built = join('dist/node-bindings', name);
const host = hostTarget();
const runtime = JSON.parse(readFileSync(join(built, 'runtime.json')));
assert.equal(runtime.binary, name + '-' + host + '.node');
assert.deepEqual(
  Object.keys(runtime.glue).sort(),
  Object.keys(workspaceGlue(name)).sort(),
);
rmSync(output, { recursive: true, force: true });
mkdirSync(join(output, 'native'), { recursive: true });
cpSync(join(root, 'src'), output, {
  recursive: true,
  filter: (path) => statSync(path).isDirectory() || path.endsWith('.d.ts'),
});
for (const [file, hash] of Object.entries({
  ...runtime.glue,
  [runtime.binary]: runtime.sha256,
})) {
  const bytes = readFileSync(join(built, file));
  assert.equal(digest(bytes), hash, file);
  writeFileSync(join(output, 'native', file), bytes);
}
writeFileSync(join(output, 'index.js'), workspaceEntry);
