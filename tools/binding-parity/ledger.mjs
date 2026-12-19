import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { nativeTargets } from '../../bindings/node/loader.mjs';
import { pin, corrected } from './pin.mjs';

const [output, nativeFile, rollbackFile, ...files] = process.argv.slice(2);
assert.ok(
  output && nativeFile && rollbackFile && files.length,
  'Supply output, native, rollback, and installed receipts',
);
const read = (f) => JSON.parse(readFileSync(f));
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const oracleFile = 'tools/binding-parity/oracle.json',
  oracle = read(oracleFile);
const native = read(nativeFile),
  rollback = read(rollbackFile);
assert.equal(oracle.fixtureTree, pin.fixtureTree);
assert.equal(native.fixtureTree, pin.fixtureTree);
assert.equal(native.sourceRevision, pin.source);
assert.equal(
  native.recoveryProbeSha256,
  sha(readFileSync('tools/binding-parity/recovery.rs')),
);
assert.equal(rollback.source, pin.source);
// Preserve the original three-host proof when replaying a historical pin.
const targets = ['darwin-arm64', 'linux-x64-gnu', 'linux-x64-musl', 'safari'];
for (const lane of Object.keys(nativeTargets)) {
  if (
    !targets.includes(lane) &&
    Object.values(pin.packages).some((p) => Object.hasOwn(p.payloads, lane))
  )
    targets.push(lane);
}
const lanes = {};
const packages = (entry, target) =>
  Object.entries(pin.packages).map(([name, p]) => ({
    package:
      entry === 'crate' ? (p.cargoName ?? name) : '@anarchitects/' + name,
    entry,
    target,
    source: pin.source,
    version: entry === 'crate' ? p.cargoVersion : (p.npmVersion ?? '0.0.4'),
    archive: entry === 'crate' ? p.cargo : p.npm,
    payload:
      entry === 'crate'
        ? p.cargo
        : p.payloads[entry === './wasm' ? 'wasm' : target],
  }));
function envelopes(values) {
  return Object.fromEntries(
    Object.entries(oracle.envelopes).map(([kind, expected]) => {
      const bytes = Buffer.from(values[kind], 'hex'),
        ref = Buffer.from(expected, 'hex');
      const index = bytes.findIndex((b, i) => b !== ref[i]);
      return [
        kind,
        {
          sha256: sha(bytes),
          referenceSha256: sha(ref),
          length: bytes.length,
          status: bytes.equals(ref) ? 'passed' : 'byte-mismatch',
          firstDifferentOffset:
            index >= 0
              ? index
              : bytes.length !== ref.length
                ? bytes.length
                : null,
          decodedJSONMatches:
            JSON.stringify(sort(JSON.parse(bytes))) ===
            JSON.stringify(sort(JSON.parse(ref))),
        },
      ];
    }),
  );
}
function sort(value) {
  if (Array.isArray(value)) return value.map(sort);
  if (value !== null && typeof value === 'object')
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, sort(value[key])]),
    );
  return value;
}
const corpus = oracle.rows.filter((r) => r.suite.endsWith('.json'));
assert.equal(corpus.length, 47);
assert.deepEqual(
  native.baseline.cases.map((r) => [r.suite, r.id, r.status]),
  corpus.map((r) => [r.suite, r.id, 'passed']),
);
for (const [name, p] of Object.entries(pin.packages))
  assert.equal(native.archives[p.cargoName ?? name].sha256, p.cargo);
