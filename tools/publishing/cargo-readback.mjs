import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { createHash } from 'node:crypto';
import { cargoNames } from './cargo-first.mjs';

class RegistryPending extends Error {}

// Reconcile immutable registry bytes after a write or an interrupted release.
// Missing or conflicting evidence stops recovery before selecting the next crate.
export async function verifyPublishedCrate(artifact, request = fetch) {
  const { name, version, sha256, coreVersion } = artifact;
  const [core, meta] = cargoNames.includes(name)
    ? cargoNames
    : ['modeling-core', 'modeling-metamodel'];
  const workbench = name === 'anarchitects-modeling-workbench';
  assert.ok(workbench || name === core || name === meta, 'Unexpected crate');
  const stable = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
  assert.match(version, stable);
  assert.match(sha256, /^[a-f0-9]{64}$/);
  if (name === meta) assert.match(coreVersion, stable);
  else assert.equal(coreVersion, undefined);
  const read = async (url) => {
    const response = await request(url, {
      redirect: 'error',
      signal: AbortSignal.timeout(30000),
    });
    if (
      response.status === 404 ||
      response.status === 429 ||
      response.status >= 500
    )
      throw new RegistryPending(
        'Incomplete crates.io readback for ' +
          url +
          ' (' +
          response.status +
          ')',
      );
    assert.equal(
      response.status,
      200,
      'Incomplete crates.io readback for ' + url + ' (' + response.status + ')',
    );
    return response;
  };
  const index = await read(
    'https://index.crates.io/' +
      name.slice(0, 2) +
      '/' +
      name.slice(2, 4) +
      '/' +
      name,
  );
  const matches = (await index.text())
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
    .filter((row) => row.vers === version);
  if (!matches.length)
    throw new RegistryPending('Version pending in the sparse index');
  assert.equal(matches.length, 1, 'Expected one published version');
  const [row] = matches;
  assert.equal(row.name, name);
  assert.equal(row.yanked, false);
  assert.equal(row.cksum, sha256, 'Index checksum differs');
  if (workbench) {
    const pins =
      version === '0.0.1'
        ? {
            'anarchitects-modeling-core': '0.0.2',
            'anarchitects-modeling-metamodel': '0.1.1',
          }
        : artifact.dependencies;
    assert.equal(row.deps.length, 2);
    for (const alias of ['modeling-core', 'modeling-metamodel']) {
      const pin = '=' + pins['anarchitects-' + alias];
      const dep = row.deps.find((d) => d.name === alias);
      assert.equal(dep.package, 'anarchitects-' + alias);
      assert.equal(dep.req, pin);
      assert.equal(dep.kind, 'normal');
      assert.equal(dep.target, null);
      assert.equal(dep.optional, false);
      assert.ok(dep.registry == null);
    }
  } else if (name === core) assert.deepEqual(row.deps, []);
  else {
    assert.equal(row.deps.length, 1);
    const [dependency] = row.deps;
    assert.equal(dependency.name, core);
    assert.ok(dependency.package == null && dependency.registry == null);
    assert.equal(dependency.kind, 'normal');
    assert.equal(dependency.req, '=' + coreVersion);
    assert.equal(dependency.optional, false);
    assert.equal(dependency.target, null);
  }
  const download = await read(
    'https://static.crates.io/crates/' +
      name +
      '/' +
      name +
      '-' +
      version +
      '.crate',
  );
  const actual = createHash('sha256')
    .update(Buffer.from(await download.arrayBuffer()))
    .digest('hex');
  assert.equal(actual, sha256, 'Downloaded crate digest differs');
  return {
    registry: 'https://crates.io',
    name,
    version,
    sha256: actual,
    ...(coreVersion && { coreVersion }),
  };
}

// Only retry reads after a successful upload. A conflict stops immediately.
export async function waitForPublishedCrate(
  artifact,
  request = fetch,
  { timeoutMs = 120000, intervalMs = 5000, now = Date.now, pause = sleep } = {},
) {
  const deadline = now() + timeoutMs;
  while (now() < deadline) {
    try {
      return await verifyPublishedCrate(artifact, request);
    } catch (error) {
      if (!(error instanceof RegistryPending) && error.name !== 'TimeoutError')
        throw error;
      await pause(Math.max(0, Math.min(intervalMs, deadline - now())));
    }
  }
  throw new Error('Cargo readback timed out; reconcile before recovery');
}

if (import.meta.main) {
  const [name, version, sha256, coreVersion] = process.argv.slice(2);
  console.log(
    JSON.stringify(
      await verifyPublishedCrate({ name, version, sha256, coreVersion }),
      null,
      2,
    ),
  );
}
