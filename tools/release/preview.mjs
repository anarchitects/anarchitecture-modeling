import { writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { releaseChangelog, releaseVersion } from 'nx/release';
import { planRelease } from './selection.mjs';
import { versionOptions } from './versioning.mjs';

// This entry point is deliberately preview-only; it cannot publish, push or tag.
// Nx remains the version calculator. First distribution is an explicit operation.
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { changelogs: { type: 'boolean' } },
});
const [output, mode, ...projects] = positionals;
if (!output || !['first', 'next'].includes(mode) || !projects.length)
  throw new Error(
    'Usage: node tools/release/preview.mjs [--changelogs] OUTPUT.json first|next PROJECT...',
  );
const options = { ...versionOptions(mode, projects), dryRun: true };
const { projectsVersionData } = await planRelease(releaseVersion, options);
let report = projectsVersionData;
if (values.changelogs) {
  const changed = Object.keys(projectsVersionData).filter(
    (name) => projectsVersionData[name].newVersion,
  );
  const changelogs = {};
  if (changed.length) {
    const { projectChangelogs } = await releaseChangelog({
      ...options,
      projects: changed,
      versionData: projectsVersionData,
    });
    for (const name of changed)
      changelogs[name] = projectChangelogs[name].contents;
  }
  report = { projectsVersionData, changelogs };
}
writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
