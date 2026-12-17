// Fixed scope for #242. Nx owns the stable project names, not the registry names.
import assert from 'node:assert/strict';
import { cargoHistory, cargoProjects } from '../release/cargo-history.mjs';

export const cargoFirst = 'cargo-first';
export const cargoArtifact = 'foundation-branded-cargo';
export const cargoUnits = cargoProjects.map((project) => {
  const name = 'anarchitects-' + project.slice(0, -'-rust'.length);
  const { tagPrefix } = cargoHistory(project, name);
  return { name, project, tagPrefix };
});
export const cargoNames = cargoUnits.map(({ name }) => name);
export const cargoEvidence = [
  'cargo-versions.json',
  'cargo-build.json',
  'cargo-staging.patch',
  'Cargo.lock',
  ...cargoNames.map((name) => name + '-index.json'),
].map((file) => 'evidence/' + file);

export function checkCargoLedger(ledger) {
  assert.equal(ledger.operation, cargoFirst);
  assert.deepEqual(
    Object.keys(ledger.projectsVersionData).sort(),
    cargoProjects,
  );
  assert.deepEqual(
    ledger.archives.map((entry) => entry.name),
    cargoNames,
  );
  assert.deepEqual(
    Object.keys(ledger.evidence).sort(),
    [...cargoEvidence].sort(),
  );
  for (const [i, { name, project, tagPrefix }] of cargoUnits.entries()) {
    const data = ledger.projectsVersionData[project];
    assert.equal(data.currentVersion, '0.0.1');
    assert.equal(data.newVersion, '0.0.1');
    const entry = ledger.archives[i];
    assert.match(entry.sha256, /^[a-f0-9]{64}$/);
    assert.deepEqual(
      entry,
      {
        registry: 'https://crates.io',
        name,
        version: data.newVersion,
        channel: null,
        history: [],
        sha256: entry.sha256,
        file: name + '-' + data.newVersion + '.crate',
        project,
        tag: tagPrefix + data.newVersion,
      },
      'Unexpected Cargo archive metadata',
    );
  }
}
