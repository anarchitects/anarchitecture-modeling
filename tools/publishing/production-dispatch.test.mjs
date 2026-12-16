import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { parse } from 'yaml';
import config from './config.json' with { type: 'json' };
import {
  inspectDestinations,
  verifyProducer,
  planCoordinate,
  cargoBody,
} from './production-dispatch.mjs';
import { verifyNpmProvenance } from './npm-provenance.mjs';
import { waitForPublishedCrate } from './cargo-readback.mjs';

const names = [
  'modeling-core',
  'modeling-metamodel',
  '@anarchitects/modeling-core',
  '@anarchitects/modeling-metamodel',
];
const source = '1'.repeat(40);
const repo = { full_name: config.repository };

test('candidate summary waits for artifact visibility and requires an expiry', () => {
  const workflow = parse(
    readFileSync('.github/workflows/production-candidate.yml', 'utf8'),
  );
  const step = workflow.jobs.retain.steps.find((s) => s.env?.ARTIFACT_ID);
  const run = (lookup) =>
    spawnSync(
      'bash',
      [
        '-e',
        '-c',
        `GITHUB_STEP_SUMMARY=$(mktemp)
         trap 'cat "$GITHUB_STEP_SUMMARY"; rm -f "$GITHUB_STEP_SUMMARY"' EXIT
         attempt=0
         sleep() { attempt=$((attempt + 1)); }
         gh() {
           [[ "$1" == api && "$2" == repos/owner/repo/actions/artifacts/42 ]] || return 1
           ${lookup}
         }
         sha256sum() { echo "abc  $1"; }
         ${step.run}`,
      ],
      {
        encoding: 'utf8',
        timeout: 5000,
        env: {
          PATH: process.env.PATH,
          GITHUB_REPOSITORY: 'owner/repo',
          ARTIFACT_ID: '42',
        },
      },
    );
  const retry = run(`
    if [[ $attempt == 1 ]]; then echo 'Not Found'; return 1; fi
    if [[ $attempt == 2 ]]; then return 0; fi
    echo '2026-12-23T06:09:42Z'
  `);
  assert.equal(retry.status, 0, retry.stderr);
  assert.match(retry.stdout, /Artifact 42/);
  assert.match(retry.stdout, /Artifact expires 2026-12-23T06:09:42Z/);
  for (const failure of ['echo "Not Found"; return 1', 'return 0']) {
    const result = run(failure);
    assert.equal(result.status, 1);
    assert.match(result.stdout, /Could not confirm expiry/);
    assert.doesNotMatch(result.stdout, /Ledger SHA-256/);
  }
});

test('accepts only the retained artifact of the reviewed successful main producer', () => {
  const permission = { producerRun: 21, artifactId: 42 };
  const run = {
    id: 21,
    repository: repo,
    head_repository: repo,
    head_branch: 'main',
    head_sha: source,
    path: '.github/workflows/production-candidate.yml',
    event: 'workflow_dispatch',
    status: 'completed',
    conclusion: 'success',
  };
  const artifact = {
    id: 42,
    name: 'foundation-production-candidate',
    workflow_run: { id: 21, head_sha: source },
    expired: false,
    expires_at: new Date(Date.now() + 3600000).toISOString(),
  };
  verifyProducer(run, artifact, source, permission);
  for (const delta of [
    { head_repository: { full_name: 'other' } },
    { path: '.github/workflows/ci.yml' },
    { head_sha: '2'.repeat(40) },
    { event: 'pull_request' },
    { conclusion: 'failure' },
  ])
    assert.throws(() =>
      verifyProducer({ ...run, ...delta }, artifact, source, permission),
    );
  for (const delta of [
    { expired: true },
    { expires_at: '2000-01-01' },
    { id: 91 },
    { workflow_run: { id: 23, head_sha: source } },
  ])
    assert.throws(() =>
      verifyProducer(run, { ...artifact, ...delta }, source, permission),
    );
});

