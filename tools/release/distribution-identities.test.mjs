import assert from 'node:assert/strict';
import test from 'node:test';
import {
  semanticCrates,
  nodeSourceRoots,
} from '../../bindings/cargo-workspace.mjs';
import { distributionIdentities } from './distribution-identities.mjs';

test('bindings map both Cargo histories to the same npm capabilities', () => {
  const core = 'modeling-core',
    meta = 'modeling-metamodel';
  const manifests = {
    'modeling-core-node': 'core/napi/Cargo.toml',
    'modeling-metamodel-node': 'meta/napi/Cargo.toml',
    'modeling-core-wasm': 'core/wasm/Cargo.toml',
    'modeling-metamodel-wasm': 'meta/wasm/Cargo.toml',
  };
  for (const prefix of ['', 'anarchitects-']) {
    const pair = {
      ...manifests,
      [prefix + meta]: 'meta/rust/Cargo.toml',
      [prefix + core]: 'core/rust/Cargo.toml',
    };
    assert.deepEqual(semanticCrates(Object.keys(pair)), {
      [core]: prefix + core,
      [meta]: prefix + meta,
    });
    assert.deepEqual(nodeSourceRoots(pair), [
      'core/rust',
      'meta/rust',
      'core/napi',
      'meta/napi',
      'bindings/node',
      'bindings/portable',
    ]);
  }
  for (const names of [
    Object.keys(manifests),
    [core, 'anarchitects-' + meta],
    ['anarchitects-' + core, meta],
    [core, core],
    [core, meta, 'anarchitects-' + core],
  ])
    assert.throws(() => semanticCrates(names), /complete semantic crate pair/);
});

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
