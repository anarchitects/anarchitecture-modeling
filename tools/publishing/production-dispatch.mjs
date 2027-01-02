import {
  workbenchFirst,
  workbenchArtifact,
  inspectWorkbench,
} from './workbench-first.mjs';
import { workbenchNext, inspectWorkbenchNext } from './workbench-next.mjs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import config from './config.json' with { type: 'json' };
import {
  checkProductionReview,
  productionRecords,
  productionSource,
} from './check-production-review.mjs';
import { verifyReleaseEnvironment } from './release-environment.mjs';
import {
  cargoArtifact,
  cargoFirst,
  cargoNext,
  selectedCrates,
  cargoNames,
  cargoUnits,
} from './cargo-first.mjs';
import {
  cargoProbe,
  checkBindings,
  checkOidcEnvironment,
  inspectNext,
  cargoHistoryRows,
} from './cargo-next.mjs';
import { ownerRecord } from './owner-record.mjs';
import {
  verifyNpmProvenance,
  waitForNpmProvenance,
} from './npm-provenance.mjs';
import {
  inspectCargoName,
  inspectRegistryNames,
} from './registry-readiness.mjs';
import {
  verifyPublishedCrate,
  waitForPublishedCrate,
} from './cargo-readback.mjs';

const env = process.env;
const ghOptions = {
  encoding: 'utf8',
  env: { PATH: env.PATH, GH_TOKEN: env.GH_TOKEN },
};
const directory = 'tmp/production-input';
const inspect = fileURLToPath(
  new URL('./inspect-production-archive.py', import.meta.url),
);
const id = (value) => {
  assert.match(value, /^[1-9]\d*$/);
  assert.ok(Number.isSafeInteger(Number(value)));
  return Number(value);
};
function gh(path) {
  return JSON.parse(
    execFileSync(
      'gh',
      ['api', 'repos/' + config.repository + (path ? '/' + path : '')],
      ghOptions,
    ),
  );
}
const request = (url, options) =>
  fetch(url, {
    ...options,
    redirect: 'error',
    signal: options?.signal ?? AbortSignal.timeout(30000),
  });

export function verifyProducer(run, artifact, source, permission) {
  assert.equal(run.id, permission.producerRun);
  assert.equal(run.repository.full_name, config.repository);
  assert.equal(run.head_repository.full_name, config.repository);
  assert.equal(run.path, '.github/workflows/production-candidate.yml');
  assert.equal(run.event, 'workflow_dispatch');
  assert.equal(run.head_branch, 'main');
  assert.equal(run.head_sha, source);
  assert.equal(run.status, 'completed');
  assert.equal(run.conclusion, 'success');
  assert.equal(artifact.workflow_run.id, run.id);
  assert.equal(artifact.workflow_run.head_sha, source);
  assert.equal(artifact.id, permission.artifactId);
  assert.equal(
    artifact.name,
    [workbenchFirst, workbenchNext].includes(permission.operation)
      ? workbenchArtifact
      : [cargoFirst, cargoNext].includes(permission.operation)
        ? cargoArtifact
        : 'foundation-production-candidate',
  );
  assert.equal(artifact.expired, false);
  assert.ok(
    Date.parse(artifact.expires_at) > Date.now(),
    'Artifact retention expired',
  );
}

export function verifyProbe(comment, main, runId) {
  const record = ownerRecord(comment, 250, 'foundation-cargo-auth-check');
  assert.equal(record.operation, cargoProbe);
  assert.equal(record.sourceSha, main);
  assert.equal(record.authentication, 'oidc');
  checkBindings(record.bindings);
  if (runId !== undefined)
    assert.equal(
      record.runId,
      runId,
      'Bind authentication check to the protected run',
    );
}

