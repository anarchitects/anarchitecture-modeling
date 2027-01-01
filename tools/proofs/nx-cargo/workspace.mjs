// Exercise a committed workspace in a clean clone. All changes,
// commits, caches and deleted build outputs belong to this temporary checkout.
import assert from 'node:assert/strict';
import { execFileSync, execSync } from 'node:child_process';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  checkProjectGraph,
  checkRustIntegration,
  nativeCacheHosts,
} from '../../ci/check-project-graph.mjs';
import { checkCrateEdges } from './graph.mjs';
import { nativeArtifacts } from './artifacts.mjs';

const repo = fileURLToPath(new URL('../../../', import.meta.url));
// The native matrix exercises HEAD without the POSIX test and wrapper fixtures.
const native = process.argv[2] === '--native';
const base = native
  ? execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: repo,
      encoding: 'utf8',
    }).trim()
  : (process.argv[2] ?? '52b81910c33fc8a672e7ffe662694a715a733b3e');
assert.match(base, /^[a-f0-9]{40}$/);
const scratch = realpathSync(
  mkdtempSync(join(tmpdir(), 'modeling-cargo-proof-')),
);
const cwd = join(scratch, 'checkout');
const evidence = join(scratch, 'evidence');
mkdirSync(evidence);
console.log('Evidence directory:', evidence);
// Git for Windows rejects Node's null device path as a config file.
const gitConfig = join(scratch, 'empty.gitconfig');
writeFileSync(gitConfig, '');
const env = {
  // Keep the native SDK and runner environment available on all hosts.
  ...(native ? process.env : {}),
  HOME: process.env.HOME,
  PATH: process.env.PATH,
  // The final CI replay also builds Node addons with the selected Apple SDK.
  DEVELOPER_DIR: process.env.DEVELOPER_DIR,
  CI: 'true',
  NO_COLOR: '1',
  NX_DAEMON: 'false',
  NX_ISOLATE_PLUGINS: 'false',
  NX_NO_CLOUD: 'true',
  NX_DISABLE_REMOTE_CACHE: 'true',
  NX_TUI: 'false',
  NX_CACHE_DIRECTORY: join(scratch, 'cache'),
  NX_WORKSPACE_DATA_DIRECTORY: join(scratch, 'nx-data'),
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_CONFIG_GLOBAL: gitConfig,
  GIT_AUTHOR_NAME: 'Foundation fixture',
  GIT_COMMITTER_NAME: 'Foundation fixture',
  GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
  GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
  GIT_AUTHOR_DATE: '2000-01-01T00:00:00Z',
  GIT_COMMITTER_DATE: '2000-01-01T00:00:00Z',
};
const run = (binary, args, extra = {}, stdio) =>
  execFileSync(binary, args, {
    cwd,
    stdio,
    env: { ...env, ...extra },
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    timeout: 180000,
  }).trim();
const git = (...args) => run('git', args);
execFileSync(
  'git',
  ['clone', '--quiet', '--no-local', '--no-checkout', repo, cwd],
  { env },
);
git('checkout', '--quiet', '--detach', base);
git('remote', 'remove', 'origin');
const save = (name, value) => writeFileSync(join(evidence, name), value + '\n');
save(
  'install.log',
  execSync('corepack yarn install --immutable', {
    cwd,
    env,
    encoding: 'utf8',
    timeout: 180000,
  }),
);
// Invoke the installed Nx CLI directly so arguments never pass through .cmd.
const nxRoot = join(cwd, 'node_modules/nx');
const cli = join(
  nxRoot,
  JSON.parse(readFileSync(join(nxRoot, 'package.json'))).bin.nx,
);
const runNx = (args, extra, stdio) =>
  run(process.execPath, [cli, ...args], extra, stdio);
