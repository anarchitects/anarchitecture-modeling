import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { dirname, relative } from 'node:path';

// Compare Cargo's resolved local dependency IDs with independently declared
// Nx edges, using project roots to match crates across naming conventions.
export function checkCrateEdges(cwd, env, graph, metadataFile) {
  const metadata = JSON.parse(
    execFileSync('cargo', ['metadata', '--frozen', '--format-version', '1'], {
      cwd,
      env,
      encoding: 'utf8',
    }),
  );
  writeFileSync(metadataFile, JSON.stringify(metadata, null, 2) + '\n');
  const names = new Map();
  for (const id of metadata.workspace_members) {
    const pkg = metadata.packages.find((p) => p.id === id);
    const root = relative(metadata.workspace_root, dirname(pkg.manifest_path));
    const matches = Object.entries(graph.nodes).filter(
      ([, node]) => node.data.root === root,
    );
    assert.equal(matches.length, 1, 'Expected one Nx project for ' + root);
    names.set(id, matches[0][0]);
  }
  assert.equal(names.size, 2, 'Expected two Cargo workspace members');
  const projects = new Set(names.values());
  const edges = [];
  for (const node of metadata.resolve.nodes.filter((node) =>
    names.has(node.id),
  )) {
    const source = names.get(node.id);
    const cargo = node.deps
      .filter((dep) => names.has(dep.pkg))
      .map((dep) => names.get(dep.pkg))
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