function dispatch(protectedStep = false) {
  assert.equal(config.enabled, true);
  assert.equal(config.license.status, 'accepted');
  assert.equal(env.GITHUB_ACTIONS, 'true');
  assert.equal(env.GITHUB_EVENT_NAME, 'workflow_dispatch');
  assert.equal(env.GITHUB_ACTOR_ID, String(config.ownerId));
  assert.equal(env.GITHUB_ACTOR, config.owner);
  assert.equal(env.GITHUB_RUN_ATTEMPT, '1', 'Recovery needs a fresh dispatch');
  assert.equal(env.GITHUB_REPOSITORY, config.repository);
  assert.equal(
    env.GITHUB_WORKFLOW_REF,
    config.repository + '/.github/workflows/publish.yml@refs/heads/main',
  );
  assert.equal(env.GITHUB_REF, 'refs/heads/main');
  const controllerCommit = gh('commits/main');
  const main = controllerCommit.sha;
  assert.equal(main, env.GITHUB_SHA);
  const authorization = gh('issues/comments/' + id(env.AUTHORIZATION_COMMENT));
  const target =
    env.OPERATION !== cargoProbe && env.COORDINATE.startsWith('@anarchitects/')
      ? 'npm-release'
      : 'cargo-release';
  const base = 'environments/' + target;
  const policies = gh(base + '/deployment-branch-policies');
  assert.equal(policies.total_count, policies.branch_policies.length);
  verifyReleaseEnvironment(gh(base), policies.branch_policies, config.ownerId);
  if ([cargoProbe, cargoNext, workbenchNext].includes(env.OPERATION)) {
    assert.equal(env.AUTHENTICATION, 'oidc');
    if (protectedStep) checkOidcEnvironment(env);
    if (env.OPERATION === cargoProbe) {
      verifyProbe(
        authorization,
        main,
        protectedStep ? id(env.GITHUB_RUN_ID) : undefined,
      );
      return;
    }
  }
  if (env.OPERATION === workbenchFirst)
    assert.equal(env.AUTHENTICATION, 'bootstrap');
  const readiness = gh('issues/comments/' + id(env.READINESS_COMMENT));
  const { permission, review } = productionRecords(
    env.OPERATION,
    readiness,
    authorization,
  );
  const producerRun = id(env.CANDIDATE_RUN);
  const artifactId = id(env.CANDIDATE_ARTIFACT);
  assert.equal(permission.producerRun, producerRun);
  assert.equal(permission.artifactId, artifactId);
  assert.equal(review.producerRun, producerRun);
  assert.equal(review.artifactId, artifactId);
  const sourceSha = productionSource(
    main,
    controllerCommit,
    permission,
    authorization,
  );
  assert.equal(review.sourceSha, sourceSha);
  assert.equal(review.ledgerSha256, permission.ledgerSha256);
  assert.equal(permission.readinessCommentId, readiness.id);
  assert.equal(permission.coordinate, env.COORDINATE);
  if (env.OPERATION === 'production')
    assert.deepEqual(permission.authentication, {
      cargo: 'bootstrap',
      npm: 'oidc',
    });
  verifyProducer(
    gh('actions/runs/' + producerRun),
    gh('actions/artifacts/' + artifactId),
    sourceSha,
    permission,
  );
  return {
    main,
    controllerCommit,
    authorization,
    readiness,
    permission,
    review,
  };
}

// Existing coordinates must form a verified prefix. Each dispatch selects at most
// the next missing coordinate. An ambiguous attempt needs a new, run-bound decision.
export function planCoordinate(names, present, permission) {
  const index = names.indexOf(permission.coordinate);
  assert.ok(index >= 0);
  const missing = present.indexOf(false);
  const prefix = missing === -1 ? present.length : missing;
  assert.deepEqual(
    present,
    names.map((_, i) => i < prefix),
    'Registry dependency order differs',
  );
  assert.deepEqual(
    permission.remaining,
    names.slice(prefix),
    'Authorized missing set differs',
  );
  if (prefix === names.length) return false;
  assert.equal(index, prefix, 'Select the first missing coordinate');
  return true;
}

