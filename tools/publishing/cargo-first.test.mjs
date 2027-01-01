import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parse } from 'yaml';
import config from './config.json' with { type: 'json' };
import { cargoEvidence } from './cargo-first.mjs';
import { checkProductionReview } from './check-production-review.mjs';
import {
  inspectDestinations,
  planCoordinate,
  verifyProducer,
} from './production-dispatch.mjs';
import { inspectCargoName } from './registry-readiness.mjs';

const names = ['anarchitects-modeling-core', 'anarchitects-modeling-metamodel'];
const projects = ['modeling-core-rust', 'modeling-metamodel-rust'];
const sourceSha = '1'.repeat(40);
const sha = (value) => createHash('sha256').update(value).digest('hex');
const operation = 'cargo-first';
const version = '0.0.1';
const tags = names.map((name) => ({
  name: name + '-rust@' + version,
  commit: { sha: sourceSha },
}));
const data = (file) => Buffer.from('retained ' + file);

function fixture(change = () => {}) {
  const ledger = {
    operation,
    sourceSha,
    producerRun: 21,
    projectsVersionData: Object.fromEntries(
      projects.map((p) => [
        p,
        { currentVersion: version, newVersion: version },
      ]),
    ),
    archives: names.map((name, i) => {
      const file = name + '-' + version + '.crate';
      return {
        registry: 'https://crates.io',
        name,
        channel: null,
        version,
        history: [],
        file,
        sha256: sha(data(file)),
        project: projects[i],
        tag: tags[i].name,
      };
    }),
    evidence: Object.fromEntries(
      cargoEvidence.map((file) => [file, sha(data(file))]),
    ),
  };
  change(ledger);
  const ledgerBytes = Buffer.from(JSON.stringify(ledger));
  const common = {
    operation,
    sourceSha,
    producerRun: 21,
    artifactId: 42,
    ledgerSha256: sha(ledgerBytes),
  };
  const review = {
    ...common,
    decision: 'ready',
    otherChannelsReviewed: Object.fromEntries(projects.map((p) => [p, true])),
  };
  const permission = {
    ...common,
    authentication: { cargo: 'bootstrap' },
    coordinate: names[0],
    remaining: [...names],
    readinessCommentId: 10,
  };
  const comment = (id, marker, record) => ({
    id,
    issue_url:
      'https://api.github.com/repos/' + config.repository + '/issues/242',
    user: { id: config.ownerId, login: config.owner },
    updated_at: new Date().toISOString(),
    body: [
      '```foundation-production-' + marker,
      JSON.stringify(record),
      '```',
    ].join('\n'),
  });
  const check = (overrides = {}) =>
    checkProductionReview({
      main: sourceSha,
      operation,
      ledgerBytes,
      readArchive: data,
      readiness: comment(10, 'readiness', review),
      approval: comment(11, 'authorization', permission),
      ...overrides,
    });
  return { check, review, permission, ledger };
}

test('only two ordered Cargo archives, branded tags and the original Nx scopes can pass #242', () => {
  const { check } = fixture();
  assert.deepEqual(
    check().archives,
    names.map((name) => name + '-0.0.1.crate'),
  );
  for (const change of [
    (l) => l.archives.reverse(),
    (l) =>
      l.archives.push({
        ...l.archives[0],
        name: '@anarchitects/modeling-core',
      }),
    (l) => (l.archives[1].name = 'modeling-metamodel'),
    (l) => (l.archives[0].registry = config.registry),
    (l) => (l.archives[0].tag = 'modeling-core-rust@0.0.1'),
    (l) => (l.archives[1].version = '0.0.2'),
    (l) => (l.archives[0].file = '../untrusted.crate'),
    (l) => (l.archives[0].payloads = {}),
    (l) => (l.projectsVersionData['modeling-core'] = {}),
    (l) => l.producerRun++,
    (l) => (l.evidence['../other'] = sha('other')),
    (l) => delete l.evidence['evidence/Cargo.lock'],
  ])
    assert.throws(fixture(change).check);
  for (const file of ['evidence/cargo-build.json', ...check().archives])
    assert.throws(
      () =>
        check({
          readArchive: (path) =>
            path === file ? Buffer.from('other') : data(path),
        }),
      /differs/,
    );
});

test('Cargo decisions cannot switch registries, reuse earlier issues or use a corrected controller', () => {
  for (const change of [
    (p) => (p.coordinate = '@anarchitects/modeling-core'),
    (p) => p.remaining.push('@anarchitects/modeling-core'),
    (p) => (p.authentication.npm = 'oidc'),
    (p) => (p.operation = 'publish-four-archives'),
    (p) => (p.controllerSha = sourceSha),
    (p) => (p.recoveryOfRun = 49758271999),
    (p) => p.artifactId++,
    (p) => p.readinessCommentId++,
  ]) {
    const { check, permission } = fixture();
    change(permission);
    assert.throws(check);
  }
  const { check, review } = fixture();
  assert.throws(() => check({ operation: 'production' }));
  assert.throws(() => check({ main: '2'.repeat(40) }), /current main/);
  review.otherChannelsReviewed[projects[1]] = false;
  assert.throws(check);
});

