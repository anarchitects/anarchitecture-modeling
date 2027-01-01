import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import config from './config.json' with { type: 'json' };
import { checkPack, checkDispatch } from '../method-packs/publish.mjs';
import { createPublishWorkspace } from './nx-publish.mjs';

const path = '.github/workflows/method-pack-publish.yml';
const source = 'a'.repeat(40);
const env = {
  GITHUB_REPOSITORY: config.repository,
  GITHUB_ACTOR: config.owner,
  GITHUB_ACTOR_ID: String(config.ownerId),
  GITHUB_REF: 'refs/heads/main',
  GITHUB_WORKFLOW_REF: config.repository + '/' + path + '@refs/heads/main',
  GITHUB_RUN_ATTEMPT: '1',
  GITHUB_EVENT_NAME: 'workflow_dispatch',
  GITHUB_SHA: source,
  CANDIDATE_RUN: '42',
  CANDIDATE_ARTIFACT: '43',
  RELEASE_ISSUE: '357',
  AUTHORIZATION_COMMENT: '44',
};
test('only the protected publisher can obtain OIDC and it installs nothing', () => {
  const w = parse(readFileSync(path, 'utf8'));
  assert.deepEqual(Object.keys(w.on), ['workflow_dispatch']);
  assert.ok(
    !w.permissions['id-token'] && !w.jobs.intake.permissions?.['id-token'],
  );
  assert.equal(w.jobs.publish.permissions['id-token'], 'write');
  assert.equal(w.jobs.publish.environment, config.environment);
  assert.equal(w.jobs.publish.needs, 'intake');
  const commands = w.jobs.publish.steps.map((s) => s.run).join('\n');
  assert.doesNotMatch(
    commands,
    /(yarn|npm|pnpm)\s+(install|ci|exec)|nx (build|run)/,
  );
  assert.match(commands, /sha256sum --check --strict/);
  assert.doesNotMatch(JSON.stringify(w), /secrets\./);
  for (const job of Object.values(w.jobs)) {
    const download = job.steps.find((s) => s.with?.['run-id']);
    assert.equal(
      download.with['artifact-ids'],
      '${{ inputs.candidate_artifact }}',
    );
    assert.equal(download.with['run-id'], '${{ inputs.candidate_run }}');
  }
});
test('owner-only main dispatch rejects token fallback, reruns and malformed IDs', () => {
  const oidc = {
    ...env,
    ACTIONS_ID_TOKEN_REQUEST_URL: 'url',
    ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'token',
  };
  checkDispatch(oidc, 'publish');
  assert.throws(() => checkDispatch(env, 'publish'));
  for (const change of [
    { GITHUB_ACTOR: 'other' },
    { GITHUB_REF: 'refs/heads/dev' },
    { GITHUB_RUN_ATTEMPT: '2' },
    { NODE_AUTH_TOKEN: 'stored' },
    { CANDIDATE_ARTIFACT: '43,44' },
    { GITHUB_WORKFLOW_REF: 'other' },
  ])
    assert.throws(() => checkDispatch({ ...oidc, ...change }, 'publish'));
});
test('one established pack requires exact bytes, fresh owner approval, public ZIP, tag, producer and history', () => {
  const id = 'method-pack-er',
    version = '0.1.0',
    name = '@anarchitects/' + id,
    tag = id + '@' + version;
  const file = id + '-' + version + '.zip',
    hash = 'b'.repeat(64);
  const data = {
    tag,
    artifact: { id, version },
    nx: { currentVersion: '0.0.1', newVersion: version },
    zip: { file, sha256: hash },
    npm: { name },
  };
  const review = {
    sourceSha: source,
    tag,
    impact: 'feature',
    registryChecked: true,
    otherChannelsReviewed: true,
    hashes: { [file]: hash },
    npm: { name, version },
  };
  const repository = { full_name: config.repository };
  const record = {
    ...review,
    authentication: 'oidc',
    producerRun: 42,
    artifactId: 43,
  };
  const evidence = {
    run: {
      id: 42,
      repository,
      head_repository: repository,
      path: '.github/workflows/method-pack-candidate.yml',
      event: 'workflow_dispatch',
      head_branch: 'main',
      head_sha: source,
      status: 'completed',
      conclusion: 'success',
    },
    artifact: {
      id: 43,
      workflow_run: { id: 42, head_sha: source },
      name: 'method-pack-candidate',
      expired: false,
      expires_at: new Date(Date.now() + 3600000).toISOString(),
    },
    comment: {
      id: 44,
      user: { id: config.ownerId, login: config.owner },
      issue_url:
        'https://api.github.com/repos/' + config.repository + '/issues/357',
      updated_at: new Date().toISOString(),
      html_url:
        'https://github.com/' +
        config.repository +
        '/issues/357#issuecomment-44',
      body: '```method-pack-npm\n' + JSON.stringify(record) + '\n```',
    },
    refs: [
      { ref: 'refs/tags/' + tag, object: { type: 'commit', sha: source } },
      { ref: 'refs/tags/' + id + '@0.0.1' },
    ],
    release: {
      tag_name: tag,
      draft: false,
      prerelease: false,
      assets: [{ name: file, digest: 'sha256:' + hash }],
    },
    registry: {
      name,
      'dist-tags': { latest: '0.0.1' },
      versions: { '0.0.0-stage': {}, '0.0.1': {} },
    },
  };
  const check = (e) =>
    checkPack({ data, review }, checkDispatch(env, 'inspect'), e);
  assert.deepEqual(check(evidence), ['0.0.0-stage', '0.0.1']);
  for (const change of [
    (e) => (e.run.head_sha = 'other'),
    (e) => (e.run.path = 'other'),
    (e) => e.artifact.id++,
    (e) => (e.artifact.expired = true),
    (e) => e.comment.user.id++,
    (e) => (e.comment.updated_at = '2000-01-01'),
    (e) => (e.comment.body = e.comment.body.replace(hash, 'c'.repeat(64))),
    (e) => (e.release.draft = true),
    (e) => (e.release.assets[0].digest = 'other'),
    (e) => (e.refs[0].object.sha = 'other'),
    (e) => (e.registry.versions[version] = {}),
    (e) => (e.registry.versions['0.0.2'] = {}),
    (e) => (e.registry['dist-tags'].latest = 'other'),
  ]) {
    const copy = structuredClone(evidence);
    change(copy);
    assert.throws(() => check(copy));
  }
});
test('isolated publisher rejects unknown Method Packs and mixed release sets', () => {
  for (const names of [
    ['method-pack-unknown'],
    ['method-pack-er', 'modeling-core'],
  ]) {
    assert.throws(
      () => createPublishWorkspace('.', 'unused', { artifacts: {} }, {}, names),
      assert.AssertionError,
    );
  }
});
