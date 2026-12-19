import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { config } from './prepare.mjs';
import {
  authorize,
  requiredReadinessIssues,
  verifyReadinessGates,
  ownerRecord,
} from './authorization.mjs';
import { verifyPublicationArchives } from './publication-archives.mjs';
import { createPublishWorkspace, runNxPublication } from './nx-publish.mjs';
import { publicationGate } from './nx-publish-gate.mjs';
import { verifyPublishedArtifact } from './registry.mjs';

// Fail before any network request or external mutation while activation is pending.
assert.equal(config.enabled, true, 'Publication disabled until #23 activation');
assert.equal(
  process.env.GITHUB_ACTIONS,
  'true',
  'Publication requires GitHub Actions',
);
assert.equal(process.env.GITHUB_REPOSITORY, config.repository);
const [directory, authorizationId, readinessId] = process.argv.slice(2);
assert.ok(
  [authorizationId, readinessId].every((id) => /^\d+$/.test(id ?? '')),
  'Review comment IDs required',
);
const report = JSON.parse(
  readFileSync(join(directory, 'candidate.json'), 'utf8'),
);
assert.notEqual(
  report.mode,
  'snapshot',
  'Packaging snapshots cannot be published',
);
async function github(path) {
  const response = await fetch(
    `https://api.github.com/repos/${config.repository}/${path}`,
    {
      headers: {
        Authorization: `Bearer ${process.env.GH_TOKEN}`,
        Accept: 'application/vnd.github+json',
      },
    },
  );
  assert.ok(
    response.ok,
    `GitHub prerequisite unavailable: ${path} (${response.status})`,
  );
  return response.json();
}
async function pages(path, field) {
  const all = [];
  for (let page = 1; ; page++) {
    const response = await github(
      `${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`,
    );
    const items = field ? response[field] : response;
    all.push(...items);
    if (items.length < 100) return all;
  }
}
async function registryVersions(name) {
  const response = await fetch(`${config.registry}/@anarchitects%2f${name}`);
  if (response.status === 404) return [];
  assert.ok(response.ok, `Registry lookup failed (${response.status})`);
  return Object.keys((await response.json()).versions ?? {}).sort();
}
const repoResponse = await fetch(
  `https://api.github.com/repos/${config.repository}`,
  {
    headers: { Authorization: `Bearer ${process.env.GH_TOKEN}` },
  },
);
assert.ok(repoResponse.ok);
const repo = await repoResponse.json();
const authorizationComment = await github(`issues/comments/${authorizationId}`);
const readinessComment = await github(`issues/comments/${readinessId}`);
const approval = ownerRecord(
  authorizationComment,
  23,
  'foundation-release-authorization',
);
const operation = process.env.OPERATION ?? 'publish';
assert.ok(['publish', 'recover'].includes(operation));
let previewRun, priorRun;
if (operation === 'recover') {
  assert.ok(Number.isSafeInteger(approval.recovery?.priorRun));
  assert.match(process.env.CANDIDATE_RUN ?? '', /^\d+$/);
  previewRun = await github(`actions/runs/${process.env.CANDIDATE_RUN}`);
  priorRun = await github(`actions/runs/${approval.recovery.priorRun}`);
}
const environment = await github(`environments/${config.environment}`);
const branchPolicies = await pages(
  `environments/${config.environment}/deployment-branch-policies`,
  'branch_policies',
);
const workflow = await github(`actions/workflows/${config.workflow}`);
verifyReadinessGates(
  await Promise.all(
    requiredReadinessIssues.map((issue) => github(`issues/${issue}`)),
  ),
);
const tags = Object.fromEntries(
  (await pages('tags')).map((tag) => [tag.name, tag.commit.sha]),
);
const histories = {};
for (const name of Object.keys(report.artifacts))
  histories[name] = await registryVersions(name);
verifyPublicationArchives(directory, report, operation);
const mode = authorize({
  report,
  authorizationComment,
  readinessComment,
  repo,
  environment,
  branchPolicies,
  workflow,
  histories,
  tags,
  previewRun,
  priorRun,
  context: {
    event: process.env.GITHUB_EVENT_NAME,
    ref: process.env.GITHUB_REF,
    actor: process.env.GITHUB_ACTOR,
    sha: process.env.GITHUB_SHA,
    operation,
    candidateRun: process.env.CANDIDATE_RUN,
    runId: process.env.GITHUB_RUN_ID,
  },
});
if (mode === 'bootstrap')
  assert.ok(process.env.NODE_AUTH_TOKEN, 'Bootstrap credential required');
else {
  assert.ok(
    !process.env.NODE_AUTH_TOKEN,
    'OIDC must not fall back to a publishing token',
  );
  assert.ok(process.env.ACTIONS_ID_TOKEN_REQUEST_URL, 'OIDC unavailable');
}
const request = (url, options) =>
  fetch(url, {
    ...options,
    signal: options?.signal ?? AbortSignal.timeout(30000),
    redirect: 'error',
  });
const publishNames =
  operation === 'recover'
    ? approval.recovery.publish
    : Object.keys(report.artifacts);
const alreadyPublished =
  operation === 'recover' ? approval.recovery.alreadyPublished : [];
const receipts = [];
// Recovery still requires its separate exact authorization; no implicit retry.
for (const name of alreadyPublished) {
  await verifyPublishedArtifact(name, report.artifacts[name], request);
  receipts.push({
    name,
    version: report.artifacts[name].artifactVersion,
    sha256: report.artifacts[name].sha256,
    status: 'already-published-verified',
  });
}
const workspace = createPublishWorkspace(
  directory,
  join(directory, 'nx-publication'),
  report,
  histories,
  publishNames,
);
try {
  runNxPublication(workspace);
  // Dependency availability is part of Nx's task graph. Verify final leaves too.
  for (const name of publishNames)
    await publicationGate(
      { directory, report, histories, publishNames },
      'after',
      name,
      request,
    );
} catch (error) {
  console.error(
    'Publication stopped; inspect registry state and receipt before any recovery. No rollback or upload retry attempted.',
  );
  throw error;
} finally {
  for (const name of publishNames) {
    const path = join(directory, `receipt-${name}.json`);
    if (existsSync(path)) receipts.push(JSON.parse(readFileSync(path)));
  }
  writeFileSync(
    join(directory, 'publication-receipt.json'),
    JSON.stringify(receipts, null, 2) + '\n',
  );
}
