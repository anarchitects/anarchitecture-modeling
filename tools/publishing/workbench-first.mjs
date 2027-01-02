import assert from 'node:assert/strict';
import config from './config.json' with { type: 'json' };
import { ownerRecord } from './owner-record.mjs';
import { inspectCargoName } from './registry-readiness.mjs';
import { verifyPublishedCrate } from './cargo-readback.mjs';
import { verifyPublishedArtifact } from './registry.mjs';
import { verifyNpmProvenance } from './npm-provenance.mjs';

export const workbenchFirst = 'workbench-first';
export const workbenchArtifact = 'workbench-proof';
const version = '0.0.1';
const project = 'modeling-workbench';
const cargo = 'anarchitects-' + project;
const npm = '@anarchitects/' + project;
export const workbenchUnits = [
  {
    project: project + '-rust',
    name: cargo,
    registry: 'https://crates.io',
    channel: null,
    checksums: {
      'anarchitects-modeling-core':
        '4bc3ef593ac53a637d8ccb436ae7053cbb7dca925499a710b944cabd8305fcea',
      'anarchitects-modeling-metamodel':
        '09da2c3525099670dc4b6897af57e53e367e48107d734e941d3d9d79ae6f9186',
    },
    tag: cargo + '-rust@' + version,
    version,
  },
  {
    project,
    name: npm,
    registry: config.registry,
    channel: 'latest',
    tag: project + '@' + version,
    version,
  },
];

export function workbenchRecords(
  readiness,
  approval,
  operation = workbenchFirst,
) {
  const review = ownerRecord(readiness, 312, 'foundation-production-readiness');
  const permission = ownerRecord(
    approval,
    312,
    'foundation-production-authorization',
  );
  assert.notEqual(readiness.id, approval.id);
  assert.equal(review.decision, 'ready');
  assert.equal(review.operation, operation);
  assert.equal(permission.operation, operation);
  assert.equal(
    permission.authentication,
    operation === workbenchFirst ? 'bootstrap' : 'oidc',
  );
  if (operation !== workbenchFirst) {
    assert.deepEqual(
      review.bindings,
      Object.fromEntries(
        workbenchUnits.map(({ name }, i) => [
          name,
          {
            provider: 'github',
            repository: config.repository,
            workflow: config.workflow,
            environment: i ? 'npm-release' : 'cargo-release',
          },
        ]),
      ),
    );
  }
  assert.ok([cargo, npm].includes(permission.coordinate));
  assert.ok(Array.isArray(permission.remaining));
  if (permission.remaining.length)
    assert.deepEqual(
      permission.remaining,
      permission.coordinate === cargo ? [cargo, npm] : [npm],
    );
  assert.deepEqual(review.otherChannelsReviewed, {
    'modeling-workbench-rust': true,
    'modeling-workbench': true,
  });
  for (const key of ['artifactId', 'producerRun']) {
    assert.ok(Number.isSafeInteger(review[key]) && review[key] > 0);
    assert.equal(permission[key], review[key]);
  }
  return { review, permission };
}

export function checkWorkbenchPair(ledger, permission, operation) {
  assert.equal(ledger.operation, operation);
  assert.equal(ledger.producerRun, permission.producerRun);
  assert.equal(ledger.archives.length, 2);
  assert.deepEqual(Object.keys(ledger.projectsVersionData).sort(), [
    project,
    project + '-rust',
  ]);
  const js = ledger.archives[1];
  assert.match(js.integrity, /^sha512-[A-Za-z0-9+/]{86}==$/);
  assert.equal(Object.keys(js.payloads).length, 6);
  for (const digest of Object.values(js.payloads))
    assert.match(digest, /^[0-9a-f]{64}$/);
}

export function checkWorkbenchLedger(ledger, permission) {
  checkWorkbenchPair(ledger, permission, workbenchFirst);
  for (const [i, unit] of workbenchUnits.entries()) {
    const entry = ledger.archives[i];
    const data = ledger.projectsVersionData[unit.project];
    assert.deepEqual(data, {
      currentVersion: version,
      newVersion: version,
      dependentProjects: [],
    });
    assert.deepEqual(entry, {
      ...unit,
      sha256: entry.sha256,
      ...(i === 1 && { integrity: entry.integrity, payloads: entry.payloads }),
    });
  }
}

// Both registries must agree with the authorized prefix, including on recovery.
export async function inspectWorkbench(
  { tags, entries, manifests, files, sourceSha },
  request,
) {
  for (const unit of workbenchUnits) {
    const matches = tags.filter((t) =>
      t.name.startsWith(unit.tag.split('@')[0] + '@'),
    );
    assert.equal(matches.length, 1);
    assert.equal(matches[0].name, unit.tag);
    assert.equal(matches[0].commit.sha, sourceSha);
  }
  const [exact, alias] = await inspectCargoName(cargo, request);
  const cratePresent = exact.api === 200;
  if (cratePresent) {
    assert.equal(exact.index, 200);
    assert.equal(exact.listedName, cargo);
    assert.ok(alias.listedName === null || alias.listedName === cargo);
    assert.deepEqual(exact.versions, [[version, config.owner]]);
    await verifyPublishedCrate(entries[0], request);
  } else {
    assert.equal(exact.index, 404);
    assert.equal(alias.index, 404);
    assert.equal(alias.api, 404);
  }
  const response = await request(
    config.registry + '/@anarchitects%2f' + project,
  );
  assert.ok([200, 404].includes(response.status));
  const entry = entries[1];
  const artifact = {
    file: files[1],
    sha256: entry.sha256,
    integrity: entry.integrity,
    artifactVersion: version,
    manifest: manifests[1],
  };
  if (response.ok) {
    assert.ok(cratePresent);
    const existing = await response.json();
    assert.equal(existing.name, npm);
    assert.deepEqual(Object.keys(existing.versions), [version]);
    assert.deepEqual(existing['dist-tags'], { latest: version });
    assert.ok(existing.maintainers.some((m) => m.name === config.owner));
    await verifyPublishedArtifact(project, artifact, request);
    await verifyNpmProvenance(entry, sourceSha, request);
  }
  return {
    histories: { [project]: [] },
    artifacts: { [project]: artifact },
    present: [cratePresent, response.ok],
  };
}
