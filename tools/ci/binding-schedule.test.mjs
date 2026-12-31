import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parse } from 'yaml';

const workflow = (name) =>
  parse(readFileSync(`.github/workflows/${name}.yml`, 'utf8'));
const binding = workflow('node-bindings');
const { assemble, installed, 'cargo-rehearsal': rehearsal } = binding.jobs;
const commands = (job) => job.steps.map((step) => step.run).join('\n');

test('PR and reusable binding proofs rehearse independently at the assembly revision', () => {
  assert.ok(
    binding.on.pull_request.paths.includes(
      '.github/workflows/node-bindings.yml',
    ),
  );
  assert.equal(binding.on.workflow_call.inputs.production.default, false);
  assert.equal(rehearsal.needs, undefined);
  assert.equal(rehearsal.if, undefined);
  assert.equal(rehearsal.env.NX_NO_CLOUD, 'true');
  for (const job of [rehearsal, assemble]) {
    const checkout = job.steps.find((s) =>
      s.uses?.startsWith('actions/checkout@'),
    );
    assert.equal(
      checkout.with.ref,
      '${{ github.event.pull_request.head.sha || github.sha }}',
    );
    assert.equal(checkout.with['fetch-depth'], 0);
    assert.equal(checkout.with['persist-credentials'], false);
    assert.match(commands(job), /^cargo fetch --locked$/m);
    assert.match(commands(job), /^yarn install --immutable$/m);
  }
  assert.match(
    commands(rehearsal),
    /cargo fetch --locked --manifest-path tools\/conformance\/rust\/Cargo.toml/,
  );
  assert.match(
    commands(rehearsal),
    /prove-cargo-release\.py --evidence tmp\/cargo-release-proof/,
  );
  assert.doesNotMatch(commands(assemble), /prove-cargo-release/);
  const upload = rehearsal.steps.find((s) =>
    s.uses?.startsWith('actions/upload-artifact@'),
  );
  assert.equal(upload.with.name, 'cargo-release-rehearsal');
  assert.equal(upload.with.path, 'tmp/cargo-release-proof/');
  assert.equal(upload.with['if-no-files-found'], 'error');
});

test('a failed rehearsal blocks assembly, installed checks and both reusable callers', () => {
  // Keep the default success() condition on each edge that admits a candidate.
  assert.deepEqual(
    new Set(assemble.needs),
    new Set(['ubuntu', 'alpine', 'debian', 'intel', 'cargo-rehearsal']),
  );
  assert.equal(installed.needs, 'assemble');
  const { bindings, retain } = workflow('production-candidate').jobs;
  const { 'binding-preview': preview, prepare } = workflow('publish').jobs;
  assert.equal(bindings.uses, './.github/workflows/node-bindings.yml');
  assert.equal(bindings.with.production, true);
  assert.equal(preview.uses, bindings.uses);
  assert.equal(retain.needs, 'bindings');
  assert.equal(prepare.needs, 'binding-preview');
  assert.match(
    prepare.if,
    /\(inputs.operation != 'preview' \|\| needs.binding-preview.result == 'success'\)/,
  );
  for (const job of [assemble, installed, retain])
    assert.equal(job.if, undefined);
  for (const job of [
    rehearsal,
    assemble,
    installed,
    bindings,
    preview,
    ...rehearsal.steps,
  ]) {
    assert.equal(job['continue-on-error'], undefined);
  }
});
