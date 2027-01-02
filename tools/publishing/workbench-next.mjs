// The first release is immutable. Subsequent paired releases use only OIDC.
import assert from 'node:assert/strict';
import config from './config.json' with { type: 'json' };
import { compare, stable } from './cargo-first.mjs';
import { cargoHistoryRows } from './cargo-next.mjs';
import { verifyPublishedCrate } from './cargo-readback.mjs';
import { verifyPublishedArtifact, registryResponse } from './registry.mjs';
import { verifyNpmProvenance } from './npm-provenance.mjs';
import { workbenchUnits, checkWorkbenchPair } from './workbench-first.mjs';

export const workbenchNext = 'workbench-next';
const [rust, js] = workbenchUnits;

export function nextUnit(unit, data, history) {
  const { currentVersion, newVersion: version, dependentProjects } = data;
  assert.deepEqual(dependentProjects, []);
  assert.equal(history[0], unit.version);
  assert.equal(history.at(-1), currentVersion);
  assert.match(version, stable);
  for (const [i, v] of history.entries()) {
    assert.match(v, stable);
    assert.ok(
      compare(v, history[i + 1] ?? version) < 0,
      'Expected increasing Workbench versions',
    );
  }
  const { project, name, registry, channel } = unit;
  return {
    project,
    name,
    registry,
    channel,
    history,
    version,
    tag: unit.tag.split('@')[0] + '@' + version,
  };
}

export function checkNextLedger(ledger, permission) {
  checkWorkbenchPair(ledger, permission, workbenchNext);
  for (const [i, unit] of workbenchUnits.entries()) {
    const entry = ledger.archives[i];
    const expected = nextUnit(
      unit,
      ledger.projectsVersionData[unit.project],
      entry.history,
    );
    const extra =
      i === 0
        ? { checksums: entry.checksums, dependencies: entry.dependencies }
        : { integrity: entry.integrity, payloads: entry.payloads };
    assert.deepEqual(entry, { ...expected, ...extra, sha256: entry.sha256 });
    if (i === 0) {
      const names = Object.keys(rust.checksums).sort();
      assert.deepEqual(Object.keys(entry.checksums).sort(), names);
      assert.deepEqual(Object.keys(entry.dependencies).sort(), names);
      for (const name of names) {
        assert.match(entry.checksums[name], /^[a-f0-9]{64}$/);
        assert.match(entry.dependencies[name], stable);
      }
    }
  }
}

export async function inspectWorkbenchNext(
  { tags, entries, manifests, files, sourceSha, controllerSha = sourceSha },
  request,
) {
  const [crate, pkg] = entries;
  const commit = (tag) => tags.find((t) => t.name === tag)?.commit.sha;
  for (const entry of entries) {
    const prefix = entry.tag.split('@')[0] + '@';
    assert.deepEqual(
      tags
        .filter((t) => t.name.startsWith(prefix))
        .map((t) => t.name.slice(prefix.length))
        .sort(compare),
      [...entry.history, entry.version],
    );
    assert.equal(commit(entry.tag), sourceSha);
  }
  // Check dependency pins and checksums before requesting a write credential.
  for (const [name, version] of Object.entries(crate.dependencies)) {
    const index = await registryResponse(
      'https://index.crates.io/an/ar/' + name,
      request,
    );
    const rows = (await index.text())
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
      .filter((r) => r.name === name && r.vers === version);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].yanked, false);
    assert.equal(rows[0].cksum, crate.checksums[name]);
  }
  const rows = await cargoHistoryRows(rust.name, request);
  const current = rows.find((v) => v.num === crate.version);
  assert.deepEqual(
    rows.map((v) => v.num),
    current ? [...crate.history, crate.version] : crate.history,
  );
  for (const row of rows)
    if (row.trustpub_data)
      assert.equal(
        row.trustpub_data.sha,
        commit(rust.name + '-rust@' + row.num),
      );
  if (current) await verifyPublishedCrate(crate, request);

  const metadata = await (
    await registryResponse(
      config.registry + '/@anarchitects%2f' + js.project,
      request,
    )
  ).json();
  assert.equal(metadata.name, js.name);
  assert.ok(metadata.maintainers.some((m) => m.name === config.owner));
  const present = Object.hasOwn(metadata.versions, pkg.version);
  // npm may retain its initial staging entry. As for Method Packs, keep it
  // in the pre-upload registry check but exclude it from Git tag history.
  const versions = Object.keys(metadata.versions);
  assert.deepEqual(
    versions.filter((v) => v !== '0.0.0-stage').sort(compare),
    present ? [...pkg.history, pkg.version] : pkg.history,
  );
  assert.equal(
    metadata['dist-tags'].latest,
    present ? pkg.version : pkg.history.at(-1),
  );
  const artifact = {
    file: files[1],
    sha256: pkg.sha256,
    integrity: pkg.integrity,
    artifactVersion: pkg.version,
    manifest: manifests[1],
  };
  if (present) {
    assert.ok(current, 'Workbench crate must precede npm');
    await verifyPublishedArtifact(js.project, artifact, request);
    await verifyNpmProvenance(pkg, controllerSha, request);
  }
  return {
    histories: {
      [js.project]: versions.filter((v) => v !== pkg.version).sort(),
    },
    artifacts: { [js.project]: artifact },
    present: [!!current, present],
  };
}
