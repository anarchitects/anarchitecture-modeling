import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkProjectGraph } from '../ci/check-project-graph.mjs';
import { checkCrateEdges } from '../proofs/nx-cargo/graph.mjs';

const core = 'modeling-core';
const meta = 'modeling-metamodel';
const coreNode = core + '-node';
const metaNode = meta + '-node';
const dir = mkdtempSync(join(tmpdir(), 'binding-graph-'));
const graphFile = join(dir, 'tasks.json');
const env = {
  ...process.env,
  NX_NO_CLOUD: 'true',
  NX_DAEMON: 'false',
  NX_ISOLATE_PLUGINS: 'false',
  NX_CACHE_PROJECT_GRAPH: 'true',
  NX_WORKSPACE_DATA_DIRECTORY: join(dir, 'workspace-data'),
};
function checkFileOwnership(graph) {
  const roots = Object.entries(graph.nodes).map(([name, { data }]) => [
    data.root,
    name,
  ]);
  assert.equal(
    new Set(roots.map(([root]) => root)).size,
    roots.length,
    'Unique project roots',
  );
  roots.sort(([a], [b]) => b.length - a.length);
  const { fileMap } = JSON.parse(
    readFileSync(join(env.NX_WORKSPACE_DATA_DIRECTORY, 'file-map.json')),
  );
  const owners = new Map();
  for (const [name, files] of Object.entries(fileMap.projectFileMap)) {
    for (const { file } of files) {
      assert.ok(!owners.has(file), 'Duplicate Nx owner for ' + file);
      owners.set(file, name);
    }
  }
  const tracked = execFileSync(
    'git',
    ['ls-files', '-z', '--', ...roots.map(([root]) => root)],
    { encoding: 'utf8' },
  )
    .split('\0')
    .filter(Boolean);
  for (const file of tracked) {
    const [, expected] = roots.find(([root]) => file.startsWith(root + '/'));
    assert.equal(owners.get(file), expected, file);
  }
  console.log(
    tracked.length,
    'tracked files matched their deepest project root across',
    roots.length,
    'projects',
  );
}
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
  checkProjectGraph(addonGraph.graph);
  checkFileOwnership(addonGraph.graph);
  assert.equal(
    addonGraph.graph.nodes[meta].data.targets['binding-install-check'].cache,
    false,
  );
  for (const capability of [core, meta]) {
    const archive = 'binding-candidate';
    const output = '{workspaceRoot}/dist/binding-candidates/' + capability;
    const target = addonGraph.graph.nodes[capability].data.targets[archive];
    assert.equal(target.cache, false);
    assert.deepEqual(target.outputs, [output]);
    assertSingleWriter(addonGraph.graph, output, capability + ':' + archive);
    for (const host of ['node', 'wasm']) {
      const owner = capability + '-' + host;
      const project = addonGraph.graph.nodes[owner].data;
      const target = host + '-build';
      const output = '{workspaceRoot}/dist/' + host + '-bindings/' + capability;
      assert.deepEqual(project.targets[target].outputs, [output]);
      assert.ok(project.tags.includes('lifecycle:unreleased'));
      assertSingleWriter(addonGraph.graph, output, owner + ':' + target);
    }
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
    ['packages/modeling-core/README.md', [core]],
    ['packages/modeling-metamodel/README.md', [meta]],
    ['packages/modeling-core/rust/src/lib.rs', [core, meta]],
    ['packages/modeling-metamodel/rust/src/lib.rs', [meta]],
    ['packages/modeling-core/bindings/wasm/adapter.mjs', [core]],
    ['packages/modeling-metamodel/bindings/wasm/adapter.mjs', [meta]],
    ['packages/modeling-core/bindings/wasm/src/lib.rs', [core]],
    ['packages/modeling-metamodel/bindings/wasm/src/lib.rs', [meta]],
    ['packages/modeling-core/bindings/napi/src/lib.rs', [core]],
    ['packages/modeling-metamodel/bindings/napi/src/lib.rs', [meta]],
    ['bindings/portable/js/metamodel/entry.mjs', [meta]],
    ['bindings/portable/core/validation.rs', [core, meta]],
    ['bindings/node/loader.mjs', [core, meta]],
    ['bindings/wasm/loader.mjs', [core, meta]],
    ['bindings/cargo-workspace.mjs', [core, meta]],
    ['Cargo.lock', [core, meta]],
    ['tools/binding-candidates/assemble.mjs', [core, meta]],
    ['tools/conformance/rust/Cargo.lock', []],
    ['README.md', []],
  ]) {
    assert.ok(existsSync(file), 'Missing affected fixture input ' + file);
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
    if (file === 'packages/modeling-core/rust/src/lib.rs') {
      assert.deepEqual(
        checkCrateEdges('.', env, graph, join(dir, 'cargo.json'), {
          requireBindings: true,
        }),
        [
          'modeling-core-node -> modeling-core-rust',
          'modeling-core-wasm -> modeling-core-rust',
          'modeling-metamodel-node -> modeling-core-rust',
          'modeling-metamodel-node -> modeling-metamodel-rust',
          'modeling-metamodel-wasm -> modeling-core-rust',
          'modeling-metamodel-wasm -> modeling-metamodel-rust',
          'modeling-metamodel-rust -> modeling-core-rust',
        ].sort(),
      );
      for (const [from, to] of [
        [core, meta],
        [core + '-rust', core],
        [core + '-rust', coreNode],
        [core + '-rust', core + '-wasm'],
        [meta + '-rust', metaNode],
        [meta + '-rust', meta + '-wasm'],
        [meta + '-rust', 'node-binding-reference'],
      ]) {
        const invalid = structuredClone(graph);
        invalid.dependencies[from].push({ target: to });
        assert.throws(() => checkProjectGraph(invalid), /Forbidden dependency/);
      }
    }
    const selected = Object.keys(tasks.dependencies);
    for (const project of [core, meta]) {
      const id = project + ':binding-candidate';
      assert.equal(
        selected.includes(id),
        expected.includes(project),
        file + ' / ' + id,
      );
      assert.deepEqual(
        tasks.dependencies[project + ':wasm-build']?.map((dep) => dep.id),
        expected.includes(project) ? [project + '-wasm:wasm-build'] : undefined,
        file + ' / ' + project + ' WASM delegation',
      );
      if (expected.includes(project)) {
        const prereqs = tasks.dependencies[id].map((d) => d.id).sort();
        assert.deepEqual(prereqs, [
          project + ':build',
          project + ':wasm-build',
        ]);
      }
    }
    console.log(file, '=>', expected.join(', '));
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
