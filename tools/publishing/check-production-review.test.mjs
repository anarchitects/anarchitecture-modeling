import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import {
  checkProductionReview,
  productionSource,
} from './check-production-review.mjs';
import { config } from './prepare.mjs';

const main = 'a'.repeat(40);
const bytes = Buffer.from('retained fixture');
const hash = (value) => createHash('sha256').update(value).digest('hex');

function fixture(change) {
  const archives = [];
  for (const npm of [false, true]) {
    for (const name of ['modeling-core', 'modeling-metamodel']) {
      archives.push({
        registry: npm ? config.registry : 'https://crates.io',
        name: npm ? '@anarchitects/' + name : name,
        channel: npm ? 'latest' : null,
        version: '0.1.0',
        sha256: hash(bytes),
      });
    }
  }
  change?.(archives);
  const ledgerBytes = Buffer.from(
    JSON.stringify({ sourceSha: main, archives }),
  );
  const record = { sourceSha: main, ledgerSha256: hash(ledgerBytes) };
  function comment(issue, marker, body) {
    return {
      id: issue,
      user: { id: config.ownerId, login: config.owner },
      updated_at: new Date().toISOString(),
      issue_url:
        'https://api.github.com/repos/' +
        config.repository +
        '/issues/' +
        issue,
      body: [
        '```foundation-production-' + marker,
        JSON.stringify({ ...body, ...record }),
        '```',
      ].join('\n'),
    };
  }
  return {
    main,
    ledgerBytes,
    readArchive: () => bytes,
    readiness: comment(207, 'readiness', { decision: 'ready' }),
    approval: comment(208, 'authorization', {
      readinessCommentId: 207,
      operation: 'publish-four-archives',
    }),
  };
}

test('reads the exact four retained filenames in dependency order', () => {
  const input = fixture();
  const filenames = [];
  input.readArchive = (name) => {
    filenames.push(name);
    return bytes;
  };
  const receipt = checkProductionReview(input);
  assert.deepEqual(filenames, [
    'modeling-core-0.1.0.crate',
    'modeling-metamodel-0.1.0.crate',
    'anarchitects-modeling-core-0.1.0.tgz',
    'anarchitects-modeling-metamodel-0.1.0.tgz',
  ]);
  assert.deepEqual(receipt.archives, filenames);
});

test('rejects source, owner, freshness, destinations, ledger and byte mismatches', () => {
  const input = fixture();
  assert.throws(
    () => checkProductionReview({ ...input, main: 'b'.repeat(40) }),
    /current main/,
  );
  assert.throws(
    () =>
      checkProductionReview({
        ...input,
        approval: { ...input.approval, user: { id: 1 } },
      }),
    /accountable owner/,
  );
  assert.throws(
    () =>
      checkProductionReview({
        ...input,
        approval: { ...input.approval, updated_at: '2000-01-01' },
      }),
    /at most 24 hours/,
  );
  assert.throws(
    () =>
      checkProductionReview({
        ...input,
        ledgerBytes: Buffer.concat([input.ledgerBytes, Buffer.from('\n')]),
      }),
    /ledger digest/,
  );
  for (const change of [
    (a) => a.reverse(),
    (a) => {
      a[0].registry = 'candidate';
    },
    (a) => {
      a[2].channel = 'next';
    },
  ])
    assert.throws(
      () => checkProductionReview(fixture(change)),
      /Unexpected registry/,
    );
  assert.throws(
    () =>
      checkProductionReview({
        ...input,
        readArchive: () => Buffer.from('replacement'),
      }),
    /archive digest/,
  );
});