export function cargoBody(metadata, bytes) {
  const json = Buffer.from(JSON.stringify(metadata));
  const length = (n) => {
    const b = Buffer.alloc(4);
    b.writeUInt32LE(n);
    return b;
  };
  return Buffer.concat([
    length(json.length),
    json,
    length(bytes.length),
    bytes,
  ]);
}

function releaseTags() {
  const tags = JSON.parse(
    execFileSync(
      'gh',
      [
        'api',
        '--paginate',
        '--slurp',
        'repos/' + config.repository + '/tags?per_page=100',
      ],
      ghOptions,
    ),
  ).flat();
  const repo = gh('');
  assert.equal(repo.private, false);
  return tags;
}

export async function inspectDestinations(
  {
    tags,
    entries,
    manifests,
    files,
    projectsVersionData,
    sourceSha,
    controllerSha,
    review,
    operation = 'production',
  },
  request,
) {
  if (operation === workbenchNext)
    return inspectWorkbenchNext(
      { tags, entries, manifests, files, sourceSha, controllerSha },
      request,
    );
  if (operation === workbenchFirst)
    return inspectWorkbench(
      { tags, entries, manifests, files, sourceSha },
      request,
    );
  if (operation === cargoNext)
    return inspectNext(
      { entries, projectsVersionData, tags, sourceSha },
      request,
    );
  const histories = {},
    artifacts = {},
    present = [];
  const registry = new Map();
  const branded = operation === cargoFirst;
  if (branded)
    assert.deepEqual(
      entries.map((entry) => entry.name),
      cargoNames,
    );
  for (const [i, entry] of entries.entries()) {
    const npm = i >= 2;
    const name = entry.name.replace('@anarchitects/', '');
    const project = branded
      ? cargoUnits[i].project
      : npm
        ? name
        : name + '-rust';
    const prefix = branded ? cargoUnits[i].tagPrefix : project + '@';
    assert.equal(
      projectsVersionData[project]?.newVersion,
      entry.version,
      'Nx version does not match the archive',
    );
    assert.equal(
      review.otherChannelsReviewed?.[project],
      true,
      'Prior channels must be reviewed',
    );
    const tag = tags.find((t) => t.name === prefix + entry.version);
    assert.equal(
      tag?.commit.sha,
      sourceSha,
      'Release tag must identify the reviewed source',
    );
    if (!registry.has(name))
      registry.set(
        name,
        branded
          ? { cargo: await inspectCargoName(name, request) }
          : await inspectRegistryNames(name, request),
      );
    const state = registry.get(name);
    const history = entry.history;
    assert.ok(Array.isArray(history) && !history.includes(entry.version));
    const priorTags = tags
      .filter((t) => t.name.startsWith(prefix) && t.name !== tag.name)
      .map((t) => t.name.slice(prefix.length));
    assert.ok(
      priorTags.every((v) => history.includes(v)),
      'Unreviewed prior release tag',
    );
    if (!npm) {
      assert.deepEqual(history, []);
      assert.equal(entry.version, '0.0.1', 'First Cargo distribution');
      const [exact, alias] = state.cargo;
      if (exact.api === 404) {
        assert.ok(
          state.cargo.every((o) => o.api === 404 && o.index === 404),
          'Cargo name/index disagreement',
        );
        present.push(false);
      } else {
        assert.equal(exact.listedName, name);
        assert.equal(exact.index, 200);
        assert.ok(alias.listedName === null || alias.listedName === name);
        assert.deepEqual(
          exact.versions,
          [[entry.version, config.owner]],
          'Unexpected crate version or publisher',
        );
        await verifyPublishedCrate(
          { ...entry, coreVersion: i === 1 ? entries[0].version : undefined },
          request,
        );
        present.push(true);
      }
    } else {
      const exists = state.npm.versions.includes(entry.version);
      assert.deepEqual(
        state.npm.versions.filter((v) => v !== entry.version).sort(),
        history,
        'npm history changed',
      );
      assert.deepEqual(
        state.npm.tags,
        {
          ...entry.priorDistTags,
          ...(exists ? { latest: entry.version } : {}),
        },
        'npm channels changed',
      );
      assert.ok(history.includes(entry.priorDistTags.latest));
      assert.equal(
        projectsVersionData[project].currentVersion,
        entry.priorDistTags.latest,
      );
      assert.ok(state.npm.maintainers.includes(config.owner));
      artifacts[name] = {
        file: files[i],
        sha256: entry.sha256,
        integrity: entry.integrity,
        artifactVersion: entry.version,
        manifest: manifests[i],
      };
      histories[name] = history;
      if (exists) {
        const { verifyPublishedArtifact } = await import('./registry.mjs');
        await verifyPublishedArtifact(name, artifacts[name], request);
        await verifyNpmProvenance(entry, controllerSha, request);
      }
      present.push(exists);
    }
  }
  return { histories, artifacts, present };
}

