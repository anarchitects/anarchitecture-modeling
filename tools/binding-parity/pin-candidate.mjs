import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { nativeTargets } from '../../bindings/node/loader.mjs';
import { semanticCrates } from '../../bindings/cargo-workspace.mjs';
import oracle from './oracle.json' with { type: 'json' };

// Run with the canonical pair and an independently selected producer revision.
// With staged Cargo evidence, extend the same identities for the native proof.
const [revision, pair, output, cargoFile] = process.argv.slice(2);
assert.match(revision, /^[0-9a-f]{40}$/);
const read = (file) => JSON.parse(readFileSync(file));
const fixtureTree = execFileSync(
  'git',
  ['rev-parse', revision + ':fixtures/conformance/v1'],
  { encoding: 'utf8' },
).trim();
assert.equal(fixtureTree, oracle.fixtureTree);
const cargo = cargoFile && read(cargoFile);
if (cargo) assert.equal(cargo.sourceRevision, revision);
const semantic = cargo && semanticCrates(Object.keys(cargo.packages));
const packages = {};
let run;
for (const name of ['modeling-core', 'modeling-metamodel']) {
  const receipt = read(join(pair, name, 'assembly.json'));
  assert.equal(receipt.assembly, 'ci');
  assert.equal(receipt.source, revision);
  assert.equal(receipt.artifact.manifest.name, '@anarchitects/' + name);
  assert.equal(basename(receipt.artifact.file), receipt.artifact.file);
  const bytes = readFileSync(join(pair, name, receipt.artifact.file));
  const npm = createHash('sha256').update(bytes).digest('hex');
  assert.equal(npm, receipt.artifact.sha256);
  const producer =
    /^https:\/\/github\.com\/anarchitects\/anarchitecture-modeling\/actions\/runs\/(\d+)$/.exec(
      receipt.nativeRun,
    );
  assert.ok(producer, 'Canonical GitHub producer run');
  run ??= Number(producer[1]);
  assert.equal(run, Number(producer[1]));
  const payloads = {};
  for (const lane of [...Object.keys(nativeTargets), 'wasm']) {
    const builder = receipt.builders[lane];
    if (lane !== 'wasm') assert.equal(builder.sourceRevision, revision);
    payloads[lane] =
      lane === 'wasm' ? builder.artifacts['backend_bg.wasm'] : builder.sha256;
    assert.match(payloads[lane], /^[0-9a-f]{64}$/);
  }
  packages[name] = { npm, payloads };
  if (receipt.semanticCrates) {
    packages[name].npmVersion = receipt.artifact.manifest.version;
    packages[name].semanticCrates = receipt.semanticCrates;
  }
  if (cargo) {
    // Historical 0.0.0 rehearsal receipts predate embedded-version records.
    const crates = name === 'modeling-core' ? [name] : ['modeling-core', name];
    const crate = semantic[name];
    const expected = Object.fromEntries(
      crates.map((id) => [semantic[id], cargo.packages[semantic[id]].version]),
    );
    if (
      crate !== name ||
      receipt.semanticCrates !== undefined ||
      Object.values(expected).some((v) => v !== '0.0.0')
    )
      assert.deepEqual(
        receipt.semanticCrates,
        expected,
        'Embedded semantic crate versions for ' + name,
      );
    if (crate !== name) {
      assert.equal(receipt.builders.wasm.semanticCrate, crate);
      packages[name].cargoName = crate;
    }
    packages[name].cargoVersion = cargo.packages[crate].version;
    packages[name].cargo = cargo.packages[crate].sha256;
  }
}
writeFileSync(
  output,
  JSON.stringify({ source: revision, run, fixtureTree, packages }, null, 2) +
    '\n',
);
