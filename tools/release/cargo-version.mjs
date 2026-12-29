// Run only in the release driver's disposable checkout.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createProjectGraphAsync } from '@nx/devkit';
import { ReleaseClient } from 'nx/release';
import { planRelease } from './selection.mjs';
import { brandedBaseline, latestCargoTag } from './cargo-history.mjs';
import { distributionIdentities } from './distribution-identities.mjs';
import { assertSourceVersions } from './versioning.mjs';

assert.equal(
  process.cwd(),
  process.env.MODELING_RELEASE_SCRATCH,
  'Use cargo-release.py for preview and apply',
);
const [output, mode, ...projects] = process.argv.slice(2);
const metadata = () =>
  JSON.parse(
    execFileSync('cargo', [
      'metadata',
      '--no-deps',
      '--frozen',
      '--format-version',
      '1',
    ]),
  );
const graph = await createProjectGraphAsync();
const units = distributionIdentities(graph, metadata()).filter(
  (unit) => unit.registry === 'crates.io',
);
const names = units.map((unit) => unit.project);
const [core, metamodel] = units;
const prepared = mode.startsWith('prepared-');
const first = mode === 'first' || mode === 'prepared-first';
assert.ok(first || mode === 'next' || mode === 'prepared-next');
assert.ok(
  projects.length &&
    projects.every((name) => names.includes(name)) &&
    new Set(projects).size === projects.length,
);
const config = JSON.parse(readFileSync('nx.json')).release;
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
// Nx can fall back to the source version without a matching tag. That would
// let the original 0.0.1 look like the first branded release.
if (mode === 'next') {
  for (const unit of units) {
    const tag = unit.tagPrefix + unit.sourceVersion;
    assert.equal(
      latestCargoTag(unit, 'HEAD'),
      tag,
      'Missing reachable Cargo tag ' + tag,
    );
  }
}
const client = new ReleaseClient(
  {
    ...config,
    projects: names,
    releaseTag: { ...config.releaseTag, pattern: core.tagPattern },
    changelog: {
      ...config.changelog,
      projectChangelogs: {
        ...config.changelog.projectChangelogs,
        file: '{projectRoot}/' + core.changelog,
        renderOptions: {
          versionTitleDate: false,
          applyUsernameToAuthors: false,
        },
      },
    },
    version: {
      ...config.version,
      versionActions: fileURLToPath(
        new URL('./cargo-version-actions.cjs', import.meta.url),
      ),
      versionPrefix: '=',
    },
  },
  true,
);
const options = {
  projects,
  gitTag: false,
  gitCommit: false,
  gitPush: false,
  stageChanges: false,
  ...(first ? { firstRelease: true, specifier: '0.0.1' } : {}),
};
const { projectsVersionData, apply } = await planRelease(
  client.releaseVersion.bind(client),
  options,
  units,
);
assertSourceVersions(
  projectsVersionData,
  Object.fromEntries(
    units.map((u) => [u.project, { version: u.sourceVersion }]),
  ),
  mode === 'prepared-next' ? 'after' : 'before',
);
if (mode === 'prepared-next') {
  for (const unit of units) {
    const data = projectsVersionData[unit.project];
    assert.equal(
      latestCargoTag(unit, 'HEAD'),
      unit.tagPrefix + data.currentVersion,
      'Expected the prior branded release tag',
    );
  }
}
const tags = [];
for (const [name, data] of Object.entries(projectsVersionData)) {
  if (!data.newVersion) continue;
  const unit = units.find((item) => item.project === name);
  if (first) {
    assert.equal(data.newVersion, '0.0.1');
    assert.equal(
      data.currentVersion,
      prepared ? '0.0.1' : '0.0.0',
      prepared
        ? 'First release must already be prepared'
        : 'First release requires an unreleased source',
    );
    assert.equal(
      git('tag', '--list', unit.tagPrefix + '*'),
      '',
      'Existing Cargo tag',
    );
  }
  const tag = unit.tagPrefix + data.newVersion;
  assert.equal(
    git('tag', '--list', tag),
    '',
    'Proposed release tag already exists',
  );
  tags.push(tag);
}
if (mode === 'prepared-next') assert.ok(tags.length, 'No Cargo updates');
if (tags.length && !prepared) {
  await apply();
  // Nx rebuilds the graph for changelogs. nx-rust reads the workspace
  // with --frozen, so sync the local crate versions in this scratch copy first.
  execFileSync('cargo', ['metadata', '--offline', '--format-version', '1'], {
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  const selected = Object.keys(projectsVersionData).filter(
    (name) => projectsVersionData[name].newVersion,
  );
  await client.releaseChangelog({
    ...options,
    // Start the new distribution's notes after the accepted #240 plan.
    ...(mode === 'first' && core.name === 'anarchitects-modeling-core'
      ? { from: brandedBaseline }
      : {}),
    projects: selected,
    versionData: projectsVersionData,
    dryRun: false,
  });
}
if (tags.length) {
  const after = metadata();
  const actual = Object.fromEntries(
    distributionIdentities(graph, after).map((u) => [
      u.project,
      { version: u.sourceVersion },
    ]),
  );
  assertSourceVersions(projectsVersionData, actual, 'after');
  const meta = after.packages.find((p) => p.name === metamodel.name);
  if (meta.version !== '0.0.0')
    assert.equal(
      meta.dependencies.find((d) => d.name === core.name).req,
      '=' + actual[core.project].version,
      'Metamodel requires the exact source core',
    );
}
const changedManifests = units
  .filter((unit) => !prepared && projectsVersionData[unit.project]?.newVersion)
  .flatMap((unit) =>
    ['Cargo.toml', unit.changelog].map((file) => unit.root + '/' + file),
  );
writeFileSync(
  output,
  JSON.stringify(
    { distributions: units, projectsVersionData, tags, changedManifests },
    null,
    2,
  ),
);
