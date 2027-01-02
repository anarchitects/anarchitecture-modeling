import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parse } from 'yaml';
import config from './config.json' with { type: 'json' };
import {
  cargoUnits,
  cargoNames,
  cargoEvidence,
  selectedCrates,
} from './cargo-first.mjs';
import { checkOidcEnvironment } from './cargo-next.mjs';
import { checkProductionReview } from './check-production-review.mjs';
import {
  verifyProbe,
  inspectDestinations,
  planCoordinate,
  transferCargo,
} from './production-dispatch.mjs';

const [core, meta] = cargoNames;
const sourceSha = 'b'.repeat(40);
const digest = (value) => createHash('sha256').update(value).digest('hex');
const bytes = (file) => Buffer.from('fixture ' + file);
const binding = {
  provider: 'github',
  repository: config.repository,
  workflow: 'publish.yml',
  environment: 'cargo-release',
};
const bindings = { [core]: binding, [meta]: binding };
const comment = (id, marker, data, issue = 250) => ({
  id,
  user: { login: config.owner, id: config.ownerId },
  updated_at: new Date().toISOString(),
  issue_url:
    'https://api.github.com/repos/' + config.repository + '/issues/' + issue,
  body: ['```foundation-' + marker, JSON.stringify(data), '```'].join('\n'),
});

test('probe requires a fresh owner decision for both crates, main and this exact run', () => {
  const data = {
    operation: 'cargo-auth-check',
    authentication: 'oidc',
    sourceSha,
    bindings,
    runId: 12,
  };
  const record = (overrides) =>
    comment(1, 'cargo-auth-check', { ...data, ...overrides });
  verifyProbe(record(), sourceSha);
  verifyProbe(record(), sourceSha, 12);
  for (const override of [
    { runId: 13 },
    { authentication: 'bootstrap' },
    { operation: 'cargo-next' },
    { sourceSha: 'old' },
    { bindings: { [meta]: binding } },
  ])
    assert.throws(() => verifyProbe(record(override), sourceSha, 12));
  for (const name of cargoNames)
    for (const field of Object.keys(binding))
      assert.throws(() =>
        verifyProbe(
          record({
            bindings: { ...bindings, [name]: { ...binding, [field]: 'other' } },
          }),
          sourceSha,
          12,
        ),
      );
  assert.throws(() =>
    verifyProbe(
      { ...record(), updated_at: '2020-01-01T00:00:00Z' },
      sourceSha,
      12,
    ),
  );
  assert.throws(() =>
    verifyProbe({ ...record(), user: { id: 5 } }, sourceSha, 12),
  );
});

test('only protected GitHub OIDC can supply the routine credential', () => {
  const env = {
    AUTHENTICATION: 'oidc',
    ACTIONS_ID_TOKEN_REQUEST_URL: 'fixture',
    ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'fixture',
  };
  checkOidcEnvironment(env);
  for (const key of Object.keys(env))
    assert.throws(() => checkOidcEnvironment({ ...env, [key]: '' }));
  for (const key of [
    'CARGO_REGISTRY_TOKEN',
    'CARGO_BOOTSTRAP_TOKEN',
    'NODE_AUTH_TOKEN',
    'CARGO_REGISTRIES_CRATES_IO_TOKEN',
  ])
    assert.throws(() => checkOidcEnvironment({ ...env, [key]: 'stored' }));
});

test('OIDC action is pinned, gated and isolated from intake, npm, bootstrap, caches and receipts', () => {
  const workflow = (file) =>
    parse(readFileSync('.github/workflows/' + file + '.yml', 'utf8'));
  const { jobs } = workflow('publish');
  const job = jobs['cargo-oidc'];
  assert.equal(job.environment, 'cargo-release');
  assert.equal(job.needs, 'production-intake');
  assert.match(job.if, /refs\/heads\/main/);
  assert.match(job.if, /authentication == 'oidc'/);
  assert.deepEqual(
    Object.keys(jobs)
      .filter((name) => jobs[name].permissions?.['id-token'] === 'write')
      .sort(),
    ['cargo-oidc', 'publish'],
  );
  for (const name of ['prepare', 'publisher-toolchain', 'publish'])
    assert.ok(
      jobs[name].if.includes("startsWith(inputs.operation, 'cargo-') == false"),
    );
  for (const stage of [
    job,
    jobs['production-intake'],
    workflow('production-candidate').jobs.retain,
  ])
    assert.doesNotMatch(
      JSON.stringify(stage),
      /secrets\.|CARGO_BOOTSTRAP_TOKEN|CARGO_REGISTRY_TOKEN/,
    );
  assert.doesNotMatch(
    JSON.stringify(job),
    /cache:|yarn |npm install|cargo publish/,
  );
  const gate = job.steps.findIndex((s) => s.id === 'gate');
  const auth = job.steps.findIndex((s) => s.id === 'crates');
  const transfer = job.steps.findIndex((s) => s.run?.endsWith(' transfer'));
  assert.ok(gate >= 0 && gate < auth && auth < transfer);
  assert.match(job.steps[gate].run, / authorize$/);
  assert.match(
    job.steps[auth].uses,
    /^rust-lang\/crates-io-auth-action@[0-9a-f]{40}$/,
  );
  assert.equal(
    job.steps[transfer].if,
    "(inputs.operation == 'cargo-next' || inputs.operation == 'workbench-next') && steps.gate.outputs.publish == 'true'",
  );
  assert.equal(
    job.steps[transfer].env.CARGO_OIDC_TOKEN,
    '${{ steps.crates.outputs.token }}',
  );
  assert.equal(
    job.steps.find((s) => s.uses?.includes('upload-artifact')).with.path,
    'tmp/production-receipt.json',
  );
  assert.equal(
    job.steps.find((s) => s.uses?.includes('download-artifact')).if,
    "inputs.operation == 'cargo-next' || inputs.operation == 'workbench-next'",
  );
});

