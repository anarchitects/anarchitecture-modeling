import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { dirname, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createProjectGraphAsync } from '@nx/devkit';

// Join the two tools' ownership records by manifest location. An Nx project
// name is also its tag namespace; the Cargo and npm names can differ from it.
export function distributionIdentities(graph, cargo) {
  const crates = cargo.packages.filter((pkg) =>
    cargo.workspace_members.includes(pkg.id),
  );
  const capabilities = ['modeling-core', 'modeling-metamodel'];
  assert.deepEqual(
    crates
      .filter((pkg) => cargo.workspace_default_members.includes(pkg.id))
      .map((pkg) => pkg.name)
      .sort(),
    capabilities,
    'Expected the two semantic crates as defaults',
  );
  for (const pkg of crates.filter((pkg) => !capabilities.includes(pkg.name)))
    assert.deepEqual(pkg.publish, [], pkg.name + ' must stay private');
  const core = crates.find((pkg) => pkg.name === 'modeling-core');
  const metamodel = crates.find((pkg) => pkg.name === 'modeling-metamodel');
  assert.deepEqual(
    core.dependencies,
    [],
    'Semantic core must remain independent',
  );
  assert.deepEqual(
    metamodel.dependencies.map((dep) => [dep.name, dep.path]),
    [[core.name, dirname(core.manifest_path)]],
    'Metamodel must resolve the workspace core',
  );
  const units = [];
  for (const name of capabilities) {
    const npm = graph.nodes[name]?.data;
    assert.equal(npm?.metadata?.js?.packageName, '@anarchitects/' + name);
    units.push({
      project: name,
      registry: 'npm',
      name: npm.metadata.js.packageName,
      root: npm.root,
      sourceVersion: npm.metadata.js.packageVersion,
    });

    const project = name + '-rust';
    const crate = crates.find((pkg) => pkg.name === name);
    const root = relative(cargo.workspace_root, dirname(crate.manifest_path));
    assert.equal(
      graph.nodes[project]?.data.root,
      root,
      'Nx/Cargo manifest mapping for ' + project,
    );
    units.push({
      project,
      registry: 'crates.io',
      name,
      root,
      sourceVersion: crate.version,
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
