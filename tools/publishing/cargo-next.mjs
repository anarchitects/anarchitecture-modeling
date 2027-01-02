import assert from 'node:assert/strict';
import config from './config.json' with { type: 'json' };
import {
  cargoNames,
  cargoUnits,
  compare,
  stable,
  selectedCrates,
} from './cargo-first.mjs';
import { verifyPublishedCrate } from './cargo-readback.mjs';

export const cargoProbe = 'cargo-auth-check';

// Only owners can list trusted publishers. A successful exchange can match
// more than one crate and cannot stand in for these two independent checks.
export function checkBindings(bindings) {
  assert.deepEqual(
    bindings,
    Object.fromEntries(
      cargoNames.map((name) => [
        name,
        {
          provider: 'github',
          repository: config.repository,
          workflow: config.workflow,
          environment: 'cargo-release',
        },
      ]),
    ),
    'Recheck both trusted publishers in crates.io settings',
  );
}

export function checkOidcEnvironment(env) {
  assert.ok(
    env.AUTHENTICATION === 'oidc' &&
      env.ACTIONS_ID_TOKEN_REQUEST_URL &&
      env.ACTIONS_ID_TOKEN_REQUEST_TOKEN &&
      !env.CARGO_REGISTRY_TOKEN &&
      !env.CARGO_REGISTRIES_CRATES_IO_TOKEN &&
      !env.CARGO_BOOTSTRAP_TOKEN &&
      !env.NODE_AUTH_TOKEN,
    'Expected only GitHub OIDC',
  );
}

// Compare independent registry surfaces before deciding a version is missing.
export async function cargoHistoryRows(name, request) {
  assert.ok(
    cargoNames.includes(name) || name === 'anarchitects-modeling-workbench',
  );
  const read = async (url) => {
    const response = await request(url, {
      redirect: 'error',
      signal: AbortSignal.timeout(30000),
      headers: {
        'User-Agent':
          'Modeling Foundation (github.com/anarchitects/anarchitecture-modeling)',
      },
    });
    assert.equal(response.status, 200, 'Incomplete Cargo history');
    return response;
  };
  const metadata = await (
    await read('https://crates.io/api/v1/crates/' + name)
  ).json();
  assert.equal(metadata.crate.name, name);
  const index = await (
    await read('https://index.crates.io/an/ar/' + name)
  ).text();
  const rows = index
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  const versions = metadata.versions;
  assert.equal(rows.length, versions.length, 'Registry propagation incomplete');
  for (const v of versions) {
    assert.match(v.num, stable);
    const matches = rows.filter((r) => r.name === name && r.vers === v.num);
    assert.equal(matches.length, 1, 'Registry and index disagree');
    assert.match(v.checksum, /^[a-f0-9]{64}$/);
    assert.equal(matches[0].cksum, v.checksum);
    assert.equal(matches[0].yanked, v.yanked);
    if (v.num === '0.0.1') assert.equal(v.published_by?.login, config.owner);
    else {
      assert.equal(v.trustpub_data?.provider, 'github');
      assert.equal(v.trustpub_data.repository, config.repository);
      assert.match(v.trustpub_data.sha, /^[0-9a-f]{40}$/);
      assert.match(v.trustpub_data.run_id, /^[1-9]\d*$/);
    }
  }
  assert.equal(new Set(versions.map((v) => v.num)).size, versions.length);
  return versions.sort((a, b) => compare(a.num, b.num));
}

export async function inspectNext(
  { entries, projectsVersionData, tags, sourceSha },
  request,
) {
  const selected = selectedCrates(projectsVersionData);
  const present = [];
  for (const [i, entry] of entries.entries()) {
    const { name, version, tag, history, sha256 } = entry;
    const { tagPrefix } = cargoUnits[i];
    const changed = selected.includes(name);
    const tagged = tags.filter((t) => t.name.startsWith(tagPrefix));
    assert.deepEqual(
      tagged.map((t) => t.name.slice(tagPrefix.length)).sort(compare),
      changed ? [...history, version] : history,
      'Unexpected Cargo tag history',
    );
    if (changed)
      assert.equal(
        tagged.find((t) => t.name === tag)?.commit.sha,
        sourceSha,
        'Wrong release tag',
      );
    const rows = await cargoHistoryRows(name, request);
    const current = rows.find((v) => v.num === version);
    assert.deepEqual(
      rows.map((v) => v.num),
      changed && current ? [...history, version] : history,
      'Unexpected Cargo registry history',
    );
    for (const v of rows)
      if (v.trustpub_data)
        assert.equal(
          v.trustpub_data.sha,
          tagged.find((t) => t.name === tagPrefix + v.num)?.commit.sha,
          'Publisher source differs',
        );
    if (current) {
      assert.equal(current.checksum, sha256, 'Published archive differs');
      await verifyPublishedCrate(
        { ...entry, coreVersion: i === 1 ? entries[0].version : undefined },
        request,
      );
    } else assert.ok(changed, 'Missing unchanged dependency');
    if (changed) present.push(Boolean(current));
  }
  return { present };
}
