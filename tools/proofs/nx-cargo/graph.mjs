import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { dirname, relative } from 'node:path';

const core = 'modeling-core';
const metamodel = 'modeling-metamodel';
const semantic = [core, metamodel];
const adapterEdges = {
  'modeling-core-node': [core],
  'modeling-core-wasm': [core],
  'modeling-metamodel-node': semantic,
  'modeling-metamodel-wasm': semantic,
};

// The historical Nx proof can also replay the original semantic-only workspace.
export function checkCrateEdges(
  cwd,
  env,
  graph,
  metadataFile,
  { requireBindings = false } = {},
) {
  const metadata = JSON.parse(
    execFileSync('cargo', ['metadata', '--frozen', '--format-version', '1'], {
      cwd,
      env,
      encoding: 'utf8',
    }),
  );
  writeFileSync(metadataFile, JSON.stringify(metadata, null, 2) + '\n');
  const packages = new Map(metadata.packages.map((pkg) => [pkg.id, pkg]));
  const members = new Set(metadata.workspace_members);
  const namesOf = (ids) => ids.map((id) => packages.get(id).name).sort();
  assert.deepEqual(
    namesOf(metadata.workspace_default_members),
    semantic,
    'Expected semantic defaults',
  );
  if (requireBindings) {
    assert.deepEqual(
      namesOf([...members]),
      [...semantic, ...Object.keys(adapterEdges)].sort(),
      'Product workspace membership',
    );
  }

  const nxNames = new Map();
  for (const id of members) {
    const pkg = packages.get(id);
    const root = relative(metadata.workspace_root, dirname(pkg.manifest_path));
    const owner = Object.entries(graph.nodes).find(
      ([, node]) => node.data.root === root,
    );
    if (owner) nxNames.set(id, owner[0]);
    else
      assert.ok(
        !requireBindings && Object.hasOwn(adapterEdges, pkg.name),
        'Missing Nx project for ' + root,
      );
  }
  const projects = new Set(nxNames.values());
  const edges = [];
  for (const node of metadata.resolve.nodes.filter((node) =>
    members.has(node.id),
  )) {
    const pkg = packages.get(node.id);
    const dependencies = node.deps.map((dep) => dep.pkg);
    if (Object.hasOwn(adapterEdges, pkg.name)) {
      assert.deepEqual(pkg.publish, [], pkg.name + ' must stay private');
      assert.deepEqual(
        namesOf(dependencies.filter((id) => members.has(id))),
        adapterEdges[pkg.name],
        pkg.name + ' semantic dependencies',
      );
    } else {
      assert.ok(
        semantic.includes(pkg.name),
        'Unexpected product member: ' + pkg.name,
      );
      assert.deepEqual(
        namesOf(dependencies),
        pkg.name === core ? [] : [core],
        pkg.name + ' must depend only on native semantics',
      );
    }
    const source = nxNames.get(node.id);
    if (!source) continue; // Earlier revisions had partially registered adapters.
    const cargo = dependencies
      .filter((id) => nxNames.has(id))
      .map((id) => nxNames.get(id))
      .sort();
    const nx = graph.dependencies[source]
      .map((edge) => edge.target)
      .filter((target) => projects.has(target))
      .sort();
    assert.deepEqual(nx, cargo, 'Cargo/Nx edge mismatch at ' + source);
    edges.push(...cargo.map((target) => source + ' -> ' + target));
  }
  return edges.sort();
}
