// The Workbench crate and npm wrapper each have their own tag history.
// Keep the two upstream semantic crates out of both Nx calculations.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ReleaseClient } from 'nx/release';
import { planRelease } from './selection.mjs';

const [mode, project] = process.argv.slice(2);
assert.ok(['preview', 'apply', 'prepared'].includes(mode));
const rust = project === 'modeling-workbench-rust';
assert.ok(rust || project === 'modeling-workbench');
const projects = [project];
const config = JSON.parse(readFileSync('nx.json')).release;
const tagPrefix = (rust ? 'anarchitects-' : '') + project + '@';
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const history = git(
  'tag',
  '--merged',
  'HEAD',
  '--sort=version:refname',
  '--list',
  tagPrefix + '*',
)
  .split('\n')
  .map((tag) => tag.slice(tagPrefix.length));
assert.equal(history[0], '0.0.1', 'Fetch complete Workbench history');
if (mode === 'apply')
  assert.equal(git('status', '--porcelain'), '', 'Start with a clean tree');
const client = new ReleaseClient(
  {
    ...config,
    projects,
    releaseTag: { ...config.releaseTag, pattern: tagPrefix + '{version}' },
    version: {
      ...config.version,
      ...(rust
        ? {
            versionActions: fileURLToPath(
              new URL('./cargo-version-actions.cjs', import.meta.url),
            ),
            versionPrefix: '=',
          }
        : {}),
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
};
const { projectsVersionData, apply } = await planRelease(
  client.releaseVersion.bind(client),
  options,
  [{ project, tagPrefix }],
);
assert.deepEqual(Object.keys(projectsVersionData), projects);
const data = projectsVersionData[project];
assert.equal(data.currentVersion, history.at(-1));
assert.ok(
  data.newVersion && !history.includes(data.newVersion),
  'No new Workbench version selected',
);
const root = 'packages/modeling-workbench/';
const version = rust
  ? readFileSync(root + 'rust/Cargo.toml', 'utf8').match(
      /^version = "([^"]+)"$/m,
    )[1]
  : JSON.parse(readFileSync(root + 'package.json')).version;
assert.equal(
  version,
  mode === 'prepared' ? data.newVersion : data.currentVersion,
);
if (mode === 'apply') {
  await apply();
  if (rust)
    execFileSync('cargo', ['metadata', '--offline', '--format-version', '1'], {
      stdio: ['ignore', 'ignore', 'inherit'],
    });
  await client.releaseChangelog({
    ...options,
    versionData: projectsVersionData,
    dryRun: false,
  });
}
console.log(
  JSON.stringify({
    projectsVersionData,
    tag: tagPrefix + data.newVersion,
    history,
  }),
);