const nx = (...args) => runNx(args);
const graphFile = join(evidence, 'graph.json');
const binding = 'node-binding-reference';
const actions = [
  'cargo-build',
  'cargo-build-release',
  ...(native ? [] : ['cargo-test']),
  'binding-check',
];
// Method Packs also have a binding-check, independent of the native probe.
const nativeOnly = '--exclude=method-pack-*';
nx('show', 'projects', '--json');
nx('run-many', '-t', ...actions, nativeOnly, '--graph=' + graphFile);
const { graph, tasks } = JSON.parse(readFileSync(graphFile));
// Replay the identities declared by the selected revision, including older layouts.
const semantic = (type) =>
  Object.values(graph.nodes).find(
    ({ data }) =>
      data.tags?.includes('type:' + type) && data.targets?.['cargo-build'],
  ).name;
const core = semantic('core');
const meta = semantic('metamodel');
// The proof can also replay commits from before each adapter was registered.
const nodeOwners = [
  'modeling-core-node',
  'modeling-metamodel-node',
  'modeling-workbench-node',
].filter((name) => graph.nodes[name]);
const wasmOwners = [
  'modeling-core-wasm',
  'modeling-metamodel-wasm',
  'modeling-workbench-wasm',
].filter((name) => graph.nodes[name]);
const authoring = graph.nodes['modeling-workbench-rust']
  ? ['modeling-workbench-rust']
  : [];
const adapters = [...nodeOwners, ...wasmOwners];
const workbenchAdapters = adapters.filter((name) =>
  name.startsWith('modeling-workbench-'),
);
const workbenchConsumers = graph.nodes['modeling-workbench']
  ? ['modeling-workbench']
  : [];
const metamodelAdapters = adapters.filter(
  (name) => !name.startsWith('modeling-core-'),
);
assert.deepEqual(
  checkCrateEdges(cwd, env, graph, join(evidence, 'cargo-metadata.json')),
  [
    ...adapters.map((name) => name + ' -> ' + core),
    ...metamodelAdapters.map((name) => name + ' -> ' + meta),
    ...workbenchAdapters.map((name) => name + ' -> modeling-workbench-rust'),
    ...authoring.flatMap((name) => [
      name + ' -> ' + core,
      name + ' -> ' + meta,
    ]),
    meta + ' -> ' + core,
  ].sort(),
);
assert.deepEqual(
  graph.dependencies[binding].map((e) => [e.target, e.type]).sort(),
  [
    ['modeling-metamodel', 'static'],
    [meta, 'implicit'],
  ],
);
const expectedTasks = {
  [binding + ':binding-check']: [meta + ':cargo-build'],
  [meta + ':cargo-build']: [core + ':cargo-build'],
  [meta + ':cargo-build-release']: [core + ':cargo-build-release'],
  [core + ':cargo-build']: [],
  [core + ':cargo-build-release']: [],
};
if (!native) {
  expectedTasks[meta + ':cargo-test'] = [core + ':cargo-build'];
  expectedTasks[core + ':cargo-test'] = [];
}
// Keep the seven public tasks for historical replays. A staged build moves
// the same-profile prerequisites to its fresh input check.
const staged =
  graph.nodes[core].data.targets['cargo-build'].executor ===
  '@anarchitects/nx-rust:stage';