async function validateNpmVersions({
  artifacts,
  histories,
  sourceSha,
  readiness,
  authorization,
  projectsVersionData,
  permission,
  review,
}) {
  const { validateCandidate } = await import('../release/policy.mjs');
  const names = Object.keys(artifacts);
  const history = Object.fromEntries(
    names.map((name) => [
      name,
      {
        sourceSha,
        versions: histories[name],
        checkedAt: new Date().toISOString(),
        registryChecked: true,
        tagsChecked: true,
        otherChannelsReviewed: true,
        reference: readiness.html_url,
      },
    ]),
  );
  const versioned = Object.fromEntries(
    names.map((name) => [name, projectsVersionData[name]]),
  );
  const versions = Object.fromEntries(
    names.map((name) => [name, artifacts[name].artifactVersion]),
  );
  validateCandidate({
    sourceSha,
    projectsVersionData: versioned,
    history,
    impacts: review.impacts,
    authorization: {
      owner: config.owner,
      reference: authorization.html_url,
      sourceSha,
      versions,
      stabilizations: permission.stabilizations,
      artifactHashes: Object.fromEntries(
        names.map((name) => [name, artifacts[name].sha256]),
      ),
    },
    artifacts: Object.fromEntries(
      names.map((name) => [
        name,
        {
          ...artifacts[name],
          manifestVersion: artifacts[name].manifest.version,
          tag: name + '@' + versions[name],
        },
      ]),
    ),
  });
}

// A failed read leaves the original attempt on disk for reconciliation.
export async function publishNpmOnce(
  { entry, receipt, record, uploadAndVerifyArchive },
  options,
) {
  record('upload-started');
  await uploadAndVerifyArchive();
  const invocation = await waitForNpmProvenance(
    entry,
    receipt.controllerSha,
    options,
  );
  assert.equal(
    invocation,
    `https://github.com/${config.repository}/actions/runs/${receipt.run}/attempts/1`,
    'npm provenance identifies a different publishing run',
  );
  receipt.provenanceRun = invocation;
  record('available-verified');
}

