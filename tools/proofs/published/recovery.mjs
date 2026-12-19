// Exercise the registry upgrade and recovery in the disposable npm consumer.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  mkdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { verifyPublishedLock } from '../../conformance/published-reference.mjs';
import {
  fixtureCalls,
  fixtureInputs,
  referenceEntries,
} from '../../conformance/typescript.mjs';
import { replay } from '../../binding-parity/replay.mjs';
import readers from '../../binding-parity/readers.json' with { type: 'json' };
import manifest from '../../../fixtures/conformance/v1/manifest.json' with { type: 'json' };
import accepted from '../../../docs/proofs/post-move-candidate-ledger.json' with { type: 'json' };

const repo = resolve(import.meta.dirname, '../../..');
const read = (file) => JSON.parse(readFileSync(file));
const write = (file, value) =>
  writeFileSync(file, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
const sha = (data) => createHash('sha256').update(data).digest('hex');
const parity = join(repo, 'tools/binding-parity');
const oraclePath = join(parity, 'oracle.json');
const oracle = read(oraclePath);
const prior = manifest.references.registry;

// Establish the old lock before npm ci replaces the application's installation.
export function saveReader({ app, scratch, node, npm, tslib }) {
  const deps = Object.fromEntries(
    Object.entries(prior).map(([name, p]) => [name, p.version]),
  );
  write(join(app, 'package.json'), {
    name: 'registry-consumer',
    private: true,
    type: 'module',
    dependencies: { ...deps, tslib },
  });
  node(app, npm, 'install', '--ignore-scripts');
  const lock = readFileSync(join(app, 'package-lock.json'));
  verifyPublishedLock(lock);
  const entries = JSON.parse(lock).packages;
  assert.deepEqual(Object.keys(entries).sort(), [
    '',
    ...Object.keys(deps)
      .sort()
      .map((n) => 'node_modules/' + n),
    'node_modules/tslib',
  ]);
  for (const [path, p] of Object.entries(entries)) {
    if (path)
      assert.equal(new URL(p.resolved).origin, 'https://registry.npmjs.org');
  }
  const reference = join(scratch, 'reference');
  mkdirSync(reference);
  const files = ['package.json', 'package-lock.json'];
  for (const file of files)
    copyFileSync(join(app, file), join(reference, file));
  node(reference, npm, 'ci', '--offline', '--ignore-scripts');
  return {
    reference,
    restore(producers) {
      for (const [producer, envelopes] of Object.entries(producers)) {
        for (const [kind, hex] of Object.entries(envelopes))
          writeFileSync(
            join(app, producer + '-' + kind + '.json'),
            Buffer.from(hex, 'hex'),
          );
      }
      for (const file of files)
        copyFileSync(join(reference, file), join(app, file));
      node(app, npm, 'ci', '--offline', '--ignore-scripts');
      assert.deepEqual(readFileSync(join(app, 'package-lock.json')), lock);
      copyFileSync(
        join(repo, 'tools/binding-candidates/restored-reader.mjs'),
        join(app, 'restored-reader.mjs'),
      );
      const results = JSON.parse(
        node(app, 'restored-reader.mjs', ...Object.keys(producers)),
      );
      assert.equal(results.length, Object.keys(producers).length * 2);
      return { readers: prior, lockSha256: sha(lock), results };
    },
  };
}

function check(observation) {
  assert.deepEqual(observation.rows, oracle.rows);
  assert.deepEqual(observation.negativeControl, oracle.negativeControl);
  assert.equal(observation.negativeControl.detected, true);
  assert.equal(observation.extraPlanRetry, true);
  assert.deepEqual(observation.envelopes, oracle.envelopes);
  return {
    passed: observation.rows.length,
    negativeControl: observation.negativeControl.id,
    extraPlanRetry: true,
  };
}

function olderReaders({
  scratch,
  node,
  npm,
  env,
  tslib,
  pinFile,
  receipt,
  native,
  producers,
}) {
  // The existing rollback harness checks each tarball's integrity before
  // installing it offline. Its support directory is relative to its cwd.
  const support = join(scratch, 'dist/binding-inputs/support');
  mkdirSync(support, { recursive: true });
  node(support, npm, 'pack', '--ignore-scripts', '--silent', 'tslib@' + tslib);
  const specs = Object.entries(readers).flatMap(([v, p]) =>
    Object.keys(p).map((n) => n + '@' + v),
  );
  node(scratch, npm, 'pack', '--ignore-scripts', '--silent', ...specs);
  const tools = join(scratch, 'reader-bin');
  mkdirSync(tools);
  symlinkSync(process.execPath, join(tools, 'node'));
  symlinkSync(npm, join(tools, 'npm'));
  const output = join(scratch, 'rollback.json');
  execFileSync(
    process.execPath,
    [
      join(parity, 'rollback.mjs'),
      scratch,
      output,
      ...(native ? [resolve(native)] : []),
      receipt,
    ],
    {
      cwd: scratch,
      env: { ...env, PATH: tools, MODELING_PARITY_PIN: pinFile },
      timeout: 180000,
    },
  );
  const result = read(output);
  assert.deepEqual(result.readers, accepted.rollback.readers);
  // The new Node hosts produce the same ordered bytes as their original
  // counterparts. Compare every reader outcome, including retained input.
  const baseline = {
    'darwin-x64': 'darwin-arm64',
    'linux-arm64-gnu': 'linux-x64-gnu',
  };
  const names = Object.keys(producers);
  assert.equal(result.results.length, names.length * 5);
  for (const producer of names) {
    const expected = accepted.rollback.results
      .filter((r) => r.producer === (baseline[producer] ?? producer))
      .map((r) => ({ ...r, producer }));
    assert.equal(expected.length, 5);
    assert.deepEqual(
      result.results.filter((r) => r.producer === producer),
      expected,
    );
  }
  return result.results.length;
}

export async function recover(options) {
  const { app, scratch, lane, output, env, node, reader, pinFile, native } =
    options;
  const pin = read(pinFile);
  assert.equal(sha(readFileSync(oraclePath)), accepted.oracleSha256);
  assert.equal(oracle.fixtureTree, pin.fixtureTree);
  const { core, meta } = await referenceEntries('registry', reader.reference);
  const cases = {
    calls: fixtureCalls(core, meta),
    data: fixtureInputs(),
    control: read(
      join(repo, 'fixtures/conformance/v1', manifest.negativeControl),
    )[0],
  };
  write(join(app, 'cases.json'), cases);
  const reference = check(await replay(core, meta, cases, oracle));
  for (const file of ['replay.mjs', 'oracle.json'])
    copyFileSync(join(parity, file), join(app, file));
  copyFileSync(join(parity, 'installed.mjs'), join(app, 'parity.mjs'));
  node(app, 'parity.mjs');
  const result = {
    lane,
    source: pin.source,
    archives: Object.fromEntries(
      Object.entries(pin.packages).map(([name, p]) => [
        '@anarchitects/' + name,
        p.npm,
      ]),
    ),
    parity: read(join(app, 'node-parity.json')),
  };
  const hosts = { [lane]: check(result.parity) };
  const producers = { [lane]: result.parity.envelopes };
  if (lane === 'darwin-arm64') {
    const report = join(scratch, 'safari.json');
    execFileSync(
      process.execPath,
      [
        'bindings/wasm/browser-check.mjs',
        '--installed',
        app,
        '--reference',
        'registry',
        '--root',
        reader.reference,
        '--parity',
        oraclePath,
        '--report',
        report,
      ],
      { cwd: repo, env: { ...env, PATH: '/usr/bin' }, timeout: 250000 },
    );
    result.browser = read(report);
    assert.deepEqual(result.browser.referenceDifferences, []);
    hosts.safari = {
      ...check(result.browser.parity),
      requests: result.browser.requests,
      userAgent: result.browser.userAgent,
    };
    producers.safari = result.browser.parity.envelopes;
  }
  const receipt = join(scratch, 'observations.json');
  write(receipt, result);
  const restored = reader.restore(producers);
  let nativeChecks;
  if (native) {
    const rust = read(native);
    assert.equal(rust.source, pin.source);
    assert.equal(rust.fixtureTree, pin.fixtureTree);
    assert.equal(rust.oracleSha256, accepted.oracleSha256);
    assert.deepEqual(rust.baseline.cases, accepted.lanes.rust.cases);
    assert.deepEqual(
      rust.negativeControl.cases,
      accepted.lanes.rust.negativeControl,
    );
    producers.rust = rust.envelopes;
    producers['rust-typed'] = rust.typedEnvelopes;
    nativeChecks = {
      passed: rust.baseline.cases.length,
      negativeControl: rust.negativeControl.cases[0].id,
      lockSha256: rust.lockSha256,
      typedSha256: Object.fromEntries(
        Object.entries(rust.typedEnvelopes).map(([kind, hex]) => [
          kind,
          sha(Buffer.from(hex, 'hex')),
        ]),
      ),
    };
  }
  const rollbackReads = olderReaders({ ...options, receipt, producers });
  write(join(output, 'recovery.json'), {
    source: pin.source,
    fixtureTree: pin.fixtureTree,
    oracleSha256: accepted.oracleSha256,
    reference,
    hosts,
    nativeChecks,
    restored,
    rollbackReads,
    comparedWith: accepted.source,
    producers: Object.keys(producers),
  });
  console.log(
    'Published parity and recovery passed',
    Object.keys(producers),
    rollbackReads,
    'historical reads',
  );
}