function fixture(pair = true) {
  const tags = [];
  const data = {};
  const entries = cargoUnits.map(({ name, project, tagPrefix }, i) => {
    const version = pair || i ? '0.0.2' : '0.0.1';
    const file = name + '-' + version + '.crate';
    data[project] = {
      currentVersion: '0.0.1',
      newVersion: pair || i ? version : null,
    };
    const tag = tagPrefix + version;
    tags.push({ name: tagPrefix + '0.0.1', commit: { sha: 'a'.repeat(40) } });
    if (pair || i) tags.push({ name: tag, commit: { sha: sourceSha } });
    return {
      name,
      project,
      version,
      registry: 'https://crates.io',
      history: ['0.0.1'],
      channel: null,
      tag,
      file,
      sha256: digest(bytes(file)),
    };
  });
  const operation = 'cargo-next';
  const ledger = {
    operation,
    sourceSha,
    producerRun: 11,
    archives: entries,
    projectsVersionData: data,
    evidence: Object.fromEntries(
      cargoEvidence.map((file) => [file, digest(bytes(file))]),
    ),
  };
  const ledgerBytes = Buffer.from(JSON.stringify(ledger));
  const common = {
    operation,
    sourceSha,
    producerRun: 11,
    artifactId: 21,
    ledgerSha256: digest(ledgerBytes),
  };
  const review = {
    ...common,
    decision: 'ready',
    bindings,
    otherChannelsReviewed: Object.fromEntries(
      cargoUnits.map((u) => [u.project, true]),
    ),
  };
  const selected = selectedCrates(data);
  const permission = {
    ...common,
    selected,
    coordinate: selected[0],
    remaining: selected,
    authentication: { cargo: 'oidc' },
    readinessCommentId: 1,
  };
  const check = (options = {}) =>
    checkProductionReview({
      operation,
      main: sourceSha,
      ledgerBytes,
      readArchive: bytes,
      readiness: comment(1, 'production-readiness', review),
      approval: comment(2, 'production-authorization', permission),
      ...options,
    });
  return {
    input: { operation, sourceSha, projectsVersionData: data, entries, tags },
    permission,
    review,
    check,
  };
}

test('routine candidate binds readiness and approval to the same issue, exact files, release set and OIDC', () => {
  for (const pair of [true, false]) {
    const { check, permission, review } = fixture(pair);
    assert.equal(check().archives.length, 2);
    assert.throws(() => check({ readArchive: () => Buffer.from('changed') }));
    assert.throws(() =>
      check({
        readiness: {
          ...comment(1, 'production-readiness', review),
          updated_at: '2020-01-01T00:00:00Z',
        },
      }),
    );
    assert.throws(() =>
      check({
        approval: comment(2, 'production-authorization', permission, 99),
      }),
    );
    for (const override of [
      { authentication: { cargo: 'bootstrap' } },
      { selected: [] },
      { coordinate: 'modeling-core' },
      { artifactId: 22 },
      { sourceSha: 'c'.repeat(40) },
    ])
      assert.throws(() =>
        check({
          approval: comment(2, 'production-authorization', {
            ...permission,
            ...override,
          }),
        }),
      );
    assert.throws(() =>
      check({
        readiness: comment(1, 'production-readiness', {
          ...review,
          bindings: {},
        }),
      }),
    );
  }
  const { check, permission } = fixture(false);
  permission.coordinate = core;
  permission.remaining = cargoNames;
  assert.throws(check, /unchanged/);
});

