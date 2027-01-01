import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { dirname, relative, sep } from 'node:path';

import { semanticCrates } from '../../../bindings/cargo-workspace.mjs';

export function readCargoMetadata(cwd, env, metadataFile) {
  const metadata = JSON.parse(
    execFileSync('cargo', ['metadata', '--frozen', '--format-version', '1'], {
      cwd,
      env,
      encoding: 'utf8',
    }),
  );
  writeFileSync(metadataFile, JSON.stringify(metadata, null, 2) + '\n');
  return metadata;
}

// The historical Nx proof can also replay the original semantic-only workspace.
export function checkCrateEdges(
  cwd,
  env,
  graph,
  metadataFile,
  { requireBindings = false } = {},
) {
  const metadata = readCargoMetadata(cwd, env, metadataFile);
  const packages = new Map(metadata.packages.map((pkg) => [pkg.id, pkg]));
  const members = new Set(metadata.workspace_members);
  const namesOf = (ids) => ids.map((id) => packages.get(id).name).sort();
  const pair = semanticCrates(namesOf(metadata.workspace_default_members));
  const core = pair['modeling-core'];
  const semantic = [core, pair['modeling-metamodel']];
  const adapterEdges = {
    'modeling-core-node': [core],
    'modeling-core-wasm': [core],
    'modeling-metamodel-node': semantic,
    'modeling-metamodel-wasm': semantic,
  };
  assert.deepEqual(
    namesOf(metadata.workspace_default_members),
    semantic,
    'Expected semantic defaults',
  );
  const workbench = 'anarchitects-modeling-workbench';
  const authoring = graph.nodes['modeling-workbench-rust'] ? [workbench] : [];
  for (const name of ['modeling-workbench-node', 'modeling-workbench-wasm']) {
    if (graph.nodes[name]) adapterEdges[name] = [...semantic, workbench];
  }
  if (requireBindings) {
    assert.deepEqual(
      namesOf([...members]),
      [...semantic, ...Object.keys(adapterEdges), ...authoring].sort(),
      'Product workspace membership',
    );
  }

  for (const node of metadata.resolve.nodes.filter((node) =>
    members.has(node.id),
  )) {
    const pkg = packages.get(node.id);
    const dependencies = node.deps.map((dep) => dep.pkg);
    if (authoring.includes(pkg.name)) {
      assert.deepEqual(pkg.publish, [], 'Workbench must stay private');
      assert.deepEqual(
        namesOf(dependencies),
        semantic,
        'Workbench must depend only on Core and Metamodel',
      );
    } else if (Object.hasOwn(adapterEdges, pkg.name)) {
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
  }
  return compareWorkspaceEdges(
    metadata,
    graph,
    requireBindings ? [] : Object.keys(adapterEdges),
  );
}

// The conformance fixture uses synthetic crate names and deliberately reversed edges.
export function compareWorkspaceEdges(metadata, graph, allowUnregistered = []) {
  const members = new Set(metadata.workspace_members);
  const nxNames = new Map();
  for (const pkg of metadata.packages.filter((p) => members.has(p.id))) {
    const root = relative(metadata.workspace_root, dirname(pkg.manifest_path))
      .split(sep)
      .join('/');
    const owner = Object.entries(graph.nodes).find(
      ([, node]) => node.data.root === root,
    );
    if (owner) nxNames.set(pkg.id, owner[0]);
    else
      assert.ok(
        allowUnregistered.includes(pkg.name),
        'Missing Nx project for ' + root,
      );
  }
  const projects = new Set(nxNames.values());
  const edges = [];
  for (const node of metadata.resolve.nodes.filter((node) =>
    members.has(node.id),
  )) {
    const dependencies = node.deps.map((dep) => dep.pkg);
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
