import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  fixtureCalls,
  fixtureInputs,
  referenceEntries,
} from '../conformance/typescript.mjs';
import { pin, corrected } from './pin.mjs';

const read = (path) => JSON.parse(readFileSync(path));
const write = (path, data) => writeFileSync(path, JSON.stringify(data));
const sha = (path) =>
  createHash('sha256').update(readFileSync(path)).digest('hex');
export async function collect({
  result,
  app,
  receipts,
  parity,
  node,
  safari,
  reference,
}) {
  const { lane } = result;
  const packages = Object.keys(pin.packages);
  assert.equal(result.source, pin.source);
  assert.equal(result.assembly, 'ci');
  if (corrected)
    assert.equal(
      result.nativeRun,
      `https://github.com/anarchitects/anarchitecture-modeling/actions/runs/${pin.run}`,
    );
  const published =
    reference && (await referenceEntries('registry', reference));
  const roots = published ? [published.core, published.meta] : [];
  const payloads = {};
  for (const name of packages) {
    const pkg = '@anarchitects/' + name;
    const r = receipts[pkg];
    assert.equal(r.artifact.sha256, pin.packages[name].npm);
    const dir = join(app, 'node_modules', pkg);
    if (!published) {
      // Only historical opt-in archives supply an independent TypeScript root.
      assert.equal(r.artifact.manifest.main, './dist/index.js');
      roots.push(
        await import(pathToFileURL(join(dir, r.artifact.manifest.main))),
      );
    }
    payloads[pkg] = {};
    for (const target of [lane, ...(safari ? ['wasm'] : [])]) {
      const path =
        target === 'wasm'
          ? 'wasm/backend_bg.wasm'
          : 'native/' + r.builders[target].binary;
      const hash = createHash('sha256')
        .update(readFileSync(join(dir, path)))
        .digest('hex');
      assert.equal(hash, pin.packages[name].payloads[target]);
      payloads[pkg][target] = hash;
    }
  }
  const manifest = read('fixtures/conformance/v1/manifest.json');
  if (published) result.fixtureReference = manifest.references.registry;
  const [control] = read('fixtures/conformance/v1/' + manifest.negativeControl);
  write(join(app, 'cases.json'), {
    calls: fixtureCalls(...roots),
    data: fixtureInputs(),
    control,
  });
  for (const f of ['replay.mjs', 'installed.mjs'])
    copyFileSync(join('tools/binding-parity', f), join(app, f));
  copyFileSync(parity, join(app, 'oracle.json'));
  node(['installed.mjs']);
  result.payloads = payloads;
  result.fixtureTree = pin.fixtureTree;
  result.harness = Object.fromEntries(
    [
      'tools/conformance/typescript.mjs',
      ...(published
        ? [
            'tools/conformance/published-reference.mjs',
            'tools/binding-candidates/root-rollback.mjs',
          ]
        : []),
      'tools/binding-candidates/consumer.mjs',
      'tools/binding-candidates/installed.mjs',
      'tools/binding-parity/installed.mjs',
      'tools/binding-parity/check.mjs',
      ...(corrected ? ['tools/binding-parity/pin.mjs'] : []),
      'tools/binding-parity/replay.mjs',
      ...(safari
        ? ['bindings/wasm/browser-suite.mjs', 'bindings/wasm/browser-check.mjs']
        : []),
    ].map((path) => [path, sha(path)]),
  );
  result.parity = read(join(app, 'node-parity.json'));
  result.oracleSha256 = createHash('sha256')
    .update(readFileSync(parity))
    .digest('hex');
}
export function checkReport(result, file, record) {
  const oracle = read(file);
  assert.equal(oracle.fixtureTree, pin.fixtureTree);
  for (const obs of [
    result.parity,
    ...(result.browser ? [result.browser.parity] : []),
  ]) {
    assert.equal(obs.rows.length, oracle.rows.length);
    assert.deepEqual(
      obs.rows.map((r) => [r.suite, r.id]),
      oracle.rows.map((r) => [r.suite, r.id]),
    );
    assert.deepEqual(obs.negativeControl, oracle.negativeControl);
    assert.ok(obs.negativeControl.detected);
    assert.deepEqual(Object.keys(obs.envelopes).sort(), [
      'authoring',
      'strict',
    ]);
    const differences = obs.rows.filter((r) => r.status !== 'passed');
    console.log(
      result.lane,
      obs.rows.length,
      'observations,',
      differences.filter((r) => r.status === 'semantic-mismatch').length,
      'direct mismatches,',
      differences.filter((r) => r.status === 'different-input').length,
      'changed inputs',
    );
    if (corrected) assert.equal(obs.extraPlanRetry, true);
    if (!record) {
      assert.deepEqual(differences, []);
      assert.deepEqual(obs.envelopes, oracle.envelopes);
    }
  }
  if (!record && result.browser)
    assert.deepEqual(result.browser.referenceDifferences, []);
}
