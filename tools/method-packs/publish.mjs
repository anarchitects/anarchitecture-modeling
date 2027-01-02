// One established, owner-approved Method Pack per protected deployment.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import config from '../publishing/config.json' with { type: 'json' };
import { ownerRecord } from '../publishing/owner-record.mjs';
import { verifyReleaseEnvironment } from '../publishing/release-environment.mjs';
import {
  createPublishWorkspace,
  runNxPublication,
} from '../publishing/nx-publish.mjs';
import { waitForPublishedArtifact } from '../publishing/registry.mjs';
import { waitForNpmProvenance } from '../publishing/npm-provenance.mjs';
import { checkHistory, inventory } from './distribute.mjs';

const workflow = '.github/workflows/method-pack-publish.yml';
const id = (value) => {
  assert.match(value, /^[1-9]\d*$/);
  assert.ok(Number.isSafeInteger(Number(value)));
  return Number(value);
};

export function checkDispatch(env, mode) {
  assert.ok(['inspect', 'publish'].includes(mode));
  assert.equal(config.enabled, true);
  assert.equal(config.license.status, 'accepted');
  assert.equal(env.GITHUB_REPOSITORY, config.repository);
  assert.equal(env.GITHUB_ACTOR, config.owner);
  assert.equal(env.GITHUB_ACTOR_ID, String(config.ownerId));
  assert.equal(env.GITHUB_RUN_ATTEMPT, '1');
  assert.equal(env.GITHUB_EVENT_NAME, 'workflow_dispatch');
  assert.equal(env.GITHUB_REF, 'refs/heads/main');
  assert.equal(
    env.GITHUB_WORKFLOW_REF,
    config.repository + '/' + workflow + '@refs/heads/main',
  );
  assert.ok(!env.NPM_TOKEN && !env.NODE_AUTH_TOKEN && !env.NPM_BOOTSTRAP_TOKEN);
  if (mode === 'publish')
    assert.ok(
      env.ACTIONS_ID_TOKEN_REQUEST_URL && env.ACTIONS_ID_TOKEN_REQUEST_TOKEN,
    );
  return {
    source: env.GITHUB_SHA,
    producerRun: id(env.CANDIDATE_RUN),
    artifactId: id(env.CANDIDATE_ARTIFACT),
    issue: id(env.RELEASE_ISSUE),
    commentId: id(env.AUTHORIZATION_COMMENT),
  };
}

export function checkPack(
  { data, review },
  dispatch,
  { run, artifact, comment, release, refs, registry },
) {
  const { source, producerRun, artifactId, issue, commentId } = dispatch;
  assert.equal(review.sourceSha, source);
  assert.ok(review.npm);
  assert.equal(run.id, producerRun);
  assert.equal(run.repository.full_name, config.repository);
  assert.equal(run.head_repository.full_name, config.repository);
  assert.equal(run.path, '.github/workflows/method-pack-candidate.yml');
  assert.equal(run.event, 'workflow_dispatch');
  assert.equal(run.head_branch, 'main');
  assert.equal(run.head_sha, source);
  assert.equal(run.status, 'completed');
  assert.equal(run.conclusion, 'success');
  assert.equal(artifact.id, artifactId);
  assert.equal(artifact.workflow_run.id, producerRun);
  assert.equal(artifact.workflow_run.head_sha, source);
  assert.equal(artifact.name, 'method-pack-candidate');
  assert.equal(artifact.expired, false);
  assert.ok(Date.parse(artifact.expires_at) > Date.now());
  assert.equal(comment.id, commentId);
  assert.deepEqual(ownerRecord(comment, issue, 'method-pack-npm'), {
    ...review,
    authentication: 'oidc',
    producerRun,
    artifactId,
  });
  const { id: name, version } = data.artifact;
  const prefix = 'refs/tags/' + name + '@';
  const tag = refs.find((r) => r.ref === 'refs/tags/' + data.tag);
  assert.deepEqual([tag?.object.type, tag?.object.sha], ['commit', source]);
  assert.equal(release.tag_name, data.tag);
  assert.equal(release.draft, false);
  assert.equal(release.prerelease, false);
  const zip = release.assets.find((a) => a.name === data.zip.file);
  assert.equal(zip?.digest, 'sha256:' + review.hashes[data.zip.file]);
  assert.equal(registry.name, data.npm.name);
  const versions = Object.keys(registry.versions).sort();
  assert.ok(
    versions.length && !versions.includes(version),
    'Existing package and unused version required',
  );
  assert.equal(registry['dist-tags'].latest, data.nx.currentVersion);
  const prior = refs
    .filter((r) => r !== tag)
    .map((r) => r.ref.slice(prefix.length))
    .sort();
  assert.deepEqual(
    versions.filter((v) => v !== '0.0.0-stage'),
    prior,
  );
  checkHistory({ data, review }, comment, versions);
  return versions;
}

