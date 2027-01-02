import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parse } from 'yaml';
import config from './config.json' with { type: 'json' };
import {
  workbenchFirst as operation,
  workbenchUnits,
  inspectWorkbench,
} from './workbench-first.mjs';
import { checkProductionReview } from './check-production-review.mjs';
import { planCoordinate, verifyProducer } from './production-dispatch.mjs';
import { verifyPublishedCrate } from './cargo-readback.mjs';

const sourceSha = '1'.repeat(40);
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const names = workbenchUnits.map((u) => u.name);
const files = names.map(
  (n, i) => 'anarchitects-modeling-workbench-0.0.1.' + (i ? 'tgz' : 'crate'),
);
const tags = workbenchUnits.map((u) => ({
  name: u.tag,
  commit: { sha: sourceSha },
}));
function fixture(change = () => {}) {
  const archives = structuredClone(workbenchUnits);
  archives.forEach((unit, i) => (unit.sha256 = sha(files[i])));
  archives[1].integrity = 'sha512-' + 'a'.repeat(86) + '==';
  archives[1].payloads = Array(6).fill(sha('payload'));
  const ledger = {
    operation,
    producerRun: 21,
    sourceSha,
    archives,
    projectsVersionData: Object.fromEntries(
      archives.map((u) => [
        u.project,
        {
          currentVersion: u.version,
          newVersion: u.version,
          dependentProjects: [],
        },
      ]),
    ),
  };
  change(ledger);
  const ledgerBytes = Buffer.from(JSON.stringify(ledger));
  const common = {
    operation,
    producerRun: 21,
    artifactId: 42,
    sourceSha,
    ledgerSha256: sha(ledgerBytes),
  };
  const review = {
    ...common,
    decision: 'ready',
    otherChannelsReviewed: {
      'modeling-workbench-rust': true,
      'modeling-workbench': true,
    },
  };
  const permission = {
    ...common,
    readinessCommentId: 10,
    coordinate: names[0],
    authentication: 'bootstrap',
    remaining: names,
  };
  const comment = (id, marker, data) => ({
    id,
    user: { id: config.ownerId, login: config.owner },
    updated_at: new Date().toISOString(),
    issue_url:
      'https://api.github.com/repos/' + config.repository + '/issues/312',
    body: [
      '```foundation-production-' + marker,
      JSON.stringify(data),
      '```',
    ].join('\n'),
  });
  const check = (overrides = {}) =>
    checkProductionReview({
      operation,
      main: sourceSha,
      ledgerBytes,
      readArchive: (file) => file,
      readiness: comment(10, 'readiness', review),
      approval: comment(11, 'authorization', permission),
      ...overrides,
    });
  return { check, review, permission, archives };
}

test('first Workbench authorization binds both exact artifacts and excludes companion releases', () => {
  const { check, permission, review } = fixture();
  assert.deepEqual(check().archives, files);
  assert.throws(() => check({ main: '2'.repeat(40) }));
  assert.throws(() => check({ readArchive: () => '' }));
  assert.throws(() => check({ operation: 'production' }));
  for (const change of [
    (l) => l.archives.reverse(),
    (l) => (l.archives[0].version = '0.0.2'),
    (l) => (l.archives[1].channel = 'beta'),
    (l) => (l.archives[0].checksums['anarchitects-modeling-core'] = ''),
    (l) => l.archives[1].payloads.pop(),
    (l) =>
      l.projectsVersionData['modeling-workbench'].dependentProjects.push(
        'modeling-core',
      ),
  ])
    assert.throws(() => fixture(change).check());
  permission.authentication = 'oidc';
  assert.throws(() => check());
  permission.authentication = 'bootstrap';
  review.otherChannelsReviewed['modeling-workbench'] = false;
  assert.throws(() => check());
});

test('only the successful main producer and five-host artifact can enter intake', () => {
  const { permission } = fixture();
  const repo = { full_name: config.repository };
  const run = {
    repository: repo,
    head_repository: repo,
    id: 21,
    path: '.github/workflows/production-candidate.yml',
    event: 'workflow_dispatch',
    head_branch: 'main',
    head_sha: sourceSha,
    status: 'completed',
    conclusion: 'success',
  };
  const artifact = {
    id: 42,
    name: 'workbench-proof',
    workflow_run: run,
    expired: false,
    expires_at: new Date(Date.now() + 3600000).toISOString(),
  };
  verifyProducer(run, artifact, sourceSha, permission);
  assert.throws(() =>
    verifyProducer(
      { ...run, event: 'pull_request' },
      artifact,
      sourceSha,
      permission,
    ),
  );
  assert.throws(() =>
    verifyProducer(
      run,
      { ...artifact, name: 'foundation-branded-cargo' },
      sourceSha,
      permission,
    ),
  );
  const { jobs } = parse(readFileSync('.github/workflows/publish.yml', 'utf8'));
  assert.match(jobs['production-intake'].if, /workbench-next.*oidc/);
  assert.doesNotMatch(jobs['cargo-bootstrap'].if, /workbench/);
  assert.match(
    jobs['cargo-oidc'].if,
    /workbench-next.*anarchitects-modeling-workbench/,
  );
  assert.equal(
    jobs.publish.steps.find((s) => s.uses?.startsWith('actions/setup-node@'))
      .with['registry-url'],
    "${{ inputs.operation != 'workbench-next' && 'https://registry.npmjs.org' || '' }}",
  );
  assert.equal(
    jobs.publish.steps.find((s) =>
      s.run?.includes('production-dispatch.mjs transfer'),
    ).env.NODE_AUTH_TOKEN,
    undefined,
  );
  assert.equal(jobs['cargo-bootstrap'].permissions['id-token'], undefined);
});

test('a missing name requires 404 on both Cargo spellings and the exact npm name', async () => {
  const { archives: entries, permission } = fixture();
  const input = { entries, tags, files, manifests: [{}, {}], sourceSha };
  const absent = async () => new Response(null, { status: 404 });
  const { present } = await inspectWorkbench(input, absent);
  assert.equal(planCoordinate(names, present, permission), true);
  assert.throws(() =>
    planCoordinate(names, present, { ...permission, coordinate: names[1] }),
  );
  await assert.rejects(
    inspectWorkbench({ ...input, tags: tags.slice(1) }, absent),
  );
  await assert.rejects(
    inspectWorkbench(input, async (url) =>
      url.includes('npmjs') ? new Response(null, { status: 403 }) : absent(),
    ),
  );
  await assert.rejects(
    inspectWorkbench(input, async (url) =>
      url.includes('anarchitects_modeling') ? new Response('{}') : absent(),
    ),
  );
});

test('Cargo readback validates both renamed exact registry dependencies', async () => {
  const [entry] = fixture().archives;
  const deps = ['modeling-core', 'modeling-metamodel'].map((name, i) => ({
    name,
    package: 'anarchitects-' + name,
    req: i ? '=0.1.1' : '=0.0.2',
    kind: 'normal',
    optional: false,
    target: null,
  }));
  const request = async (url) =>
    url.includes('index.crates.io')
      ? Response.json({
          name: entry.name,
          vers: entry.version,
          cksum: entry.sha256,
          yanked: false,
          deps,
        })
      : new Response(files[0]);
  await verifyPublishedCrate(entry, request);
  deps[1].req = '^0.1.1';
  await assert.rejects(verifyPublishedCrate(entry, request));
});
