// Branded Cargo ledger. Historical #242 checks default to first publication.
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

export const cargoNext = 'cargo-next';
export const stable = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
export const compare = (a, b) => {
  const x = a.split('.').map(Number),
    y = b.split('.').map(Number);
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
};

// Retain both archives. Only Nx-selected versions may be newly uploaded.
// The exact dependency requires a new metamodel whenever core advances.
export function selectedCrates(data) {
  const selected = cargoUnits
    .filter(({ project }) => data[project].newVersion != null)
    .map((u) => u.name);
  assert.ok(selected.includes(cargoNames[1]), 'Missing metamodel release');
  return selected;
}

function checkHistory(history, data) {
  assert.ok(
    Array.isArray(history) && history.length,
    'Existing registry history required',
  );
  for (const version of history) assert.match(version, stable);
  assert.deepEqual(history, [...new Set(history)].sort(compare));
  assert.equal(
    history.at(-1),
    data.currentVersion,
    'Prior release differs from Nx',
  );
  if (data.newVersion != null) {
    assert.match(data.newVersion, stable);
    assert.ok(
      compare(data.newVersion, data.currentVersion) > 0,
      'Expected a version increase',
    );
  }
}

export function checkCargoLedger(ledger, operation = cargoFirst) {
  assert.ok([cargoFirst, cargoNext].includes(operation));
  assert.equal(ledger.operation, operation);
  const next = operation === cargoNext;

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
  if (next) selectedCrates(ledger.projectsVersionData);
  for (const [i, { name, project, tagPrefix }] of cargoUnits.entries()) {
    const data = ledger.projectsVersionData[project];
    const entry = ledger.archives[i];
    const version = data.newVersion ?? data.currentVersion;
    if (next) checkHistory(entry.history, data);
    else {
      assert.equal(data.currentVersion, '0.0.1');
      assert.equal(data.newVersion, '0.0.1');
    }
    assert.match(entry.sha256, /^[a-f0-9]{64}$/);
    assert.deepEqual(
      entry,
      {
        registry: 'https://crates.io',
        name,
        version,
        channel: null,
        history: next ? entry.history : [],
        sha256: entry.sha256,
        file: name + '-' + version + '.crate',
        project,
        tag: tagPrefix + version,
      },
      'Unexpected Cargo archive metadata',
    );
  }
}
