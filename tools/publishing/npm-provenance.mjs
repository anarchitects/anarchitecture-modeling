import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import config from './config.json' with { type: 'json' };
import { registryResponse, waitForRegistryRead } from './registry.mjs';

// Verify with the Sigstore verifier shipped in the publisher's installed npm CLI.
function verifySignature(bundle, policy) {
  const cli = realpathSync(
    execFileSync('which', ['npm'], { encoding: 'utf8' }).trim(),
  );
  return createRequire(cli)('sigstore').verify(bundle, policy);
}

async function readAttestations(entry, request) {
  const url =
    config.registry +
    '/-/npm/v1/attestations/' +
    entry.name.replace('/', '%2f') +
    '@' +
    entry.version;
  const response = await registryResponse(url, request);
  assert.equal(response.status, 200, 'npm provenance unavailable');
  return response.json();
}

// Inspection of an existing coordinate must still fail on the first missing read.
export async function verifyNpmProvenance(
  entry,
  source,
  request = fetch,
  verify = verifySignature,
) {
  const document = await readAttestations(entry, (url, options) =>
    request(url, { ...options, signal: AbortSignal.timeout(30000) }),
  );
  return verifyStatement(entry, source, document, verify);
}

export async function waitForNpmProvenance(
  entry,
  source,
  { verify = verifySignature, ...options } = {},
) {
  const document = await waitForRegistryRead(
    `${entry.name}@${entry.version} npm provenance`,
    (request) => readAttestations(entry, request),
    options,
  );
  return verifyStatement(entry, source, document, verify);
}

async function verifyStatement(entry, source, document, verify) {
  const repository = 'https://github.com/' + config.repository;
  const workflow = entry.name.startsWith('@anarchitects/method-pack-')
    ? '.github/workflows/method-pack-publish.yml'
    : '.github/workflows/publish.yml';
  const ref = 'refs/heads/main';
  const type = 'https://slsa.dev/provenance/v1';
  const bundles = document.attestations.filter((a) => a.predicateType === type);
  assert.equal(bundles.length, 1, 'Expected one npm provenance attestation');
  const { bundle } = bundles[0];
  await verify(bundle, {
    certificateIssuer: 'https://token.actions.githubusercontent.com',
    certificateIdentityURI: repository + '/' + workflow + '@' + ref,
  });
  const statement = JSON.parse(
    Buffer.from(bundle.dsseEnvelope.payload, 'base64'),
  );
  assert.equal(statement.predicateType, type);
  const digest = Buffer.from(
    entry.integrity.slice('sha512-'.length),
    'base64',
  ).toString('hex');
  assert.deepEqual(statement.subject, [
    {
      name: 'pkg:npm/' + entry.name.replace('@', '%40') + '@' + entry.version,
      digest: { sha512: digest },
    },
  ]);
  const build = statement.predicate.buildDefinition;
  assert.deepEqual(build.externalParameters.workflow, {
    repository,
    path: workflow,
    ref,
  });
  assert.deepEqual(build.resolvedDependencies, [
    { uri: 'git+' + repository + '@' + ref, digest: { gitCommit: source } },
  ]);
  return statement.predicate.runDetails.metadata.invocationId;
}