const compile = (id) => (staged ? id + '-compile' : id);
const freshStages = new Set();
if (native) {
  assert.ok(staged);
  checkProjectGraph(graph);
  checkRustIntegration(graph);
}
const host = /^host: (\S+)/m.exec(run('rustc', ['-vV']))[1];
if (native && process.argv[3]) assert.equal(host, process.argv[3]);
const cacheable = !staged || nativeCacheHosts.has(host);
console.log(host, cacheable ? 'local compilation cache' : 'fresh compilation');
if (staged) {
  for (const project of [core, meta]) {
    for (const target of ['cargo-build', 'cargo-build-release']) {
      const id = project + ':' + target;
      expectedTasks[id + '-check'] = expectedTasks[id];
      expectedTasks[compile(id)] = [id + '-check'];
      expectedTasks[id] = [compile(id)];
      freshStages.add(id + '-check');
      freshStages.add(id);
      const data = graph.nodes[project].data;
      assert.equal(data.metadata.nxRust.staged[target + '-compile'].host, host);
      assert.equal(data.targets[target + '-compile'].cache, cacheable);
      if (!cacheable) freshStages.add(compile(id));
    }
  }
}
assert.deepEqual(
  Object.fromEntries(
    Object.entries(tasks.dependencies).map(([id, deps]) => [
      id,
      deps.map((d) => d.id),
    ]),
  ),
  expectedTasks,
);
for (const target of [
  'registry-contract-check',
  'package-check',
  'boundary-check',
])
  assert.equal(
    graph.nodes['modeling-metamodel'].data.targets[target].cache,
    false,
  );
assert.equal(graph.nodes[binding].data.targets['binding-check'].cache, false);
console.log(
  'Cargo/Nx projects and edges, native/consumer task prerequisites and fresh-state targets passed',
);

if (!native && graph.nodes[core].data.metadata?.nxRust) {
  // Plugins #792. Start each discovery cold and avoid Cargo's flag precedence
  // masking one bad setting with another.
  const overrides = {
    RUSTFLAGS: '--invalid-proof-flag',
    CARGO_ENCODED_RUSTFLAGS: '--cfg\x1fproof\x1f--invalid-proof-flag',
    RUSTC_WRAPPER: join(scratch, 'missing-wrapper'),
    RUSTC_WORKSPACE_WRAPPER: join(scratch, 'missing-workspace-wrapper'),
  };
  for (const [key, value] of Object.entries(overrides)) {
    const file = join(evidence, key + '.json');
    const extra = {
      [key]: value,
      NX_WORKSPACE_DATA_DIRECTORY: join(scratch, 'nx-' + key),
    };
    // Nx can serialize a partial graph even when a plugin fails.
    const names = runNx(['show', 'projects', '--json'], extra);
    assert.deepEqual(
      JSON.parse(names).sort(),
      Object.keys(graph.nodes).sort(),
      key,
    );
    runNx(['graph', '--file=' + file], extra);
    const actual = JSON.parse(readFileSync(file)).graph;
    assert.deepEqual(actual.nodes, graph.nodes, key);
    assert.deepEqual(actual.dependencies, graph.dependencies, key);
    console.log(key, 'preserved the project graph');
  }

  // Both the explicit Node producer and inferred checks inherit build settings.
  // Observe the flags at rustc itself, not just in a producer receipt.
  const wrapper = join(scratch, 'rustc-wrapper');
  const trace = join(evidence, 'compiler.log');
  writeFileSync(
    wrapper,
    '#!/bin/sh\nprintf "%s\\n" "$*" >> "$PROOF_TRACE"\nexec "$@"\n',
    { mode: 0o755 },
  );
  save(
    'node-build.log',
    runNx(['run', 'modeling-core-node:node-build'], {
      RUSTFLAGS: '--cfg=nx_discovery_probe',
      RUSTC_WORKSPACE_WRAPPER: wrapper,
      PROOF_TRACE: trace,
    }),
  );
  assert.match(
    readFileSync(trace, 'utf8'),
    /--crate-name modeling_core_node .*--cfg=nx_discovery_probe/,
  );
  save(
    'cargo-check.log',
    runNx(['run', core + ':cargo-check'], {
      CARGO_ENCODED_RUSTFLAGS: '--cfg\x1fnx_encoded_probe',
      RUSTC_WRAPPER: wrapper,
      PROOF_TRACE: trace,
    }),
  );
  assert.match(
    readFileSync(trace, 'utf8'),
    /--crate-name anarchitects_modeling_core .*--cfg nx_encoded_probe/,
  );
  console.log(
    'Node build and Cargo check passed caller flags to compiler wrappers.',
  );
}

