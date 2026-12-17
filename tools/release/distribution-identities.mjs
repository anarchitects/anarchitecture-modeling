import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { dirname, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createProjectGraphAsync } from '@nx/devkit';
import { cargoHistory, cargoProjects } from './cargo-history.mjs';

// Join the two tools' ownership records by manifest location.
export function distributionIdentities(graph, cargo) {
  const crates = cargo.packages.filter((pkg) =>
    cargo.workspace_members.includes(pkg.id),
  );
  const defaults = crates.filter((pkg) =>
    cargo.workspace_default_members.includes(pkg.id),
  );
  assert.equal(
    defaults.length,
    2,
    'Expected the two semantic crates as defaults',
  );
  for (const pkg of crates.filter((pkg) => !defaults.includes(pkg)))
    assert.deepEqual(pkg.publish, [], pkg.name + ' must stay private');
  const [core, metamodel] = cargoProjects.map((project) => {
    const root = graph.nodes[project]?.data.root;
    const crate = defaults.find(
      (pkg) =>
        relative(cargo.workspace_root, dirname(pkg.manifest_path)) === root,
    );
    assert.ok(crate, 'Nx/Cargo manifest mapping for ' + project);
    return crate;
  });
  const [coreProject, metaProject] = cargoProjects;
  const coreHistory = cargoHistory(coreProject, core.name);
  const metaHistory = cargoHistory(metaProject, metamodel.name);
  assert.equal(
    coreHistory.tagPattern,
    metaHistory.tagPattern,
    'Mixed Cargo distribution histories',
  );
  assert.deepEqual(
    core.dependencies,
    [],
    'Semantic core must remain independent',
  );
  assert.deepEqual(
    metamodel.dependencies.map((dep) => [
      dep.name,
      dep.path,
      dep.rename ?? null,
    ]),
    [[core.name, dirname(core.manifest_path), null]],
    'Metamodel must resolve the workspace core',
  );
  const units = [];
  for (const [name, project, crate, history] of [
    ['modeling-core', coreProject, core, coreHistory],
    ['modeling-metamodel', metaProject, metamodel, metaHistory],
  ]) {
    const npm = graph.nodes[name]?.data;
    assert.equal(npm?.metadata?.js?.packageName, '@anarchitects/' + name);
    units.push({
      project: name,
      registry: 'npm',
      name: npm.metadata.js.packageName,
      root: npm.root,
      sourceVersion: npm.metadata.js.packageVersion,
    });
    units.push({
      project,
      registry: 'crates.io',
      name: crate.name,
      root: graph.nodes[project].data.root,
      sourceVersion: crate.version,
      ...history,
    });
  }
  return units;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const cargo = JSON.parse(
    execFileSync(
      'cargo',
      ['metadata', '--format-version', '1', '--frozen', '--no-deps'],
      { encoding: 'utf8' },
    ),
  );
  console.log(
    JSON.stringify(
      distributionIdentities(await createProjectGraphAsync(), cargo),
      null,
      2,
    ),
  );
}
