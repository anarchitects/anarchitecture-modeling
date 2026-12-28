// Exercise a committed workspace in a clean clone. All changes,
// commits, caches and deleted build outputs belong to this temporary checkout.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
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
import { checkCrateEdges } from './graph.mjs';
import { semanticCrates } from '../../../bindings/cargo-workspace.mjs';

const repo = fileURLToPath(new URL('../../../', import.meta.url));
const base = process.argv[2] ?? '52b81910c33fc8a672e7ffe662694a715a733b3e';
assert.match(base, /^[a-f0-9]{40}$/);
const scratch = realpathSync(
  mkdtempSync(join(tmpdir(), 'modeling-cargo-proof-')),
);
const cwd = join(scratch, 'checkout');
const evidence = join(scratch, 'evidence');
mkdirSync(evidence);
console.log('Evidence directory:', evidence);
const env = {
  HOME: process.env.HOME,
  PATH: process.env.PATH,
  // The final CI replay also builds Node addons with the selected Apple SDK.
  DEVELOPER_DIR: process.env.DEVELOPER_DIR,
  CI: 'true',
  NO_COLOR: '1',
  NX_DAEMON: 'false',
  NX_ISOLATE_PLUGINS: 'false',
  NX_NO_CLOUD: 'true',
  NX_TUI: 'false',
  NX_CACHE_DIRECTORY: join(scratch, 'cache'),
  NX_WORKSPACE_DATA_DIRECTORY: join(scratch, 'nx-data'),
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_CONFIG_GLOBAL: '/dev/null',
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
save('install.log', run('yarn', ['install', '--immutable']));
const nx = (...args) => run('yarn', ['nx', ...args]);
const graphFile = join(evidence, 'graph.json');
const binding = 'node-binding-reference';
const actions = [
  'cargo-build',
  'cargo-build-release',
  'cargo-test',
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
const nodeOwners = ['modeling-core-node', 'modeling-metamodel-node'].filter(
  (name) => graph.nodes[name],
);
const wasmOwners = ['modeling-core-wasm', 'modeling-metamodel-wasm'].filter(
  (name) => graph.nodes[name],
);
const adapters = [...nodeOwners, ...wasmOwners];
const metamodelAdapters = adapters.filter((name) =>
  name.startsWith('modeling-metamodel-'),
);
assert.deepEqual(
  checkCrateEdges(cwd, env, graph, join(evidence, 'cargo-metadata.json')),
  [
    ...adapters.map((name) => name + ' -> ' + core),
    ...metamodelAdapters.map((name) => name + ' -> ' + meta),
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
  [meta + ':cargo-test']: [core + ':cargo-build'],
  [meta + ':cargo-build-release']: [core + ':cargo-build-release'],
  [core + ':cargo-test']: [],
  [core + ':cargo-build']: [],
  [core + ':cargo-build-release']: [],
};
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
  'Cargo/Nx projects and edges, seven native/consumer task prerequisites and fresh-state targets passed',
);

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
for (const [file, expected] of [
  [coreFile, [core, meta, binding, ...coreConsumers, ...adapters, ...packs]],
  [
    probeFile,
    [
      meta,
      binding,
      ...metaConsumers,
      // Node receipts cover both crate trees. Only metamodel WASM depends on this crate.
      ...adapters.filter((name) => name !== 'modeling-core-wasm'),
    ],
  ],
  ['README.md', []],
]) {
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

const sha = (file) =>
  createHash('sha256')
    .update(readFileSync(join(cwd, file)))
    .digest('hex');
const metadata = JSON.parse(
  readFileSync(join(evidence, 'cargo-metadata.json')),
);
const crates = semanticCrates(
  metadata.packages
    .filter((p) => metadata.workspace_members.includes(p.id))
    .map((p) => p.name),
);
const library = (name) => 'lib' + crates[name].replaceAll('-', '_') + '.rlib';
const outputs = ['dev', 'release'].flatMap((profile) => [
  coreRoot + '/dist/native/' + profile + '/' + library('modeling-core'),
  metaRoot + '/dist/native/' + profile + '/' + library('modeling-metamodel'),
  metaRoot + '/dist/native/' + profile + '/binding_probe',
]);
const digests = () => Object.fromEntries(outputs.map((f) => [f, sha(f)]));
function profile(label, targets, extra = {}) {
  const traceFile = join(evidence, label + '.json');
  save(
    label + '.log',
    run(
      'yarn',
      [
        'nx',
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
  const selected = Object.keys(expectedTasks)
    .filter((id) => targets.includes(id.split(':')[1]))
    .sort();
  assert.deepEqual(trace.map((event) => event.name).sort(), selected, label);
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
  assert.deepEqual(fresh, [...expectedFresh].sort());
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
        a.name.endsWith('cargo-build') &&
        b.name.endsWith('cargo-build-release'),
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
for (const dir of [coreRoot + '/dist', metaRoot + '/dist', 'tmp/cargo'])
  rmSync(join(cwd, dir), { recursive: true });
statuses(profile('restored', actions), [binding + ':binding-check']);
assert.deepEqual(digests(), baseline);
assert.equal(
  existsSync(join(cwd, 'tmp/cargo')),
  false,
  'Restoration reran a Cargo task',
);

const builds = [core + ':cargo-build', meta + ':cargo-build'];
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
  appendFileSync(join(cwd, file), addition);
  statuses(profile(label, singleBuild), fresh);
  git('restore', '--', file);
}
const probe = join(cwd, probeFile);
const prior = readFileSync(probe, 'utf8');
assert.ok(prior.includes('env!("CARGO_PKG_NAME")'));
writeFileSync(
  probe,
  prior.replace('env!("CARGO_PKG_NAME")', '"changed-probe"'),
);
const isolated = {
  CARGO_BUILD_TARGET: 'nonexistent-target-for-isolation',
  CARGO_TARGET_DIR: join(scratch, 'unexpected-target'),
  // Metadata accepts this option, but using it to link the probe would fail.
  RUSTFLAGS: '-Clinker=nonexistent-nx-proof-linker',
  CARGO_PROFILE_DEV_OPT_LEVEL: 'invalid',
};
// Plugins #792. Separate discovery from task execution so an invalid flag
// cannot prevent the actual build isolation check below from running.
const invalid = { ...isolated, RUSTFLAGS: '--invalid-proof-flag' };
if (graph.nodes[core].data.metadata?.nxRust) {
  assert.throws(
    () => run('yarn', ['nx', 'show', 'projects', '--json'], invalid, 'pipe'),
    (error) => {
      const output = error.stdout + '\n' + error.stderr;
      save('discovery-failure.log', output);
      return (
        error.status === 1 &&
        /cargo metadata failed[\s\S]*invalid-proof-flag/.test(output)
      );
    },
    'Reassess the discovery limitation in Plugins #792',
  );
  console.log('Plugins #792 reproduced: invalid RUSTFLAGS block discovery.');
} else {
  run('yarn', ['nx', 'show', 'projects', '--json'], invalid);
}
statuses(profile('changed-probe', singleBuild, isolated), [builds[1]]);
const executable = metaRoot + '/dist/native/dev/binding_probe';
assert.equal(run(join(cwd, executable), []), 'changed-probe');
assert.notEqual(sha(executable), baseline[executable]);
assert.equal(existsSync(isolated.CARGO_TARGET_DIR), false);
git('restore', '--', probeFile);
statuses(profile('original-probe', singleBuild, isolated), []);
assert.equal(run(join(cwd, executable), []), crates['modeling-metamodel']);
assert.equal(sha(executable), baseline[executable]);
assert.deepEqual(digests(), baseline);
console.log(
  'Six artifacts restored byte-for-byte; changed probe executed; original executable recovered.',
);
// A real compiler failure must stop the dependent library and the consumer.
appendFileSync(
  join(cwd, coreFile),
  '\ncompile_error!("nx-failure-control");\n',
);
const failureTrace = join(evidence, 'failure.json');
assert.throws(
  () =>
    run(
      'yarn',
      ['nx', 'run', binding + ':binding-check', '--outputStyle=static'],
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
  [[core + ':cargo-build', 'failure']],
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