const coreRoot = graph.nodes[core].data.root;
const metaRoot = graph.nodes[meta].data.root;
const coreFile = coreRoot + '/src/lib.rs';
const probeFile = metaRoot + '/examples/binding_probe.rs';
const comparisons = [];
const packaging =
  graph.nodes['modeling-core'].data.targets['binding-candidate'];
const coreConsumers = packaging ? ['modeling-core', 'modeling-metamodel'] : [];
const metaConsumers = packaging ? ['modeling-metamodel'] : [];
// Method Pack tests read semantic sources directly, but never the example.
const packs = Object.keys(graph.nodes).filter((name) =>
  name.startsWith('method-pack-'),
);
const affectedCases = [
  [
    coreFile,
    [
      core,
      meta,
      binding,
      ...coreConsumers,
      ...adapters,
      ...packs,
      ...workbenchConsumers,
      ...authoring,
    ],
  ],
  [
    probeFile,
    [
      meta,
      binding,
      ...metaConsumers,
      ...authoring,
      ...workbenchConsumers,
      // Only Core WASM is independent of Metamodel.
      ...adapters.filter((name) => name !== 'modeling-core-wasm'),
    ],
  ],
  ...authoring.map((name) => [
    graph.nodes[name].data.root + '/src/lib.rs',
    [name, ...workbenchAdapters, ...workbenchConsumers],
  ]),
  ['README.md', []],
];
for (const [file, expected] of native ? [] : affectedCases) {
  git('checkout', '--quiet', '--detach', base);
  appendFileSync(join(cwd, file), '\n');
  git('add', '--', file);
  git('commit', '--quiet', '-m', 'fixture: change ' + file);
  const head = git('rev-parse', 'HEAD');
  const actual = JSON.parse(
    nx(
      'show',
      'projects',
      '--affected',
      '--base=' + base,
      '--head=' + head,
      '--json',
    ),
  ).sort();
  assert.deepEqual(actual, expected.sort(), file);
  comparisons.push({ file, base, head, affected: actual });
  console.log('Affected:', file, base, head, JSON.stringify(actual));
}
save('affected.json', JSON.stringify(comparisons, null, 2));
git('checkout', '--quiet', '--detach', base);

const { crates, outputs, digests, sha, probePath } = nativeArtifacts(
  cwd,
  join(evidence, 'cargo-metadata.json'),
  coreRoot,
  metaRoot,
);
function profile(label, targets, extra = {}) {
  const traceFile = join(evidence, label + '.json');
  save(
    label + '.log',
    runNx(
      [
        'run-many',
        '-t',
        ...targets,
        nativeOnly,
        '--parallel=6',
        '--outputStyle=static',
      ],
      { ...extra, NX_PROFILE: traceFile },
    ),
  );
  const trace = JSON.parse(readFileSync(traceFile)).filter((e) => e.ph === 'X');
  const selected = new Set(
    Object.keys(expectedTasks).filter((id) =>
      targets.includes(id.split(':')[1]),
    ),
  );
  for (const id of selected)
    for (const dep of expectedTasks[id]) selected.add(dep);
  assert.deepEqual(
    trace.map((event) => event.name).sort(),
    [...selected].sort(),
    label,
  );
  console.log(
    label,
    trace
      .map((e) => e.name + '=' + e.args.status)
      .sort()
      .join(', '),
  );
  return trace;
}
function statuses(trace, expectedFresh) {
  const fresh = trace
    .filter((e) => e.args.status === 'success')
    .map((e) => e.name)
    .sort();
  const required = new Set(expectedFresh);
  for (const event of trace)
    if (freshStages.has(event.name)) required.add(event.name);
  assert.deepEqual(fresh, [...required].sort());
  for (const event of trace.filter((e) => e.args.status !== 'success'))
    assert.match(event.args.status, /^local-cache(?:-kept-existing)?$/);
}
const cold = profile('cold', actions);
statuses(cold, Object.keys(expectedTasks));
assert.ok(
  cold.some((a) =>
    cold.some(
      (b) =>
        a.tid !== b.tid &&
        a.ts < b.ts + b.dur &&
        b.ts < a.ts + a.dur &&
        a.name.endsWith(compile(':cargo-build')) &&
        b.name.endsWith(compile(':cargo-build-release')),
    ),
  ),
  'Expected overlapping dev and release builds',
);
const baseline = digests();
for (const file of outputs.filter((file) => file.includes('/dev/'))) {
  assert.notEqual(
    baseline[file],
    baseline[file.replace('/dev/', '/release/')],
    file,
  );
}
save('outputs.json', JSON.stringify(baseline, null, 2));
statuses(profile('warm', actions), [binding + ':binding-check']);
if (cacheable) assert.deepEqual(digests(), baseline);
for (const dir of [coreRoot + '/dist', metaRoot + '/dist', 'tmp/cargo'])
  rmSync(join(cwd, dir), { recursive: true, force: true });