test('each transfer selects the next missing coordinate and a complete retry is read-only', () => {
  for (let i = 0; i < names.length; i++) {
    const state = names.map((_, j) => j < i);
    const permission = { coordinate: names[i], remaining: names.slice(i) };
    assert.equal(planCoordinate(names, state, permission), true);
    assert.throws(() =>
      planCoordinate(names, state, {
        ...permission,
        coordinate: names[(i + 1) % 4],
      }),
    );
    assert.throws(() =>
      planCoordinate(names, state, { ...permission, remaining: [] }),
    );
  }
  assert.equal(
    planCoordinate(
      names,
      names.map(() => true),
      { coordinate: names[3], remaining: [] },
    ),
    false,
  );
  assert.throws(() =>
    planCoordinate(names, [false, true, false, false], {
      coordinate: names[0],
      remaining: names,
    }),
  );
});

test('Cargo upload frames metadata and the exact binary archive in little endian', () => {
  const bytes = Buffer.from([255, 0, 17, 128]);
  const metadata = {
    name: names[0],
    vers: '0.0.1',
    description: 'UTF-8 • Rust',
  };
  const body = cargoBody(metadata, bytes);
  const end = 4 + body.readUInt32LE(0);
  assert.deepEqual(JSON.parse(body.subarray(4, end)), metadata);
  assert.equal(body.readUInt32LE(end), bytes.length);
  assert.deepEqual(body.subarray(end + 4), bytes);
});

test('transient Cargo visibility retries only GETs; conflicts never trigger another request', async () => {
  let t = 0,
    reads = 0;
  const entry = { name: names[0], version: '0.0.1', sha256: '0'.repeat(64) };
  await assert.rejects(
    waitForPublishedCrate(
      entry,
      async (_url, opts) => {
        assert.equal(opts.method, undefined);
        reads++;
        return new Response(null, { status: 404 });
      },
      {
        timeoutMs: 10,
        intervalMs: 5,
        pause: async (ms) => {
          t += ms;
        },
        now: () => t,
      },
    ),
    /timed out/,
  );
  assert.equal(reads, 2);
  await assert.rejects(
    waitForPublishedCrate(entry, async () =>
      Response.json({
        name: entry.name,
        vers: entry.version,
        cksum: '1'.repeat(64),
        yanked: false,
      }),
    ),
    /checksum differs/,
  );
});

test('the verified npm statement must name the exact source, workflow and tarball', async () => {
  const repoURL = 'https://github.com/' + config.repository;
  const ref = 'refs/heads/main';
  const path = '.github/workflows/publish.yml';
  const digest = 'ab'.repeat(64);
  const type = 'https://slsa.dev/provenance/v1';
  const statement = {
    subject: [
      {
        name: 'pkg:npm/%40anarchitects/modeling-core@0.0.5',
        digest: { sha512: digest },
      },
    ],
    predicateType: type,
    predicate: {
      buildDefinition: {
        externalParameters: { workflow: { repository: repoURL, ref, path } },
        resolvedDependencies: [
          { uri: 'git+' + repoURL + '@' + ref, digest: { gitCommit: source } },
        ],
      },
      runDetails: { metadata: { invocationId: 'expected' } },
    },
  };
  const entry = {
    name: names[2],
    version: '0.0.5',
    integrity: 'sha512-' + Buffer.from(digest, 'hex').toString('base64'),
  };
  const request = async () =>
    Response.json({
      attestations: [
        {
          predicateType: type,
          bundle: {
            dsseEnvelope: {
              payload: Buffer.from(JSON.stringify(statement)).toString(
                'base64',
              ),
            },
          },
        },
      ],
    });
  const verify = async (_bundle, policy) =>
    assert.deepEqual(policy, {
      certificateIssuer: 'https://token.actions.githubusercontent.com',
      certificateIdentityURI: repoURL + '/' + path + '@' + ref,
    });
  assert.equal(
    await verifyNpmProvenance(entry, source, request, verify),
    'expected',
  );
  await assert.rejects(
    verifyNpmProvenance(entry, source, request, async () => {
      throw new Error('invalid signature');
    }),
    /invalid signature/,
  );
  await assert.rejects(
    verifyNpmProvenance(entry, 'f'.repeat(40), request, verify),
  );
  await assert.rejects(
    verifyNpmProvenance(
      { ...entry, version: '0.0.6' },
      source,
      request,
      verify,
    ),
  );
});

