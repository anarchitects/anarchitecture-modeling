import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import config from './config.json' with { type: 'json' };

class RegistryPending extends Error {}

export async function registryResponse(url, request) {
  const result = await request(url, { redirect: 'error' });
  if (result.status === 404 || result.status === 429 || result.status >= 500)
    throw new RegistryPending(`Registry not ready (${result.status})`);
  assert.ok(result.ok, `Registry lookup failed (${result.status})`);
  return result;
}

// Read-only verification: both metadata and downloaded bytes must match.
// No registry request uses the publishing credential.
export async function verifyPublishedArtifact(name, artifact, request = fetch) {
  const manifest = await (
    await registryResponse(
      `${config.registry}/@anarchitects%2f${name}/${artifact.artifactVersion}`,
      request,
    )
  ).json();
  assert.equal(manifest.name, `@anarchitects/${name}`);
  assert.equal(manifest.version, artifact.artifactVersion);
  assert.equal(
    manifest.dist?.integrity,
    artifact.integrity,
    'Published integrity mismatch',
  );
  const url = new URL(manifest.dist.tarball);
  assert.equal(
    url.origin,
    config.registry,
    'Unexpected registry archive origin',
  );
  assert.equal(url.username + url.password, '');
  const bytes = Buffer.from(
    await (await registryResponse(url.href, request)).arrayBuffer(),
  );
  assert.equal(
    createHash('sha256').update(bytes).digest('hex'),
    artifact.sha256,
    'Published archive bytes mismatch',
  );
  assert.equal(
    `sha512-${createHash('sha512').update(bytes).digest('base64')}`,
    artifact.integrity,
  );
  return manifest;
}

export function waitForPublishedArtifact(name, artifact, options) {
  return waitForRegistryRead(
    `${name}@${artifact.artifactVersion} registry availability`,
    (request) => verifyPublishedArtifact(name, artifact, request),
    options,
  );
}

// Keep publication and signature verification outside this read-only loop.
export async function waitForRegistryRead(
  label,
  read,
  {
    timeoutMs = 15 * 60 * 1000,
    intervalMs = 10 * 1000,
    request = fetch,
    now = () => performance.now(),
    pause = sleep,
    log = console.log,
  } = {},
) {
  const deadline = now() + timeoutMs;
  const boundedRequest = (url) => {
    const remaining = deadline - now();
    if (remaining <= 0) throw new RegistryPending();
    return request(url, {
      redirect: 'error',
      signal: AbortSignal.timeout(Math.ceil(Math.min(30000, remaining))),
    });
  };
  while (now() < deadline) {
    try {
      const result = await read(boundedRequest);
      if (now() >= deadline) break;
      return result;
    } catch (error) {
      if (!(error instanceof RegistryPending) && error.name !== 'TimeoutError')
        throw error;
      const remaining = deadline - now();
      if (remaining <= 0) break;
      log(`Waiting for ${label}. Only registry reads will be retried.`);
      await pause(Math.min(intervalMs, remaining));
    }
  }
  throw new Error(
    `${label} timed out. Reconcile registry state before recovery.`,
  );
}