// No network adapter. Simulate a registry that can commit bytes and lose the reply.
function registry(pair = true) {
  const { input, permission } = fixture(pair);
  const { entries } = input;
  const published = new Set();
  const uploads = [],
    receipts = [];
  let interrupt = false;
  const request = async (url, options) => {
    if (options.method === 'PUT') {
      assert.equal(url, 'https://crates.io/api/v1/crates/new');
      assert.equal(options.headers.Authorization, 'temporary');
      const size = options.body.readUInt32LE();
      const { name } = JSON.parse(options.body.subarray(4, 4 + size));
      const entry = entries.find((e) => e.name === name);
      assert.deepEqual(options.body.subarray(8 + size), bytes(entry.file));
      assert.ok(!published.has(name));
      published.add(name);
      uploads.push(name);
      if (interrupt)
        throw new Error('dropped response with temporary credential');
      return Response.json({ ok: true });
    }
    assert.equal(options.headers?.Authorization, undefined);
    for (const [i, { name, file, version }] of entries.entries()) {
      const versions = ['0.0.1', ...(published.has(name) ? [version] : [])];
      const checksum = (v) => digest(bytes(name + '-' + v + '.crate'));
      if (url === 'https://crates.io/api/v1/crates/' + name)
        return Response.json({
          crate: { name },
          versions: versions.map((num) => ({
            num,
            checksum: checksum(num),
            yanked: false,
            ...(num === '0.0.1'
              ? { published_by: { login: config.owner } }
              : {
                  trustpub_data: {
                    repository: config.repository,
                    provider: 'github',
                    sha: sourceSha,
                    run_id: '101',
                  },
                }),
          })),
        });
      if (url === 'https://index.crates.io/an/ar/' + name)
        return new Response(
          versions
            .map((vers) =>
              JSON.stringify({
                name,
                vers,
                cksum: checksum(vers),
                yanked: false,
                deps: i
                  ? [
                      {
                        name: core,
                        kind: 'normal',
                        optional: false,
                        target: null,
                        req:
                          '=' +
                          (vers === '0.0.1' ? '0.0.1' : entries[0].version),
                      },
                    ]
                  : [],
              }),
            )
            .join('\n'),
        );
      if (url === 'https://static.crates.io/crates/' + name + '/' + file)
        return new Response(bytes(file));
    }
    assert.fail('Unexpected registry request');
  };
  const attempt = async (remaining, loseReply = false) => {
    const { present } = await inspectDestinations(input, request);
    const coordinate = remaining[0] ?? meta;
    if (
      !planCoordinate(permission.selected, present, { coordinate, remaining })
    )
      return;
    const entry = entries.find((e) => e.name === coordinate);
    interrupt = loseReply;
    await transferCargo(
      {
        entry,
        manifest: { name: coordinate },
        coreVersion: coordinate === meta ? entries[0].version : undefined,
        trustedRun: { sourceSha, run: 101 },
        bytes: bytes(entry.file),
        token: 'temporary',
        record: (s) => receipts.push(s),
      },
      request,
    );
  };
  return { input, published, attempt, uploads, receipts };
}

test('routine transfer verifies core before metamodel and a complete retry performs zero uploads', async () => {
  const r = registry();
  await assert.rejects(r.attempt([meta]));
  await r.attempt([core, meta]);
  await r.attempt([meta]);
  await r.attempt([]);
  assert.deepEqual(r.uploads, [core, meta]);
  assert.deepEqual(r.receipts, [
    'upload-started',
    'available-verified',
    'upload-started',
    'available-verified',
  ]);
});

test('lost acknowledgements require reconciliation and never repeat matching bytes', async () => {
  const r = registry();
  await assert.rejects(
    r.attempt([core, meta], true),
    /^Error: Cargo upload unconfirmed\. Reconcile before retry\.$/,
  );
  await assert.rejects(r.attempt([core, meta]));
  await assert.rejects(r.attempt([meta], true), /unconfirmed/);
  await r.attempt([]);
  assert.deepEqual(r.uploads, [core, meta]);
  assert.deepEqual(r.receipts, ['upload-started', 'upload-started']);
});

test('metamodel alone reuses only digest-verified core and leaves its existing tag intact', async () => {
  const r = registry(false);
  await r.attempt([meta]);
  await r.attempt([]);
  assert.deepEqual(r.uploads, [meta]);
  for (const change of [
    (i) => i.tags.shift(),
    (i) => (i.entries[0].sha256 = 'c'.repeat(64)),
    (i) => (i.entries[0].history = []),
    (i) => (i.tags.at(-1).commit.sha = 'c'.repeat(40)),
  ]) {
    const bad = registry(false);
    change(bad.input);
    await assert.rejects(bad.attempt([meta]));
    assert.deepEqual(bad.uploads, []);
  }
});

test('no upload on out-of-order versions, absent exchange token or substituted bytes', async () => {
  const r = registry();
  r.published.add(meta);
  await assert.rejects(r.attempt([core, meta]), /dependency order/);
  const entry = r.input.entries[0];
  for (const options of [
    { token: '' },
    { token: 'temporary', bytes: Buffer.from('altered') },
  ])
    await assert.rejects(
      transferCargo({ entry, bytes: bytes(entry.file), ...options }, () =>
        assert.fail(),
      ),
      /Missing Cargo|Changed archive/,
    );
});
