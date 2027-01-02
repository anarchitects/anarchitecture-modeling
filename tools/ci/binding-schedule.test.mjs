import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parse } from 'yaml';

const workflow = (name) =>
  parse(readFileSync(`.github/workflows/${name}.yml`, 'utf8'));
const binding = workflow('node-bindings');
const { assemble, installed, 'cargo-rehearsal': rehearsal } = binding.jobs;
const commands = (job) => job.steps.map((step) => step.run).join('\n');
const setup = 'tools/ci/prepare-dependencies.sh';

test('required CI and both binding builders prepare dependencies before verification', () => {
  for (const [job, next] of [
    [workflow('ci').jobs.main, 'node --test tools/ci/'],
    [rehearsal, 'cargo fetch --locked --manifest-path'],
    [assemble, 'cargo test --frozen'],
  ]) {
    const lines = commands(job).split('\n');
    const target = job === assemble ? ' --target wasm32-unknown-unknown' : '';
    const start = lines.indexOf(`bash ${setup}${target}`);
    assert.ok(lines.slice(0, start).includes('corepack enable'));
    assert.ok(
      start >= 0 &&
        lines.slice(start + 1).some((line) => line.startsWith(next)),
    );
  }
});

test('parallel setup requires both installs and skips Cargo after a failed rustup', () => {
  for (const failure of ['none', 'rustup', 'cargo', 'yarn']) {
    const result = spawnSync(
      'bash',
      [
        '-c',
        `
          rustup() { echo "rustup $*"; test "$failure" != rustup; }
          cargo() { echo "cargo $*"; test "$failure" != cargo; }
          yarn() { echo "yarn $*"; test "$failure" != yarn; }
          source "$0" --target wasm32-unknown-unknown
        `,
        setup,
      ],
      { encoding: 'utf8', env: { ...process.env, failure } },
    );
    assert.equal(result.status, failure === 'none' ? 0 : 1, result.stderr);
    assert.deepEqual(result.stdout.trim().split('\n').sort(), [
      ...(failure === 'rustup' ? [] : ['cargo fetch --locked']),
      'rustup toolchain install 1.100.1 --profile minimal --target wasm32-unknown-unknown',
      'yarn install --immutable',
    ]);
  }
});

test('only a verified PR comparison can skip the independent producers', () => {
  assert.equal(binding.on.pull_request, null);
  assert.equal(binding.on.workflow_call.inputs.production.default, false);
  const { impact, 'native-cache': native } = binding.jobs;
  const [checkout, compare] = impact.steps;
  const pr = "github.event_name == 'pull_request'";
  assert.equal(checkout.if, pr);
  assert.equal(checkout.with['fetch-depth'], 0);
  assert.equal(checkout.with['persist-credentials'], false);
  assert.equal(checkout.with.ref, '${{ github.event.pull_request.head.sha }}');
  assert.equal(compare.if, pr);
  assert.equal(
    compare.env.COMPARISON_BASE,
    '${{ github.event.pull_request.base.sha }}',
  );
  assert.equal(compare.env.COMPARISON_HEAD, checkout.with.ref);
  assert.equal(compare.run, 'node tools/ci/validate.mjs --bindings');
  assert.equal(impact.outputs.skip, '${{ steps.compare.outputs.skip }}');
  const guard = "needs.impact.outputs.skip != 'true'";
  for (const name of [
    'ubuntu',
    'debian',
    'alpine',
    'intel',
    'cargo-rehearsal',
  ]) {
    assert.equal(binding.jobs[name].needs, 'impact');
    assert.equal(binding.jobs[name].if, guard);
  }
  assert.equal(native.needs, 'impact');
  assert.equal(native.if, pr + ' && ' + guard);
});

test('PR and reusable binding proofs rehearse independently at the assembly revision', () => {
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
  assert.equal(retain.if, 'inputs.workbench == false');
  assert.equal(bindings.with.workbench, '${{ inputs.workbench }}');
  const candidate = assemble.steps.find((s) =>
    s.run?.includes('tools/workbench/candidate.mjs'),
  );
  assert.equal(candidate.if, 'inputs.workbench');
  assert.equal(candidate['continue-on-error'], undefined);
  for (const job of [assemble, installed]) assert.equal(job.if, undefined);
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