test('only the direct #208 controller correction can reuse the retained source', () => {
  const sourceSha = 'a01e503120a8d1aa76431a17e8b3507bab79a0b8';
  const commit = {
    sha: main,
    parents: [{ sha: sourceSha }],
    files: [
      {
        status: 'modified',
        filename: 'tools/publishing/production-dispatch.mjs',
      },
    ],
  };
  const approval = { created_at: '2026-12-16T09:00:00Z' };
  const remaining = [
    'modeling-metamodel',
    '@anarchitects/modeling-core',
    '@anarchitects/modeling-metamodel',
  ];
  const permission = {
    operation: 'recover-remaining-archives',
    recoveryOfRun: 49758271999,
    controllerSha: main,
    sourceSha,
    producerRun: 49740441292,
    artifactId: 16971753423,
    ledgerSha256:
      '190c4ad7f6ce27e5bf68778cc69afa1f526ce5d14c2c5eb03a63ae2d22a491fd',
    coordinate: remaining[0],
    remaining,
  };
  for (const [i, coordinate] of remaining.entries()) {
    assert.equal(
      productionSource(
        main,
        commit,
        {
          ...permission,
          coordinate,
          remaining: remaining.slice(i),
        },
        approval,
      ),
      sourceSha,
    );
  }
  for (const change of [
    { operation: 'publish-four-archives' },
    { recoveryOfRun: 1 },
    { controllerSha: sourceSha },
    { sourceSha: main },
    { producerRun: 1 },
    { artifactId: 1 },
    { ledgerSha256: '0'.repeat(64) },
    { coordinate: 'modeling-core' },
    { remaining: ['modeling-core', ...remaining] },
    { remaining: remaining.slice(1) },
  ])
    assert.throws(() =>
      productionSource(main, commit, { ...permission, ...change }, approval),
    );
  for (const change of [
    { sha: sourceSha },
    { parents: [{ sha: 'b'.repeat(40) }] },
    { files: [] },
    { files: Array(300).fill(commit.files[0]) },
    {
      files: [
        ...commit.files,
        { status: 'modified', filename: 'packages/modeling-core/package.json' },
      ],
    },
    {
      files: [
        ...commit.files,
        { status: 'modified', filename: '.github/workflows/publish.yml' },
      ],
    },
    { files: [{ ...commit.files[0], status: 'renamed' }] },
  ])
    assert.throws(() =>
      productionSource(main, { ...commit, ...change }, permission, approval),
    );
  assert.throws(
    () =>
      productionSource(main, commit, permission, {
        created_at: '2026-12-16T08:52:39Z',
      }),
    /new owner comment/,
  );
});

test('Workbench npm recovery is limited to the approved ledger and one direct correction', () => {
  const sourceSha = '7392a5f51c70643167cff9503d71de1be6b707c9';
  const permission = {
    operation: 'workbench-next',
    sourceSha,
    controllerSha: main,
    authentication: 'oidc',
    coordinate: '@anarchitects/modeling-workbench',
    recoveryOfRun: 53338270869,
    producerRun: 53333267343,
    artifactId: 18479129306,
    ledgerSha256:
      '8458a5c9fb4956df468c187e3294509e090aa06b3317916db872a5a1f115fbb0',
  };
  const files = [
    '.github/workflows/publish.yml',
    'docs/production-registry-controls.md',
    ...[
      'check-production-review',
      'check-production-review.test',
      'production-dispatch',
      'workbench-first.test',
      'workbench-next',
    ].map((name) => 'tools/publishing/' + name + '.mjs'),
  ].map((filename) => ({ filename, status: 'modified' }));
  const check = (
    change = {},
    commit = {},
    created_at = '2027-01-02T18:30:00Z',
  ) =>
    productionSource(
      main,
      { sha: main, parents: [{ sha: sourceSha }], files, ...commit },
      { ...permission, ...change },
      { created_at },
    );
  assert.equal(check(), sourceSha);
  for (const key of Object.keys(permission))
    assert.throws(() => check({ [key]: undefined }));
  assert.throws(() => check({ coordinate: 'anarchitects-modeling-workbench' }));
  assert.throws(() => check({}, { parents: [{ sha: main }] }));
  assert.throws(() =>
    check(
      {},
      { files: [...files, { filename: 'yarn.lock', status: 'modified' }] },
    ),
  );
  assert.throws(() => check({}, { files: files.slice(1) }));
  assert.throws(() => check({}, {}, '2027-01-02T18:20:00Z'));
});
