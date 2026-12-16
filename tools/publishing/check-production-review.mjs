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

// Only the interrupted #208 release can cross a controller correction.
// GitHub's commit response lists changes relative to the first parent.
// Reject anything outside this small set, including a full/truncated page.
const correctionFiles = new Set([
  'docs/production-registry-controls.md',
  'tools/publishing/check-production-review.mjs',
  'tools/publishing/check-production-review.test.mjs',
  'tools/publishing/production-dispatch.mjs',
  'tools/publishing/production-dispatch.test.mjs',
  'tools/publishing/registry-readiness.mjs',
  'tools/publishing/registry-readiness.test.mjs',
]);

export function productionSource(main, commit, permission, approval) {
  assert.match(main, /^[0-9a-f]{40}$/);
  if (permission.operation === 'publish-four-archives') {
    assert.equal(
      permission.sourceSha,
      main,
      'Candidate must match current main',
    );
    assert.equal(permission.controllerSha, undefined);
    return main;
  }

  assert.equal(permission.operation, 'recover-remaining-archives');
  assert.equal(permission.recoveryOfRun, 49758271999);
  assert.ok(
    Date.parse(approval.created_at) > Date.parse('2026-12-16T08:56:30Z'),
    'Recovery requires a new owner comment after the failed intake',
  );
  assert.equal(permission.producerRun, 49740441292);
  assert.equal(permission.artifactId, 16971753423);
  assert.equal(
    permission.ledgerSha256,
    '190c4ad7f6ce27e5bf68778cc69afa1f526ce5d14c2c5eb03a63ae2d22a491fd',
  );
  const source = 'a01e503120a8d1aa76431a17e8b3507bab79a0b8';
  assert.equal(permission.sourceSha, source);
  assert.equal(permission.controllerSha, main, 'Recovery controller changed');
  assert.notEqual(main, source);
  assert.equal(commit.sha, main);
  assert.equal(
    commit.parents[0].sha,
    source,
    'Expected a direct correction of the tagged source',
  );
  assert.ok(
    commit.files.length > 0 && commit.files.length <= correctionFiles.size,
  );
  for (const file of commit.files) {
    assert.ok(
      file.status === 'modified' && correctionFiles.has(file.filename),
      'Unexpected recovery change: ' + file.filename,
    );
  }
  assert.ok(
    commit.files.some(
      (f) => f.filename === 'tools/publishing/production-dispatch.mjs',
    ),
  );
  const names = destinations.map(([, name]) => name);
  const index = names.indexOf(permission.coordinate);
  assert.ok(index > 0, 'Only the three remaining coordinates can be recovered');
  assert.ok(Array.isArray(permission.remaining));
  if (permission.remaining.length) {
    assert.deepEqual(
      permission.remaining,
      names.slice(index),
      'Recovery order differs',
    );
  }
  return source;
}

// A read-only check for the initial four-archive release. The privileged
// workflow must independently check producer provenance and live registry state.
export function checkProductionReview({
  ledgerBytes,
  main,
  controllerCommit,
  readiness,
  approval,
  readArchive,
}) {
  const ledger = JSON.parse(ledgerBytes);
  const ledgerSha256 = hash(ledgerBytes);
  const review = ownerRecord(readiness, 207, 'foundation-production-readiness');
  const permission = ownerRecord(
    approval,
    208,
    'foundation-production-authorization',
  );
  assert.equal(review.decision, 'ready');
  const sourceSha = productionSource(
    main,
    controllerCommit,
    permission,
    approval,
  );
  assert.equal(ledger.sourceSha, sourceSha, 'Ledger source differs');
  assert.ok(Number.isSafeInteger(readiness.id) && readiness.id > 0);
  assert.equal(permission.readinessCommentId, readiness.id);
  assert.ok(
    Date.parse(approval.updated_at) >= Date.parse(readiness.updated_at),
    'Readiness changed after authorization',
  );
  for (const record of [review, permission]) {
    assert.equal(record.sourceSha, sourceSha);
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
  return { sourceSha, controllerSha: main, ledgerSha256, archives };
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
  const controllerCommit = get('commits/main');
  const result = checkProductionReview({
    ledgerBytes: readFileSync(ledgerPath),
    main: controllerCommit.sha,
    controllerCommit,
    readiness: get('issues/comments/' + readinessId),
    approval: get('issues/comments/' + authorizationId),
    readArchive: (file) => readFileSync(join(archiveDir, file)),
  });
  console.log(JSON.stringify(result, null, 2));
}