test('workflow isolates candidate inspection, Cargo bootstrap and npm OIDC', () => {
  const workflow = parse(readFileSync('.github/workflows/publish.yml', 'utf8'));
  const intake = workflow.jobs['production-intake'];
  const cargo = workflow.jobs['cargo-bootstrap'];
  assert.equal(intake.environment, undefined);
  assert.equal(intake.permissions['id-token'], undefined);
  assert.ok(
    intake.steps.some((s) =>
      s.run?.includes('production-dispatch.mjs inspect'),
    ),
  );
  assert.equal(cargo.environment, 'cargo-release');
  assert.equal(cargo.needs, 'production-intake');
  assert.equal(cargo.permissions['id-token'], undefined);
  assert.deepEqual(
    cargo.steps
      .filter((s) => JSON.stringify(s).includes('CARGO_BOOTSTRAP_TOKEN'))
      .map((s) => s.run),
    ['node tools/publishing/production-dispatch.mjs transfer'],
  );
  assert.ok(
    cargo.steps.every(
      (s) => !/(install|cargo publish|cargo build)/.test(s.run ?? ''),
    ),
  );
  assert.equal(workflow.jobs.publish.environment, 'npm-release');
  assert.equal(workflow.jobs.publish.permissions['id-token'], 'write');
  assert.ok(
    !JSON.stringify(workflow.jobs.publish).includes('CARGO_BOOTSTRAP_TOKEN'),
  );
  for (const job of [intake, cargo, workflow.jobs.publish]) {
    assert.ok(
      job.steps.some(
        (s) =>
          s.with?.['artifact-ids'] === '${{ inputs.candidate_artifact }}' &&
          s.with?.path === 'tmp/production-input',
      ),
    );
  }
});

test('archive inspection checks real tar contents, payloads and exact dependencies', () => {
  execFileSync(
    'python3',
    ['-B', 'tools/publishing/test-production-archive.py'],
    { stdio: 'pipe' },
  );
});

test('metamodel intake verifies existing core from one identified metadata request and the tagged bytes', async () => {
  const bytes = Buffer.from('published core');
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const version = '0.0.1';
  const name = names[0];
  const project = name + '-rust';
  const tag = { name: project + '@' + version, commit: { sha: source } };
  const input = {
    entries: [{ name, version, sha256, history: [] }],
    projectsVersionData: { [project]: { newVersion: version } },
    tags: [tag],
    sourceSha: source,
    controllerSha: '2'.repeat(40),
    review: { otherChannelsReviewed: { [project]: true } },
  };
  const run = async (publisher, archive = bytes) => {
    let calls = 0;
    const result = await inspectDestinations(input, async (url, opts) => {
      assert.equal(opts.headers?.Authorization, undefined);
      assert.equal(opts.method, undefined);
      if (url === 'https://crates.io/api/v1/crates/modeling-core') {
        assert.equal(++calls, 1);
        assert.match(
          opts.headers['User-Agent'],
          /github.com\/anarchitects\/anarchitecture-modeling/,
        );
        return Response.json({
          crate: { name },
          versions: [{ num: version, published_by: { login: publisher } }],
        });
      }
      if (url.endsWith('modeling_core'))
        return new Response(null, { status: 404 });
      if (url === 'https://index.crates.io/mo/de/modeling-core')
        return Response.json({
          name,
          vers: version,
          cksum: sha256,
          yanked: false,
          deps: [],
        });
      if (
        url ===
        'https://static.crates.io/crates/modeling-core/modeling-core-0.0.1.crate'
      )
        return new Response(archive);
      assert.equal(
        url,
        'https://registry.npmjs.org/@anarchitects%2fmodeling-core',
      );
      return Response.json({
        name: names[2],
        'dist-tags': { latest: '0.0.4' },
        maintainers: [],
        versions: { '0.0.4': { name: names[2], version: '0.0.4', dist: {} } },
      });
    });
    assert.equal(calls, 1);
    assert.deepEqual(result.present, [true]);
  };
  await run(config.owner);
  await assert.rejects(run('other'), /version or publisher/);
  await assert.rejects(
    run(config.owner, Buffer.from('different')),
    /digest differs/,
  );
  tag.commit.sha = input.controllerSha;
  await assert.rejects(run(config.owner), /Release tag/);
});
