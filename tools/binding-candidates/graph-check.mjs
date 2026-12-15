import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkProjectGraph } from '../ci/check-project-graph.mjs';
import { checkCrateEdges } from '../proofs/nx-cargo/graph.mjs';

const core = 'modeling-core';
const meta = 'modeling-metamodel';
const coreNode = core + '-node';
const metaNode = meta + '-node';
const coreWasm = core + '-wasm';
const dir = mkdtempSync(join(tmpdir(), 'binding-graph-'));
const graphFile = join(dir, 'tasks.json');
const env = {
  ...process.env,
  NX_NO_CLOUD: 'true',
  NX_DAEMON: 'false',
  NX_ISOLATE_PLUGINS: 'false',
};
function assertSingleWriter(graph, output, expected) {
  const writers = [];
  for (const [name, { data }] of Object.entries(graph.nodes)) {
    for (const [target, config] of Object.entries(data.targets)) {
      if (config.outputs?.includes(output)) writers.push(name + ':' + target);
    }
  }
  assert.deepEqual(writers, [expected], output);
}

try {
  const fixture = 'node-binding-reference';
  const aggregate = fixture + ':build-node-addons';
  execFileSync('yarn', ['nx', 'run', aggregate, '--graph=' + graphFile], {
    env,
  });
  const addonGraph = JSON.parse(readFileSync(graphFile));
  const wasmProject = addonGraph.graph.nodes[coreWasm].data;
  assert.ok(wasmProject.tags.includes('lifecycle:unreleased'));
  assert.deepEqual(wasmProject.targets['wasm-build'].outputs, [
    '{workspaceRoot}/dist/wasm-bindings/modeling-core',
  ]);
  for (const capability of [core, meta]) {
    const owner = capability + '-node';
    const project = addonGraph.graph.nodes[owner].data;
    const output = '{workspaceRoot}/dist/node-bindings/' + capability;
    assert.deepEqual(project.targets['node-build'].outputs, [output]);
    assert.ok(project.tags.includes('lifecycle:unreleased'));
    assertSingleWriter(addonGraph.graph, output, owner + ':node-build');
    const wasm = capability + '-wasm';
    const wasmOwner = Object.hasOwn(addonGraph.graph.nodes, wasm)
      ? wasm
      : capability;
    assertSingleWriter(
      addonGraph.graph,
      '{workspaceRoot}/dist/wasm-bindings/' + capability,
      wasmOwner + ':wasm-build',
    );
  }
  assert.deepEqual(
    addonGraph.tasks.dependencies[aggregate].map((dep) => dep.id).sort(),
    [fixture, coreNode, metaNode].map((name) => name + ':node-build').sort(),
    'Schedule each registered Node producer and the fixture fallback',
  );
  for (const name of ['build-node-addons', 'node-build']) {
    const target = addonGraph.graph.nodes[fixture].data.targets[name];
    assert.equal(target.cache, false);
    assert.deepEqual(
      target.outputs,
      [],
      'The fixture must not claim private project outputs',
    );
  }
  for (const [file, expected] of [
    ['crates/modeling-core/src/lib.rs', [core, meta]],
    ['crates/modeling-metamodel/src/lib.rs', [meta]],
    ['packages/modeling-core/bindings/wasm/adapter.mjs', [core]],
    ['packages/modeling-metamodel/bindings/wasm/adapter.mjs', [meta]],
    ['packages/modeling-core/bindings/wasm/src/lib.rs', [core]],
    ['packages/modeling-metamodel/bindings/wasm/src/lib.rs', [meta]],
    ['bindings/node/core/src/lib.rs', [core]],
    ['bindings/node/metamodel/src/lib.rs', [meta]],
    ['bindings/portable/js/metamodel/entry.mjs', [meta]],
    ['bindings/wasm/loader.mjs', [core, meta]],
    ['bindings/cargo-workspace.mjs', [core, meta]],
    ['Cargo.lock', [core, meta]],
    ['tools/binding-candidates/assemble.mjs', [core, meta]],
  ]) {
    execFileSync(
      'yarn',
      [
        'nx',
        'affected',
        '-t',
        'binding-candidate',
        '--files',
        file,
        '--graph=' + graphFile,
      ],
      { env },
    );
    const { graph, tasks } = JSON.parse(readFileSync(graphFile));
    checkProjectGraph(graph);
    if (file === 'crates/modeling-core/src/lib.rs') {
      assert.deepEqual(
        checkCrateEdges('.', env, graph, join(dir, 'cargo.json'), {
          requireBindings: true,
        }),
        [
          'modeling-core-node -> rust-modeling-core',
          'modeling-core-wasm -> rust-modeling-core',
          'modeling-metamodel-node -> rust-modeling-core',
          'modeling-metamodel-node -> rust-modeling-metamodel',
          'rust-modeling-metamodel -> rust-modeling-core',
        ],
      );
      for (const [from, to] of [
        [core, meta],
        ['rust-' + core, core],
        ['rust-' + core, coreNode],
        ['rust-' + core, coreWasm],
        ['rust-' + meta, metaNode],
        ['rust-' + meta, 'node-binding-reference'],
      ]) {
        const invalid = structuredClone(graph);
        invalid.dependencies[from].push({ target: to });
        assert.throws(() => checkProjectGraph(invalid), /Forbidden dependency/);
      }
    }
    const coreBuild = tasks.dependencies[core + ':wasm-build'];
    assert.deepEqual(
      coreBuild?.map((dep) => dep.id),
      expected.includes(core) ? [coreWasm + ':wasm-build'] : undefined,
      file + ' / core WASM delegation',
    );
    const selected = Object.keys(tasks.dependencies);
    for (const project of [core, meta]) {
      const id = project + ':binding-candidate';
      assert.equal(
        selected.includes(id),
        expected.includes(project),
        file + ' / ' + id,
      );
      assert.equal(
        selected.includes(project + ':wasm-build'),
        expected.includes(project),
        file + ' / wasm-build',
      );
      if (expected.includes(project)) {
        const prereqs = tasks.dependencies[id].map((d) => d.id).sort();
        assert.deepEqual(prereqs, [
          project + ':build',
          project + ':wasm-build',
        ]);
        assert.deepEqual(
          graph.nodes[project].data.targets['binding-candidate'].outputs,
          ['{workspaceRoot}/dist/binding-candidates/' + project],
        );
      }
    }
    console.log(file, '=>', expected.join(', '));
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
