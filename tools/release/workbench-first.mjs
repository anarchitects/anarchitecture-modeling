// Independent first distributions. Never include the existing runtime pair in
// this calculation or let a Workbench dependency trigger a companion release.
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
const prefix = (rust ? 'anarchitects-' : '') + project + '@';
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
assert.equal(
  git('tag', '--list', prefix + '*'),
  '',
  'Existing distribution history',
);
if (mode === 'apply')
  assert.equal(git('status', '--porcelain'), '', 'Start with a clean tree');
const client = new ReleaseClient(
  {
    ...config,
    projects,
    releaseTag: { ...config.releaseTag, pattern: prefix + '{version}' },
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
  firstRelease: true,
  specifier: '0.0.1',
  gitTag: false,
  gitCommit: false,
  gitPush: false,
  stageChanges: false,
};
const { projectsVersionData, apply } = await planRelease(
  client.releaseVersion.bind(client),
  options,
);
assert.deepEqual(Object.keys(projectsVersionData), projects);
const data = projectsVersionData[project];
assert.equal(data.currentVersion, mode === 'prepared' ? '0.0.1' : '0.0.0');
assert.equal(data.newVersion, '0.0.1');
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
  JSON.stringify({ projectsVersionData, tag: prefix + data.newVersion }),
);