export function workspaceInput(directory, { data, review }, versions) {
  const { id: name, version } = data.artifact;
  const { file, integrity } = data.npm;
  const manifest = JSON.parse(
    execFileSync('tar', [
      '-xOf',
      join(directory, file),
      'package/package.json',
    ]),
  );
  assert.equal(
    manifest.repository.url,
    'git+https://github.com/' + config.repository + '.git',
  );
  assert.equal(manifest.license, 'Apache-2.0');
  for (const key of [
    'scripts',
    'dependencies',
    'optionalDependencies',
    'peerDependencies',
    'bundledDependencies',
  ])
    assert.equal(manifest[key], undefined);
  const artifact = {
    manifest,
    file,
    integrity,
    artifactVersion: version,
    sha256: review.hashes[file],
  };
  return {
    report: { artifacts: { [name]: artifact } },
    histories: { [name]: versions },
    publishNames: [name],
  };
}

async function main(mode) {
  const env = process.env;
  const dispatch = checkDispatch(env, mode);
  const { source, producerRun, artifactId, commentId } = dispatch;
  const directory = 'tmp/pack';
  const candidate = inventory(directory);
  const { data } = candidate;
  const { id: name, version } = data.artifact;
  const api = (path) =>
    JSON.parse(
      execFileSync('gh', ['api', 'repos/' + config.repository + '/' + path]),
    );
  const base = 'environments/' + config.environment;
  const policies = api(base + '/deployment-branch-policies');
  assert.equal(policies.total_count, policies.branch_policies.length);
  verifyReleaseEnvironment(api(base), policies.branch_policies, config.ownerId);
  assert.equal(api('git/ref/heads/main').object.sha, source);
  const response = await fetch(config.registry + '/@anarchitects%2f' + name, {
    redirect: 'error',
    signal: AbortSignal.timeout(30000),
  });
  assert.equal(response.status, 200);
  const versions = checkPack(candidate, dispatch, {
    run: api('actions/runs/' + producerRun),
    artifact: api('actions/artifacts/' + artifactId),
    comment: api('issues/comments/' + commentId),
    release: api('releases/tags/' + data.tag),
    refs: api('git/matching-refs/tags/' + name + '@'),
    registry: await response.json(),
  });
  const { report, histories, publishNames } = workspaceInput(
    directory,
    candidate,
    versions,
  );
  const workspace = createPublishWorkspace(
    directory,
    'tmp/pack-controller',
    report,
    histories,
    publishNames,
  );
  console.log(
    'Verified approved wrapper',
    data.tag,
    report.artifacts[name].sha256,
  );
  if (mode === 'inspect') return;
  runNxPublication(workspace);
  const published = await waitForPublishedArtifact(
    name,
    report.artifacts[name],
  );
  const invocation = await waitForNpmProvenance(
    { name: published.name, version, integrity: data.npm.integrity },
    source,
  );
  assert.equal(
    invocation,
    'https://github.com/' +
      config.repository +
      '/actions/runs/' +
      env.GITHUB_RUN_ID +
      '/attempts/1',
  );
  writeFileSync(
    join(directory, 'receipt-' + name + '.json'),
    JSON.stringify(
      {
        ...dispatch,
        tag: data.tag,
        sha256: report.artifacts[name].sha256,
        integrity: data.npm.integrity,
        invocation,
        status: 'available-verified',
      },
      null,
      2,
    ),
  );
}
if (import.meta.main) await main(process.argv[2]);
