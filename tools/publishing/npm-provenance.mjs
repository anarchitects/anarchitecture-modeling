import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import config from './config.json' with { type: 'json' };

// Verify with the Sigstore verifier shipped in the publisher's installed npm CLI.
function verifySignature(bundle, policy) {
  const cli = realpathSync(
    execFileSync('which', ['npm'], { encoding: 'utf8' }).trim(),
  );
  return createRequire(cli)('sigstore').verify(bundle, policy);
}

export async function verifyNpmProvenance(
  entry,
  source,
  request = fetch,
  verify = verifySignature,
) {
  const repository = 'https://github.com/' + config.repository;
  const workflow = '.github/workflows/publish.yml';
  const ref = 'refs/heads/main';
  const url =
    config.registry +
    '/-/npm/v1/attestations/' +
    entry.name.replace('/', '%2f') +
    '@' +
    entry.version;
  const response = await request(url, {
    redirect: 'error',
    signal: AbortSignal.timeout(30000),
  });
  assert.equal(response.status, 200, 'npm provenance unavailable');
  const type = 'https://slsa.dev/provenance/v1';
  const bundles = (await response.json()).attestations.filter(
    (a) => a.predicateType === type,
  );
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
