import assert from 'node:assert/strict';
import test from 'node:test';
import { distributionIdentities } from './distribution-identities.mjs';

test('only a complete matching Cargo pair can select a new history', () => {
  const graph = { nodes: {} };
  const members = ['modeling-core', 'modeling-metamodel'];
  const packages = members.map((id) => {
    const root = 'packages/' + id;
    const js = { packageName: '@anarchitects/' + id, packageVersion: '0.1.0' };
    graph.nodes[id] = { data: { root, metadata: { js } } };
    graph.nodes[id + '-rust'] = { data: { root: root + '/rust' } };
    return {
      id,
      name: id,
      manifest_path: '/workspace/' + root + '/rust/Cargo.toml',
      version: '0.0.1',
      dependencies: [],
    };
  });
  const [core, meta] = packages;
  const dep = {
    name: core.name,
    path: '/workspace/packages/modeling-core/rust',
  };
  meta.dependencies.push(dep);
  const resolve = () =>
    distributionIdentities(graph, {
      workspace_root: '/workspace',
      workspace_members: members,
      workspace_default_members: members,
      packages: [meta, core],
    });
  const original = resolve();
  core.name = dep.name = 'anarchitects-modeling-core';
  assert.throws(resolve, /Mixed Cargo distribution histories/);
  meta.name = 'anarchitects-modeling-metamodel';
  const branded = resolve();
  assert.deepEqual(
    branded.map((u) => u.project),
    original.map((u) => u.project),
  );
  assert.deepEqual(
    branded.filter((u) => u.registry === 'npm'),
    original.filter((u) => u.registry === 'npm'),
  );
  dep.name = 'modeling-core';
  assert.throws(resolve, /Metamodel must resolve the workspace core/);
  core.name = meta.name;
  assert.throws(resolve, /Unexpected crate for modeling-core-rust/);
});