test('a different artifact from the same run cannot substitute for the Cargo release', () => {
  const { permission } = fixture();
  const repo = { full_name: config.repository };
  const run = {
    id: 21,
    repository: repo,
    head_repository: repo,
    head_sha: sourceSha,
    head_branch: 'main',
    event: 'workflow_dispatch',
    status: 'completed',
    conclusion: 'success',
    path: '.github/workflows/production-candidate.yml',
  };
  const artifact = {
    workflow_run: run,
    id: 42,
    name: 'foundation-branded-cargo',
    expired: false,
    expires_at: new Date(Date.now() + 60000).toISOString(),
  };
  verifyProducer(run, artifact, sourceSha, permission);
  for (const name of [
    'foundation-production-candidate',
    'npm-binding-candidates',
  ])
    assert.throws(() =>
      verifyProducer(run, { ...artifact, name }, sourceSha, permission),
    );
});

test('Cargo checks both spellings and branded index paths without contacting npm', async () => {
  const urls = [];
  await inspectCargoName(names[0], async (url, options) => {
    assert.equal(options.redirect, 'error');
    urls.push(url);
    return new Response(null, { status: 404 });
  });
  assert.deepEqual(
    urls,
    [names[0], 'anarchitects_modeling_core'].flatMap((n) => [
      'https://crates.io/api/v1/crates/' + n,
      'https://index.crates.io/an/ar/' + n,
    ]),
  );
});

test('recovery requires the verified branded core first, then the matching metamodel, with zero writes on retry', async () => {
  const { ledger, review, permission } = fixture();
  const input = {
    operation,
    review,
    entries: ledger.archives,
    projectsVersionData: ledger.projectsVersionData,
    sourceSha,
    tags,
  };
  async function inspect(count, dependency = names[0]) {
    return inspectDestinations(input, async (url, options) => {
      assert.equal(options.method, undefined);
      assert.equal(options.headers?.Authorization, undefined);
      for (const [i, { name, file, sha256 }] of ledger.archives.entries()) {
        if (i >= count) continue;
        if (url === 'https://crates.io/api/v1/crates/' + name)
          return Response.json({
            crate: { name },
            versions: [{ num: version, published_by: { login: config.owner } }],
          });
        if (url === 'https://index.crates.io/an/ar/' + name)
          return Response.json({
            name,
            vers: version,
            yanked: false,
            cksum: sha256,
            deps:
              i === 0
                ? []
                : [
                    {
                      name: dependency,
                      req: '=' + version,
                      kind: 'normal',
                      optional: false,
                      target: null,
                    },
                  ],
          });
        if (url === 'https://static.crates.io/crates/' + name + '/' + file)
          return new Response(data(file));
      }
      assert.match(url, /^https:\/\/(?:index\.)?crates\.io\//);
      return new Response(null, { status: 404 });
    });
  }
  const first = await inspect(0);
  assert.deepEqual(first.artifacts, {});
  assert.ok(planCoordinate(names, first.present, permission));
  assert.throws(() =>
    planCoordinate(names, first.present, {
      ...permission,
      coordinate: names[1],
    }),
  );
  const partial = await inspect(1);
  assert.throws(() => planCoordinate(names, partial.present, permission));
  assert.ok(
    planCoordinate(names, partial.present, {
      coordinate: names[1],
      remaining: [names[1]],
    }),
  );
  assert.equal(
    planCoordinate(names, (await inspect(2)).present, {
      coordinate: names[1],
      remaining: [],
    }),
    false,
  );
  await assert.rejects(inspect(2, 'modeling-core'));
  input.tags = projects.map((p) => ({
    name: p + '@0.0.1',
    commit: { sha: sourceSha },
  }));
  await assert.rejects(inspect(0), /Release tag/);
});

test('cargo-first excludes both npm jobs, OIDC and the npm publication toolchain', () => {
  const workflow = parse(readFileSync('.github/workflows/publish.yml', 'utf8'));
  const jobs = workflow.jobs;
  assert.match(
    jobs['production-intake'].if,
    /inputs\.authentication == 'bootstrap'/,
  );
  for (const name of ['prepare', 'publisher-toolchain', 'publish'])
    assert.match(
      jobs[name].if,
      /startsWith\(inputs\.operation, 'cargo-'\) == false/,
    );
  for (const name of ['production-intake', 'cargo-bootstrap']) {
    const job = jobs[name];
    assert.match(job.if, /inputs\.operation == 'cargo-first'/);
    assert.equal(job.env.OPERATION, '${{ inputs.operation }}');
    assert.equal(job.permissions['id-token'], undefined);
    for (const step of job.steps.filter((s) =>
      /npm install|yarn install/.test(s.run ?? ''),
    ))
      assert.equal(
        step.if,
        "inputs.operation == 'production' || (inputs.operation == 'workbench-first' && inputs.coordinate == '@anarchitects/modeling-workbench')",
      );
  }
  const producer = parse(
    readFileSync('.github/workflows/production-candidate.yml', 'utf8'),
  );
  const steps = producer.jobs.retain.steps;
  assert.ok(steps.some((s) => s.with?.name === 'foundation-branded-cargo'));
  assert.ok(steps.some((s) => s.run?.includes('cargo-candidate.mjs')));
  assert.doesNotMatch(
    JSON.stringify(steps),
    /production-npm|nx-publish|npm-binding-candidates/,
  );
});
