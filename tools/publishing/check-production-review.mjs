import {
  workbenchFirst,
  workbenchRecords,
  checkWorkbenchLedger,
  workbenchUnits,
} from './workbench-first.mjs';
import { workbenchNext, checkNextLedger } from './workbench-next.mjs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ownerRecord } from './owner-record.mjs';
import {
  cargoFirst,
  cargoNext,
  selectedCrates,
  cargoNames,
  cargoUnits,
  checkCargoLedger,
} from './cargo-first.mjs';
import { checkBindings } from './cargo-next.mjs';
import config from './config.json' with { type: 'json' };

const cargo = 'https://crates.io';
const destinations = [
  [cargo, 'modeling-core', null],
  [cargo, 'modeling-metamodel', null],
  [config.registry, '@anarchitects/modeling-core', 'latest'],
  [config.registry, '@anarchitects/modeling-metamodel', 'latest'],
];
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');

export function productionRecords(operation, readiness, approval) {
  if ([workbenchFirst, workbenchNext].includes(operation))
    return workbenchRecords(readiness, approval, operation);
  const next = operation === cargoNext;
  const branded = operation === cargoFirst || next;
  // Future releases use two fresh decisions on the same Modeling release issue.
  const issue = next ? Number(readiness.issue_url.split('/').at(-1)) : 242;
  assert.ok(Number.isSafeInteger(issue) && issue > 0);
  assert.ok(
    branded || operation === 'production',
    'Unexpected production operation',
  );
  const review = ownerRecord(
    readiness,
    branded ? issue : 207,
    'foundation-production-readiness',
  );
  const permission = ownerRecord(
    approval,
    branded ? issue : 208,
    'foundation-production-authorization',
  );
  if (branded)
    assert.equal(permission.operation, operation, 'Wrong authorization route');
  else
    assert.ok(
      ![cargoFirst, cargoNext, workbenchFirst, workbenchNext].includes(
        permission.operation,
      ),
      'Wrong authorization route',
    );
  if (branded) {
    assert.equal(review.operation, operation);
    if (next) checkBindings(review.bindings);
    assert.equal(review.decision, 'ready');
    assert.notEqual(readiness.id, approval.id);
    assert.ok(
      cargoNames.includes(permission.coordinate),
      'Expected branded Cargo coordinate',
    );
    assert.ok(Array.isArray(permission.remaining));
    if (permission.remaining.length)
      assert.deepEqual(
        permission.remaining,
        cargoNames.slice(cargoNames.indexOf(permission.coordinate)),
        'Unexpected remaining crates',
      );
    assert.deepEqual(permission.authentication, {
      cargo: next ? 'oidc' : 'bootstrap',
    });
    assert.deepEqual(
      review.otherChannelsReviewed,
      Object.fromEntries(cargoUnits.map(({ project }) => [project, true])),
    );
    for (const key of ['artifactId', 'producerRun']) {
      assert.ok(Number.isSafeInteger(review[key]) && review[key] > 0);
      assert.equal(permission[key], review[key]);
    }
    assert.equal(permission.recoveryOfRun, undefined);
  }
  return { review, permission };
}

// The following files apply only to the interrupted #208 release.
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
  // #312 ran before any npm upload. Preserve both immutable tags and the
  // original producer. Only its immediate controller correction may resume.
  if (
    permission.operation === workbenchNext &&
    permission.recoveryOfRun !== undefined
  ) {
    const source = '7392a5f51c70643167cff9503d71de1be6b707c9';
    assert.equal(permission.recoveryOfRun, 53338270869);
    assert.ok(
      Date.parse(approval.created_at) > Date.parse('2027-01-02T18:20:58Z'),
    );
    assert.equal(permission.sourceSha, source);
    assert.equal(permission.controllerSha, main);
    assert.equal(permission.producerRun, 53333267343);
    assert.equal(permission.artifactId, 18479129306);
    assert.equal(
      permission.ledgerSha256,
      '8458a5c9fb4956df468c187e3294509e090aa06b3317916db872a5a1f115fbb0',
    );
    assert.equal(permission.coordinate, '@anarchitects/modeling-workbench');
    assert.equal(permission.authentication, 'oidc');
    assert.equal(commit.sha, main);
    assert.deepEqual(
      commit.parents.map((p) => p.sha),
      [source],
    );
    assert.ok(commit.files.every((f) => f.status === 'modified'));
    assert.deepEqual(commit.files.map((f) => f.filename).sort(), [
      '.github/workflows/publish.yml',
      'docs/production-registry-controls.md',
      'tools/publishing/check-production-review.mjs',
      'tools/publishing/check-production-review.test.mjs',
      'tools/publishing/production-dispatch.mjs',
      'tools/publishing/workbench-first.test.mjs',
      'tools/publishing/workbench-next.mjs',
    ]);
    return source;
  }
  if (
    permission.operation === workbenchFirst ||
    permission.operation === workbenchNext ||
    permission.operation === 'publish-four-archives' ||
    permission.operation === cargoFirst ||
    permission.operation === cargoNext
  ) {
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

// A read-only check for the selected release. The privileged
// workflow must independently check producer provenance and live registry state.
export function checkProductionReview({
  ledgerBytes,
  main,
  controllerCommit,
  readiness,
  approval,
  readArchive,
  operation = 'production',
}) {
  const ledger = JSON.parse(ledgerBytes);
  const ledgerSha256 = hash(ledgerBytes);
  const { review, permission } = productionRecords(
    operation,
    readiness,
    approval,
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
  const branded = operation === cargoFirst || operation === cargoNext;
  if (branded) {
    checkCargoLedger(ledger, operation);
    if (operation === cargoNext) {
      const selected = selectedCrates(ledger.projectsVersionData);
      assert.ok(
        selected.includes(permission.coordinate),
        'Cannot publish an unchanged crate',
      );
      assert.deepEqual(permission.selected, selected, 'Unexpected release set');
    }
    assert.equal(ledger.producerRun, permission.producerRun);
    for (const [file, digest] of Object.entries(ledger.evidence))
      assert.equal(
        hash(readArchive(file)),
        digest,
        'Retained evidence differs: ' + file,
      );
  } else if (operation === workbenchNext) {
    checkNextLedger(ledger, permission);
  } else if (operation === workbenchFirst) {
    checkWorkbenchLedger(ledger, permission);
  } else {
    assert.equal(ledger.operation, undefined);
  }
  assert.deepEqual(
    ledger.archives.map(({ registry, name, channel }) => [
      registry,
      name,
      channel,
    ]),
    [workbenchFirst, workbenchNext].includes(operation)
      ? workbenchUnits.map((u) => [u.registry, u.name, u.channel])
      : branded
        ? cargoNames.map((name) => [cargo, name, null])
        : destinations,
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
  const [ledgerPath, archiveDir, readinessId, authorizationId, operation] =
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
    operation,
    ledgerBytes: readFileSync(ledgerPath),
    main: controllerCommit.sha,
    controllerCommit,
    readiness: get('issues/comments/' + readinessId),
    approval: get('issues/comments/' + authorizationId),
    readArchive: (file) => readFileSync(join(archiveDir, file)),
  });
  console.log(JSON.stringify(result, null, 2));
}
