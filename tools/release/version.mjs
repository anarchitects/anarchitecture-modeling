import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createProjectGraphAsync } from '@nx/devkit';
import { releaseVersion, releaseChangelog } from 'nx/release';
import { planRelease } from './selection.mjs';
import { versionOptions, assertSourceVersions } from './versioning.mjs';

/** Apply Nx's calculation to tracked source files; never commit, tag or publish. */
export async function versionSource(mode, projects) {
  const options = versionOptions(mode, projects);
  assert.equal(
    execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim(),
    '',
    'Versioning requires a clean working tree',
  );
  const preview = await planRelease(releaseVersion, options);
  if (mode === 'first')
    for (const data of Object.values(preview.projectsVersionData))
      assert.equal(
        data.currentVersion,
        '0.0.0',
        'First release requires an unreleased source baseline',
      );
  const graph = await createProjectGraphAsync();
  const manifests = Object.fromEntries(
    Object.keys(preview.projectsVersionData).map((name) => [
      name,
      JSON.parse(
        readFileSync(join(graph.nodes[name].data.root, 'package.json'), 'utf8'),
      ),
    ]),
  );
  assertSourceVersions(preview.projectsVersionData, manifests, 'before');
  if (
    !Object.values(preview.projectsVersionData).some((data) => data.newVersion)
  )
    return preview;
  const result = await preview.apply();
  await releaseChangelog({
    ...options,
    dryRun: false,
    projects: Object.keys(result.projectsVersionData).filter(
      (name) => result.projectsVersionData[name].newVersion,
    ),
    versionData: result.projectsVersionData,
  });
  return result;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [mode = 'next', ...selected] = process.argv.slice(2);
  // Keep the default publication set separate from independently versioned
  // projects awaiting their first tag. Those require an explicit selection.
  const projects = selected.length
    ? selected
    : Object.keys(
        JSON.parse(readFileSync('tools/publishing/config.json', 'utf8'))
          .packages,
      );
  await versionSource(mode, projects);
  console.log(
    'Review and commit the version, lockfile and changelog changes. No commits, tags, pushes or publication were performed.',
  );
}
