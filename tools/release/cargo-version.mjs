// Run only in the release driver's disposable checkout.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createProjectGraphAsync } from '@nx/devkit';
import { ReleaseClient } from 'nx/release';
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
const prepared = mode === 'prepared-first';
assert.ok(['first', 'next', 'prepared-first'].includes(mode));
assert.ok(
  projects.length &&
    projects.every((name) => names.includes(name)) &&
    new Set(projects).size === projects.length,
);
const config = JSON.parse(readFileSync('nx.json')).release;
const client = new ReleaseClient(
  {
    ...config,
    projects: names,
    changelog: {
      ...config.changelog,
      projectChangelogs: {
        ...config.changelog.projectChangelogs,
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
  ...(mode !== 'next' ? { firstRelease: true, specifier: '0.0.1' } : {}),
};
const { projectsVersionData } = await client.releaseVersion({
  ...options,
  dryRun: true,
});
assertSourceVersions(
  projectsVersionData,
  Object.fromEntries(
    units.map((u) => [u.project, { version: u.sourceVersion }]),
  ),
  'before',
);
const tags = [];
for (const [name, data] of Object.entries(projectsVersionData)) {
  if (!data.newVersion) continue;
  if (mode !== 'next') {
    assert.equal(
      data.currentVersion,
      prepared ? '0.0.1' : '0.0.0',
      prepared
        ? 'First release must already be prepared'
        : 'First release requires an unreleased source',
    );
    assert.equal(
      execFileSync('git', ['tag', '--list', name + '@*'], { encoding: 'utf8' }),
      '',
      'Existing Cargo tag',
    );
  }
  const tag = config.releaseTag.pattern
    .replace('{projectName}', name)
    .replace('{version}', data.newVersion);
  assert.equal(
    execFileSync('git', ['tag', '--list', tag], { encoding: 'utf8' }),
    '',
    'Proposed release tag already exists',
  );
  tags.push(tag);
}
if (tags.length && !prepared) {
  const applied = await client.releaseVersion({ ...options, dryRun: false });
  assert.deepEqual(applied.projectsVersionData, projectsVersionData);
  const selected = Object.keys(projectsVersionData).filter(
    (name) => projectsVersionData[name].newVersion,
  );
  await client.releaseChangelog({
    ...options,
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
  const metamodel = after.packages.find((p) => p.name === 'modeling-metamodel');
  if (metamodel.version !== '0.0.0')
    assert.equal(
      metamodel.dependencies.find((d) => d.name === 'modeling-core').req,
      '=' + actual['modeling-core-rust'].version,
      'Metamodel requires the exact source core',
    );
}
const changedManifests = units
  .filter((unit) => !prepared && projectsVersionData[unit.project]?.newVersion)
  .flatMap((unit) =>
    ['Cargo.toml', 'CHANGELOG.md'].map((file) => unit.root + '/' + file),
  );
writeFileSync(
  output,
  JSON.stringify({ projectsVersionData, tags, changedManifests }, null, 2),
);