statuses(profile('restored', actions), [binding + ':binding-check']);
const restored = digests();
if (cacheable) assert.deepEqual(restored, baseline);
for (const profile of ['dev', 'release'])
  assert.equal(
    run(join(cwd, probePath(profile)), []),
    crates['modeling-metamodel'],
  );
console.log(
  cacheable
    ? 'Six artifact SHA-256 digests restored.'
    : 'Six artifacts rebuilt fresh.',
  probePath('release'),
);
assert.equal(
  existsSync(join(cwd, 'tmp/cargo')),
  false,
  'Restoration reran a Cargo task',
);

const builds = [core, meta].map((project) => compile(project + ':cargo-build'));
const singleBuild = ['cargo-build'];
for (const [label, file, addition, fresh] of [
  ['core-source', coreFile, '\n// Changed core input.\n', builds],
  [
    'default-feature',
    coreRoot + '/Cargo.toml',
    '\n[features]\ndefault = ["proof"]\nproof = []\n',
    builds,
  ],
  [
    'crate-manifest',
    metaRoot + '/Cargo.toml',
    '\n# Reviewed crate metadata.\n',
    !staged &&
    JSON.parse(readFileSync(join(cwd, 'nx.json'))).namedInputs?.productManifests
      ? builds
      : [builds[1]],
  ],
  [
    'workspace-profile',
    'Cargo.toml',
    '\n[profile.dev]\nopt-level = 1\n',
    builds,
  ],
  ['lock', 'Cargo.lock', '\n# Changed resolution input.\n', builds],
  [
    'toolchain',
    'rust-toolchain.toml',
    '\n# Changed pin file, same installed compiler.\n',
    builds,
  ],
  [
    'cargo-config',
    '.cargo/config.toml',
    '\n# Changed Cargo configuration input.\n',
    builds,
  ],
]) {
  if (native && !['core-source', 'toolchain'].includes(label)) continue;
  appendFileSync(join(cwd, file), addition);
  if (native) statuses(profile(label, actions), Object.keys(expectedTasks));
  else statuses(profile(label, singleBuild), fresh);
  git('restore', '--', file);
}
if (native) {
  statuses(profile('reverted', actions), [binding + ':binding-check']);
  if (cacheable) assert.deepEqual(digests(), baseline);

  // A warm native cache must never satisfy a foreign target request.
  const config = join(cwd, 'nx.json');
  const workspace = JSON.parse(readFileSync(config));
  const rust = workspace.plugins.find(
    (p) => p.plugin === '@anarchitects/nx-rust',
  );
  const foreign = host.startsWith('aarch64')
    ? 'x86_64-unknown-linux-gnu'
    : 'aarch64-unknown-linux-gnu';
  rust.options.members[coreRoot + '/Cargo.toml'].stageBuilds.dev.target =
    foreign;
  writeFileSync(config, JSON.stringify(workspace));
  assert.throws(
    () => runNx(['run', core + ':cargo-build'], {}, 'pipe'),
    (error) =>
      error.status === 1 &&
      (error.stdout + error.stderr).includes(
        'Expected native target ' + host + ', received ' + foreign,
      ),
  );
  git('restore', '--', 'nx.json');
  console.log('Rejected foreign target', foreign);
  process.exit(0);
}
const probe = join(cwd, probeFile);
const prior = readFileSync(probe, 'utf8');
assert.ok(prior.includes('env!("CARGO_PKG_NAME")'));
writeFileSync(
  probe,
  prior.replace('env!("CARGO_PKG_NAME")', '"changed-probe"'),
);
const isolated = { CARGO_TARGET_DIR: join(scratch, 'unexpected-target') };
const overrides = {
  CARGO_BUILD_TARGET: 'nonexistent-target-for-isolation',
  RUSTFLAGS: '--invalid-proof-flag',
  CARGO_PROFILE_DEV_OPT_LEVEL: 'invalid',
};
if (staged) {
  // Unlike the old runner, localCache rejects uncontrolled inputs before lookup.
  for (const [key, value] of Object.entries(overrides)) {
    assert.throws(
      () => runNx(['run', core + ':cargo-build'], { [key]: value }, 'pipe'),
      (error) =>
        error.status === 1 &&
        (error.stdout + error.stderr).includes(
          'Uncontrolled compiler setting ' + key,
        ),
    );
  }
} else Object.assign(isolated, overrides);
statuses(profile('changed-probe', singleBuild, isolated), [builds[1]]);
const executable = probePath('dev');
assert.equal(run(join(cwd, executable), []), 'changed-probe');
assert.notEqual(sha(executable), baseline[executable]);
assert.equal(existsSync(isolated.CARGO_TARGET_DIR), false);
git('restore', '--', probeFile);
statuses(profile('original-probe', singleBuild, isolated), []);
assert.equal(run(join(cwd, executable), []), crates['modeling-metamodel']);
if (cacheable) assert.deepEqual(digests(), baseline);
console.log('Changed probe executed and original executable recovered.');
// A real compiler failure must stop the dependent library and the consumer.
appendFileSync(
  join(cwd, coreFile),
  '\ncompile_error!("nx-failure-control");\n',
);
const failureTrace = join(evidence, 'failure.json');
assert.throws(
  () =>
    runNx(
      ['run', binding + ':binding-check', '--outputStyle=static'],
      { NX_PROFILE: failureTrace },
      'pipe',
    ),
  (error) => {
    const output = error.stdout + '\n' + error.stderr;
    save('failure.log', output);
    return error.status === 1 && output.includes('error: nx-failure-control');
  },
);
assert.deepEqual(
  JSON.parse(readFileSync(failureTrace))
    .filter((event) => event.ph === 'X')
    .map((event) => [event.name, event.args.status]),
  [
    ...(staged ? [[core + ':cargo-build-check', 'success']] : []),
    [builds[0], 'failure'],
  ],
);
git('restore', '--', coreFile);
console.log('Core failure skipped metamodel and the binding consumer.');
// Replay the CI selector with shared cache access disabled. For the merged
// explicit baseline, use the same parent/head range observed on GitHub.
const ciBase =
  base === '52b81910c33fc8a672e7ffe662694a715a733b3e'
    ? '8c89319df3dfdfa851a74f39e5be833eff3b5442'
    : git('rev-parse', base + '^');
const ci = run(process.execPath, ['tools/ci/validate.mjs'], {
  COMPARISON_STATUS: 'success',
  COMPARISON_BASE: ciBase,
  COMPARISON_HEAD: base,
});
assert.ok(
  ci.includes('"mode":"affected"') && ci.includes(ciBase) && ci.includes(base),
);
save('ci-validation.log', ci);
console.log(
  'CI affected selector and targets passed with shared cache disabled.',
);
