import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { checkProductionReview } from './check-production-review.mjs';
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