async function execute(context, mode) {
  const { main, authorization, readiness, permission, review } = context;
  const next = env.OPERATION === cargoNext;
  const branded = env.OPERATION === cargoFirst || next;
  const workbench = [workbenchFirst, workbenchNext].includes(env.OPERATION);
  const cargoOidc =
    next ||
    (env.OPERATION === workbenchNext && !env.COORDINATE.startsWith('@'));
  if (mode === 'transfer' || mode === 'authorize')
    assert.equal(
      permission.runId,
      id(env.GITHUB_RUN_ID),
      'Bind execution to this dispatch',
    );
  const ledgerBytes = readFileSync(join(directory, 'ledger.json'));
  const check = checkProductionReview({
    operation: env.OPERATION,
    ledgerBytes,
    main,
    controllerCommit: context.controllerCommit,
    readiness,
    approval: authorization,
    readArchive: (file) => readFileSync(join(directory, file)),
  });
  const { archives: entries, projectsVersionData } = JSON.parse(ledgerBytes);
  const manifests = entries.map((entry, i) =>
    JSON.parse(
      execFileSync(
        'python3',
        ['-I', inspect, join(directory, check.archives[i])],
        {
          input: JSON.stringify([entry, entries[i < 2 ? 0 : 2]]),
          env: { PATH: env.PATH },
          encoding: 'utf8',
        },
      ),
    ),
  );
  const selected = entries.findIndex((e) => e.name === permission.coordinate);
  assert.ok(selected >= 0);
  const { histories, artifacts, present } = await inspectDestinations(
    {
      operation: env.OPERATION,
      tags: releaseTags(),
      entries,
      manifests,
      files: check.archives,
      projectsVersionData,
      sourceSha: check.sourceSha,
      controllerSha: main,
      review,
    },
    request,
  );
  const publish = planCoordinate(
    next ? selectedCrates(projectsVersionData) : entries.map((e) => e.name),
    present,
    permission,
  );
  const entry = entries[selected];
  const isCargo = entry.registry === 'https://crates.io';
  const receipt = {
    sourceSha: check.sourceSha,
    controllerSha: main,
    recoveryOfRun: permission.recoveryOfRun,
    ledgerSha256: check.ledgerSha256,
    actor: config.owner,
    run: id(env.GITHUB_RUN_ID),
    authorization: authorization.html_url,
    readiness: readiness.html_url,
    producerRun: permission.producerRun,
    artifactId: permission.artifactId,
    name: entry.name,
    version: entry.version,
    registry: entry.registry,
    channel: entry.channel,
    sha256: entry.sha256,
    payloads: entry.payloads,
    ...(workbench && {
      operation: env.OPERATION,
      authentication: env.AUTHENTICATION,
      tag: entry.tag,
      project: entry.project,
    }),
    ...(branded && {
      operation: env.OPERATION,
      ...(next && { authentication: 'oidc', selected: permission.selected }),
      project: entry.project,
      tag: entry.tag,
      ...(selected === 1 && {
        core: {
          name: entries[0].name,
          version: entries[0].version,
          sha256: entries[0].sha256,
        },
      }),
    }),
  };
  function record(status) {
    writeFileSync(
      'tmp/production-receipt.json',
      JSON.stringify(
        { ...receipt, status, at: new Date().toISOString() },
        null,
        2,
      ) + '\n',
    );
  }
  if (!workbench && !branded && (mode === 'inspect' || selected >= 2)) {
    await validateNpmVersions({
      artifacts,
      histories,
      sourceSha: check.sourceSha,
      readiness,
      authorization,
      projectsVersionData,
      permission,
      review,
    });
  }
  if (mode === 'inspect') {
    if (branded || (workbench && isCargo)) return;
    const { createPublishWorkspace } = await import('./nx-publish.mjs');
    createPublishWorkspace(
      directory,
      'tmp/production-repack',
      { artifacts },
      histories,
      Object.keys(artifacts),
    );
    return;
  }
  assert.equal(
    check.ledgerSha256,
    env.INSPECTED_LEDGER,
    'Credential-free intake checked a different ledger',
  );
  if (mode === 'authorize') {
    assert.ok(cargoOidc);
    if (!publish) record('all-coordinates-verified');
    return publish;
  }
  if (!publish) {
    record('all-coordinates-verified');
    return;
  }
  if (isCargo) {
    if (!cargoOidc) {
      assert.ok(
        !env.ACTIONS_ID_TOKEN_REQUEST_URL && !env.NODE_AUTH_TOKEN,
        'Unexpected npm credentials',
      );
      assert.ok(env.CARGO_REGISTRY_TOKEN, 'First-publish credential required');
    }
    const bytes = readFileSync(join(directory, check.archives[selected]));
    assert.deepEqual(
      dispatch(true),
      context,
      'Release authority changed during verification',
    );
    await transferCargo(
      {
        entry,
        manifest: manifests[selected],
        bytes,
        coreVersion: selected === 1 ? entries[0].version : undefined,
        token: cargoOidc ? env.CARGO_OIDC_TOKEN : env.CARGO_REGISTRY_TOKEN,
        record,
        trustedRun: cargoOidc ? receipt : undefined,
      },
      request,
    );
  } else {
    assert.ok(!branded, 'Cargo-only dispatch');
    assert.ok(
      env.ACTIONS_ID_TOKEN_REQUEST_URL &&
        (env.OPERATION === workbenchFirst
          ? !!env.NODE_AUTH_TOKEN
          : !env.NODE_AUTH_TOKEN) &&
        !env.CARGO_REGISTRY_TOKEN,
      'Expected the authorized npm authentication mode',
    );
    const { createPublishWorkspace, runNxPublication } = await import(
      './nx-publish.mjs'
    );
    const { publicationGate } = await import('./nx-publish-gate.mjs');
    const name = entry.name.slice('@anarchitects/'.length);
    const report = { artifacts };
    const workspace = createPublishWorkspace(
      directory,
      'tmp/production-nx',
      report,
      histories,
      [name],
    );
    assert.deepEqual(
      dispatch(),
      context,
      'Release authority changed during verification',
    );
    await publishNpmOnce(
      {
        entry,
        receipt,
        record,
        async uploadAndVerifyArchive() {
          runNxPublication(workspace);
          await publicationGate(
            { directory, report, histories, publishNames: [name] },
            'after',
            name,
            request,
          );
          const { verifyPublishedArtifact } = await import('./registry.mjs');
          await verifyPublishedArtifact(name, artifacts[name], request);
        },
      },
      { request },
    );
  }
}