lanes.rust = {
  packages: packages('crate', native.target),
  runtime: {
    rustc: native.rustc,
    cargo: native.cargo,
    macOS: native.macOS,
    sdk: native.sdk,
  },
  probe: native.recoveryProbeSha256,
  lockedReinstallMatched: native.lockedReinstallMatched,
  cases: native.baseline.cases,
  negativeControl: native.negativeControl.cases,
  envelopes: envelopes(native.envelopes),
};
if (corrected) {
  assert.deepEqual(native.envelopes, oracle.envelopes);
  assert.equal(
    native.typedProbeSha256,
    sha(readFileSync('tools/binding-parity/typed-recovery.rs')),
  );
  const typed = envelopes(native.typedEnvelopes);
  for (const e of Object.values(typed)) assert.ok(e.decodedJSONMatches);
  lanes['rust-typed'] = {
    packages: lanes.rust.packages,
    runtime: lanes.rust.runtime,
    probe: native.typedProbeSha256,
    deterministicReencodeAndRecovery: true,
    envelopes: typed,
  };
}
for (const file of files) {
  const r = read(file);
  assert.equal(r.source, pin.source);
  assert.equal(r.assembly, 'ci');
  assert.equal(r.oracleSha256, sha(readFileSync(oracleFile)));
  assert.equal(r.fixtureTree, pin.fixtureTree);
  assert.ok(r.offline && r.ignoreScripts && r.lockedReinstall);
  const expectedHarness = [
    'tools/conformance/typescript.mjs',
    ...(r.fixtureReference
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
    ...(r.browser
      ? ['bindings/wasm/browser-suite.mjs', 'bindings/wasm/browser-check.mjs']
      : []),
  ];
  assert.deepEqual(Object.keys(r.harness).sort(), expectedHarness.sort());
  for (const path of expectedHarness)
    assert.equal(sha(readFileSync(path)), r.harness[path], path);
  for (const [target, entry, obs] of [
    [r.lane, './native', r.parity],
    ...(r.browser ? [['safari', './wasm', r.browser.parity]] : []),
  ]) {
    assert.ok(targets.includes(target) && !lanes[target]);
    const artifacts = packages(entry, target);
    for (const a of artifacts) {
      assert.equal(r.archives[a.package], a.archive);
      assert.equal(
        r.payloads[a.package][entry === './wasm' ? 'wasm' : target],
        a.payload,
      );
    }
    assert.deepEqual(
      obs.rows.map((v) => [v.suite, v.id]),
      oracle.rows.map((v) => [v.suite, v.id]),
    );
    assert.deepEqual(obs.negativeControl, oracle.negativeControl);
    // The oracle retains the input and result of every passed case. Keep each
    // observed divergence in full, including the actual input/result digests.
    const differences = obs.rows.filter((v) => v.status !== 'passed');
    if (corrected) {
      assert.equal(obs.extraPlanRetry, true);
      assert.deepEqual(differences, []);
      assert.deepEqual(obs.envelopes, oracle.envelopes);
      if (r.browser) assert.deepEqual(r.browser.referenceDifferences, []);
    }
    for (const [i, row] of obs.rows.entries()) {
      if (row.status === 'passed')
        assert.deepEqual(
          [row.input, row.result],
          [oracle.rows[i].input, oracle.rows[i].result],
        );
    }
    lanes[target] = {
      packages: artifacts,
      runtime:
        entry === './wasm'
          ? { os: r.browser.os, agent: r.browser.userAgent }
          : { system: r.system, node: r.node, npm: r.npm },
      harness: r.harness,
      negativeControl: obs.negativeControl,
      caseCount: obs.rows.length,
      passed: obs.rows.length - differences.length,
      differences,
      ...(corrected && { extraPlanRetry: obs.extraPlanRetry }),
      hostOnly:
        entry === './wasm'
          ? {
              initAndRetryRequests: r.browser.requests,
              referenceDifferences: r.browser.referenceDifferences,
            }
          : { nativeLoader: r.lane },
      envelopes: envelopes(obs.envelopes),
    };
  }
}
for (const [producer, lane] of Object.entries(lanes)) {
  for (const [kind, envelope] of Object.entries(lane.envelopes)) {
    const reads = rollback.results.filter(
      (r) => r.producer === producer && r.envelope === kind,
    );
    assert.deepEqual(reads.map((r) => r.reader + '/' + r.entry).sort(), [
      '0.0.2/decodeDocument',
      ...(kind === 'authoring' ? ['0.0.3/decodeAuthoringDocument'] : []),
      '0.0.3/decodeDocument',
    ]);
    for (const r of reads)
      assert.ok(
        r.sha256 === envelope.sha256 && r.sourceRetained && r.byteOffset === 3,
      );
  }
}
const pending = targets.filter((t) => !lanes[t]);
if (corrected) assert.deepEqual(pending, []);
writeFileSync(
  output,
  JSON.stringify(
    {
      source: pin.source,
      fixtureTree: pin.fixtureTree,
      references: oracle.references,
      oracleSha256: sha(readFileSync(oracleFile)),
      lanes,
      rollback,
      pending,
    },
    null,
    2,
  ) + '\n',
);
console.log(
  'Retained',
  Object.keys(lanes).join(', '),
  '| pending:',
  pending.join(', '),
);
