import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { verifyReleaseEnvironment } from './release-environment.mjs';
import { cargoNames } from './cargo-first.mjs';

const policy = JSON.parse(
  readFileSync(new URL('./config.json', import.meta.url)),
);
const cargoRegistry = 'https://crates.io';
const sparseIndex = 'https://index.crates.io';

async function lookup(url, request) {
  const response = await request(url, {
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
    headers: {
      'User-Agent':
        'Modeling-Foundation (#206; github.com/anarchitects/anarchitecture-modeling)',
    },
  });
  assert.ok(
    [200, 404].includes(response.status),
    'Registry lookup failed: ' + response.status + ' ' + url,
  );
  return response;
}

export async function inspectCargoName(name, request = fetch) {
  assert.ok(
    Object.hasOwn(policy.packages, name) ||
      cargoNames.includes(name) ||
      name === 'anarchitects-modeling-workbench',
    'Unknown Modeling crate',
  );
  // crates.io treats hyphens and underscores as equivalent for name allocation.
  const spellings = [name, name.replaceAll('-', '_')];
  const cargo = [];
  for (const spelling of spellings) {
    const api = await lookup(
      cargoRegistry + '/api/v1/crates/' + spelling,
      request,
    );
    const index = await lookup(
      sparseIndex +
        '/' +
        spelling.slice(0, 2) +
        '/' +
        spelling.slice(2, 4) +
        '/' +
        spelling,
      request,
    );
    const metadata = api.ok ? await api.json() : null;
    const entry = metadata?.crate;
    if (api.ok)
      assert.equal(
        entry?.name?.replaceAll('_', '-'),
        name,
        'Unexpected crate identity',
      );
    cargo.push({
      spelling,
      api: api.status,
      index: index.status,
      listedName: entry?.name ?? null,
      // Reuse the identified API response for the publisher check.
      ...(api.ok &&
        spelling === name && {
          versions: metadata.versions.map((v) => [
            v.num,
            v.published_by?.login,
          ]),
        }),
    });
  }
  return cargo;
}

export async function inspectRegistryNames(name, request = fetch) {
  assert.ok(
    Object.hasOwn(policy.packages, name),
    'Unknown Modeling capability',
  );
  const cargo = await inspectCargoName(name, request);
  const npmName = '@anarchitects/' + name;
  const npm = await lookup(
    policy.registry + '/@anarchitects%2f' + name,
    request,
  );
  assert.equal(npm.status, 200, 'Existing npm identity required');
  const data = await npm.json();
  assert.equal(data.name, npmName);
  const latest = data['dist-tags']?.latest;
  assert.ok(
    latest && Object.hasOwn(data.versions, latest),
    'Unresolved npm latest',
  );
  const version = data.versions[latest];
  assert.equal(version.name, npmName);
  assert.equal(version.version, latest);
  return {
    cargo,
    npm: {
      name: npmName,
      tags: data['dist-tags'],
      versions: Object.keys(data.versions),
      maintainers: data.maintainers.map((m) => m.name),
      license: version.license,
      integrity: version.dist.integrity,
    },
  };
}

if (import.meta.main) {
  const gh = (suffix) =>
    JSON.parse(
      execFileSync('gh', ['api', 'repos/' + policy.repository + suffix], {
        encoding: 'utf8',
      }),
    );
  const names = [];
  for (const name of Object.keys(policy.packages))
    names.push(await inspectRegistryNames(name));
  const branded = [];
  for (const name of cargoNames) branded.push(await inspectCargoName(name));
  const inventory = gh('/environments?per_page=100');
  assert.equal(
    inventory.total_count,
    inventory.environments.length,
    'Incomplete environment listing',
  );
  const environments = {};
  for (const name of [policy.environment, 'cargo-release']) {
    if (!inventory.environments.some((entry) => entry.name === name)) {
      environments[name] = { configured: false };
      continue;
    }
    const base = '/environments/' + name;
    const environment = gh(base);
    assert.equal(environment.name, name);
    const policies = gh(base + '/deployment-branch-policies');
    assert.equal(policies.total_count, policies.branch_policies.length);
    verifyReleaseEnvironment(
      environment,
      policies.branch_policies,
      policy.ownerId,
    );
    environments[name] = {
      configured: true,
      reviewerId: policy.ownerId,
      branch: 'main',
      administratorBypass: false,
      environmentSecretCount: gh(base + '/secrets').total_count,
    };
  }
  console.log(
    JSON.stringify(
      {
        checkedAt: new Date().toISOString(),
        names,
        branded,
        github: { repository: policy.repository, environments },
      },
      null,
      2,
    ),
  );
}
