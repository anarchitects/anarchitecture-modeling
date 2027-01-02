import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { workbenchUnits, workbenchRecords } from './workbench-first.mjs';
import {
  nextUnit,
  workbenchNext,
  checkNextLedger,
  inspectWorkbenchNext,
} from './workbench-next.mjs';
import { planCoordinate } from './production-dispatch.mjs';
import config from './config.json' with { type: 'json' };

const sourceSha = 'a'.repeat(40);
const digest = createHash('sha256').update('crate').digest('hex');
const names = workbenchUnits.map((u) => u.name);
function fixture() {
  const projectsVersionData = {};
  const archives = workbenchUnits.map((unit, i) => {
    const data = {
      currentVersion: '0.0.1',
      newVersion: i ? '0.1.0' : '0.0.2',
      dependentProjects: [],
    };
    projectsVersionData[unit.project] = data;
    return { ...nextUnit(unit, data, ['0.0.1']), sha256: digest };
  });
  const checksums = workbenchUnits[0].checksums;
  const dependencies = {
    'anarchitects-modeling-core': '0.0.2',
    'anarchitects-modeling-metamodel': '0.1.4',
  };
  Object.assign(archives[0], { checksums: { ...checksums }, dependencies });
  Object.assign(archives[1], {
    payloads: Array(6).fill(digest),
    integrity: 'sha512-' + 'a'.repeat(86) + '==',
  });
  const ledger = {
    operation: workbenchNext,
    archives,
    producerRun: 7,
    projectsVersionData,
  };
  const tags = [...workbenchUnits, ...archives].map((u) => ({
    name: u.tag,
    commit: { sha: sourceSha },
  }));
  const input = {
    entries: archives,
    sourceSha,
    tags,
    files: ['crate', 'npm'],
    manifests: [{}, {}],
  };
  return { ledger, input };
}
test('Workbench requires independent increasing histories, exact payloads and no other release', () => {
  const { ledger } = fixture();
  const check = () => checkNextLedger(ledger, { producerRun: 7 });
  check();
  for (const mutate of [
    (l) => l.archives.reverse(),
    (l) => l.archives[0].history.push('0.0.3'),
    (l) => (l.archives[1].version = '0.0.2'),
    (l) => (l.archives[1].tag = 'modeling-workbench@0.0.1'),
    (l) =>
      l.projectsVersionData['modeling-workbench'].dependentProjects.push(
        'modeling-core',
      ),
    (l) => delete l.archives[0].checksums['anarchitects-modeling-core'],
    (l) => l.archives[1].payloads.pop(),
    (l) => (l.operation = 'workbench-first'),
  ]) {
    const copy = structuredClone(ledger);
    mutate(copy);
    assert.throws(() => checkNextLedger(copy, { producerRun: 7 }));
  }
});
test('both Workbench owners records require the exact trusted publishers and exclude bootstrap', () => {
  const common = { operation: workbenchNext, artifactId: 8, producerRun: 7 };
  const review = {
    ...common,
    decision: 'ready',
    otherChannelsReviewed: Object.fromEntries(
      workbenchUnits.map((u) => [u.project, true]),
    ),
    bindings: Object.fromEntries(
      names.map((name, i) => [
        name,
        {
          provider: 'github',
          repository: config.repository,
          workflow: 'publish.yml',
          environment: i ? 'npm-release' : 'cargo-release',
        },
      ]),
    ),
  };
  const permission = {
    ...common,
    authentication: 'oidc',
    coordinate: names[0],
    remaining: names,
  };
  const comment = (id, kind, body) => ({
    id,
    user: { id: config.ownerId, login: config.owner },
    updated_at: new Date().toISOString(),
    issue_url:
      'https://api.github.com/repos/' + config.repository + '/issues/312',
    body: [
      '```foundation-production-' + kind,
      JSON.stringify(body),
      '```',
    ].join('\n'),
  });
  const check = () =>
    workbenchRecords(
      comment(1, 'readiness', review),
      comment(2, 'authorization', permission),
      workbenchNext,
    );
  check();
  permission.authentication = 'bootstrap';
  assert.throws(check);
  permission.authentication = 'oidc';
  review.bindings[names[0]].environment = 'npm-release';
  assert.throws(check);
});
test('Workbench recovery checks the Rust dependency graph, source tags and trusted run before npm', async () => {
  const { input } = fixture();
  const [crate, pkg] = input.entries;
  const previous = {
    num: '0.0.1',
    published_by: { login: config.owner },
    checksum: digest,
    yanked: false,
  };
  const versions = [previous];
  const npmVersions = { '0.0.1': {} };
  const request = async (url) => {
    if (url.includes('npmjs'))
      return Response.json({
        name: pkg.name,
        maintainers: [{ name: config.owner }],
        versions: npmVersions,
        'dist-tags': { latest: '0.0.1' },
      });
    if (url.startsWith('https://static.')) return new Response('crate');
    if (url.startsWith('https://crates.io/api/'))
      return Response.json({ crate: { name: crate.name }, versions });
    const name = url.split('/').at(-1);
    if (name !== crate.name)
      return Response.json({
        name,
        vers: crate.dependencies[name],
        cksum: workbenchUnits[0].checksums[name],
        yanked: false,
      });
    const deps = Object.entries(crate.dependencies).map(([name, v]) => ({
      name: name.slice('anarchitects-'.length),
      package: name,
      kind: 'normal',
      optional: false,
      target: null,
      req: '=' + v,
    }));
    return new Response(
      versions
        .map((v) =>
          JSON.stringify({
            name,
            vers: v.num,
            yanked: false,
            cksum: v.checksum,
            deps,
          }),
        )
        .join('\n'),
    );
  };
  const inspect = () => inspectWorkbenchNext(input, request);
  assert.deepEqual((await inspect()).present, [false, false]);
  npmVersions['0.0.0-stage'] = {};
  assert.deepEqual((await inspect()).histories[pkg.project], [
    '0.0.0-stage',
    '0.0.1',
  ]);
  npmVersions['0.0.0-other'] = {};
  await assert.rejects(inspect);
  delete npmVersions['0.0.0-other'];
  versions.push({
    num: crate.version,
    yanked: false,
    checksum: digest,
    trustpub_data: {
      repository: config.repository,
      provider: 'github',
      run_id: '23',
      sha: sourceSha,
    },
  });
  const { present } = await inspect();
  assert.deepEqual(present, [true, false]);
  assert.throws(() =>
    planCoordinate(names, present, {
      coordinate: crate.name,
      remaining: names,
    }),
  );
  assert.ok(
    planCoordinate(names, present, {
      coordinate: pkg.name,
      remaining: [pkg.name],
    }),
  );
  versions[1].trustpub_data.sha = 'b'.repeat(40);
  await assert.rejects(inspect);
  versions[1].trustpub_data.sha = sourceSha;
  crate.checksums['anarchitects-modeling-core'] = digest;
  await assert.rejects(inspect);
  input.tags.pop();
  await assert.rejects(inspect);
});
