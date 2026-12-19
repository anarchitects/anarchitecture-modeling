import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, basename } from 'node:path';
import { digest, checkManifest } from '../boundaries/policy.mjs';
import { checkBindingManifest } from './binding-preview.mjs';
import { verifyDocumentation } from './documentation.mjs';
import { verifyLegalFiles } from './legal.mjs';
import { config } from './prepare.mjs';

// Run the same archive checks before preview repacking and protected publication.
export function verifyPublicationArchives(directory, report, operation) {
  assert.ok(['publish', 'recover'].includes(operation));
  assert.notEqual(
    report.mode,
    'snapshot',
    'Packaging snapshots cannot be published',
  );
  const core = report.projectsVersionData['modeling-core'];
  const coreVersion = core.newVersion ?? core.currentVersion;
  // Derive archive identities from actual bytes, never trust a substituted report.
  for (const [name, artifact] of Object.entries(report.artifacts)) {
    assert.equal(basename(artifact.file), artifact.file);
    const archive = join(directory, artifact.file);
    assert.equal(digest(readFileSync(archive)), artifact.sha256);
    const read = (path) =>
      execFileSync('tar', ['-xOf', archive, `package/${path}`], {
        encoding: 'utf8',
      });
    const manifest = JSON.parse(read('package.json'));
    assert.deepEqual(manifest, artifact.manifest);
    assert.equal(manifest.private, false);
    assert.equal(manifest.name, `@anarchitects/${name}`);
    assert.equal(manifest.version, artifact.manifestVersion);
    assert.equal(manifest.version, artifact.artifactVersion);
    if (operation !== 'recover')
      assert.equal(
        JSON.parse(readFileSync(`packages/${name}/package.json`, 'utf8'))
          .version,
        manifest.version,
        'Release archive version must match committed source',
      );
    assert.equal(manifest.license, config.license.spdx);
    assert.notEqual(manifest.license, 'UNLICENSED');
    verifyLegalFiles(manifest, read, config.license);
    verifyDocumentation(
      name,
      manifest,
      read,
      report.sourceSha,
      config.repository,
    );
    if (operation === 'recover') {
      // Only the original 0.0.1 recovery used the TypeScript entry points.
      // The recovery and owner checks separately enforce its exact scope.
      checkManifest(manifest, name, { packed: true, coreVersion });
    } else {
      checkBindingManifest(manifest, name, coreVersion);
    }
    for (const path of ['LICENSE', 'NOTICE'])
      assert.doesNotMatch(read(path), /PENDING|NOT CLEARED/i);
  }
}