export async function transferCargo(
  { entry, manifest, bytes, coreVersion, token, record, trustedRun },
  request,
) {
  assert.ok(token?.trim(), 'Missing Cargo authorization');
  assert.equal(
    createHash('sha256').update(bytes).digest('hex'),
    entry.sha256,
    'Changed archive',
  );
  record('upload-started');
  try {
    const response = await request('https://crates.io/api/v1/crates/new', {
      method: 'PUT',
      headers: {
        Authorization: token,
        'Content-Type': 'application/octet-stream',
        Accept: 'application/json',
        'User-Agent':
          'Modeling Foundation (github.com/anarchitects/anarchitecture-modeling)',
      },
      body: cargoBody(manifest, bytes),
    });
    assert.ok(
      response.ok && !(await response.json()).errors,
      'Cargo upload unconfirmed; reconcile before retry',
    );
  } catch {
    // Network errors and untrusted response bodies must not echo credentials.
    throw new Error('Cargo upload unconfirmed. Reconcile before retry.');
  }
  await waitForPublishedCrate(
    {
      ...entry,
      coreVersion,
    },
    request,
  );
  if (trustedRun) {
    const rows = await cargoHistoryRows(entry.name, request);
    const version = rows.find((v) => v.num === entry.version);
    assert.equal(
      version?.trustpub_data?.run_id,
      String(trustedRun.run),
      'Publishing run differs',
    );
    assert.equal(
      version.trustpub_data.sha,
      trustedRun.sourceSha,
      'Publishing source differs',
    );
  }
  record('available-verified');
}

if (import.meta.main) {
  const mode = process.argv[2];
  assert.ok(['intake', 'inspect', 'authorize', 'transfer'].includes(mode));
  const context = dispatch(mode === 'authorize' || mode === 'transfer');
  if (env.OPERATION === cargoProbe) {
    assert.ok(
      ['intake', 'authorize'].includes(mode),
      'Authentication check cannot publish',
    );
  } else if (mode !== 'intake') {
    const publish = await execute(context, mode);
    if (mode === 'authorize')
      appendFileSync(env.GITHUB_OUTPUT, 'publish=' + publish + '\n');
  }
}
