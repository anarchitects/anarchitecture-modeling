import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ownerRecord } from './owner-record.mjs';
import config from './config.json' with { type: 'json' };

const cargo = 'https://crates.io';
const destinations = [
  [cargo, 'modeling-core', null],
  [cargo, 'modeling-metamodel', null],
  [config.registry, '@anarchitects/modeling-core', 'latest'],
  [config.registry, '@anarchitects/modeling-metamodel', 'latest'],
];
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');

// A read-only check for the initial four-archive release. The privileged
// workflow must independently check producer provenance and live registry state.
export function checkProductionReview({
  ledgerBytes,
  main,
  readiness,
  approval,
  readArchive,
}) {
  const ledger = JSON.parse(ledgerBytes);
  assert.match(main, /^[0-9a-f]{40}$/);
  assert.equal(ledger.sourceSha, main, 'Candidate must match current main');
  const ledgerSha256 = hash(ledgerBytes);
  const review = ownerRecord(readiness, 207, 'foundation-production-readiness');
  const permission = ownerRecord(
    approval,
    208,
    'foundation-production-authorization',
  );
  assert.equal(review.decision, 'ready');
  assert.equal(permission.operation, 'publish-four-archives');
  assert.ok(Number.isSafeInteger(readiness.id) && readiness.id > 0);
  assert.equal(permission.readinessCommentId, readiness.id);
  assert.ok(
    Date.parse(approval.updated_at) >= Date.parse(readiness.updated_at),
    'Readiness changed after authorization',
  );
  for (const record of [review, permission]) {
    assert.equal(record.sourceSha, main);
    assert.equal(
      record.ledgerSha256,
      ledgerSha256,
      'Reviewed ledger digest differs',
    );
  }
  assert.ok(Array.isArray(ledger.archives));
  assert.deepEqual(
    ledger.archives.map(({ registry, name, channel }) => [
      registry,
      name,
      channel,
    ]),
    destinations,
    'Unexpected registry, channel, identity or order',
  );
  const archives = ledger.archives.map(
    ({ registry, name, version, sha256 }) => {
      assert.match(version, /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);
      assert.match(sha256, /^[0-9a-f]{64}$/);
      const file =
        registry === cargo
          ? name + '-' + version + '.crate'
          : name.slice(1).replace('/', '-') + '-' + version + '.tgz';
      assert.equal(
        hash(readArchive(file)),
        sha256,
        'Retained archive digest differs: ' + file,
      );
      return file;
    },
  );
  return { sourceSha: main, ledgerSha256, archives };
}

if (import.meta.main) {
  const [ledgerPath, archiveDir, readinessId, authorizationId] =
    process.argv.slice(2);
  for (const id of [readinessId, authorizationId])
    assert.match(id, /^[1-9]\d*$/);
  const get = (path) =>
    JSON.parse(
      execFileSync('gh', ['api', 'repos/' + config.repository + '/' + path], {
        encoding: 'utf8',
      }),
    );
  const result = checkProductionReview({
    ledgerBytes: readFileSync(ledgerPath),
    main: get('commits/main').sha,
    readiness: get('issues/comments/' + readinessId),
    approval: get('issues/comments/' + authorizationId),
    readArchive: (file) => readFileSync(join(archiveDir, file)),
  });
  console.log(JSON.stringify(result, null, 2));
}
