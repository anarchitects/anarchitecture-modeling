// Rehearse the reviewed #300 diff in one disposable checkout. Never edit the caller.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  existsSync,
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
} from '../../ci/check-project-graph.mjs';
import { nativeArtifacts } from './artifacts.mjs';
import { checkCrateEdges } from './graph.mjs';

const explicit = '57bdbdc583d9b271f511249770555aafac18faed';
const integrated = '5913117aaafd3fe93fde625705a8c14f78fa43d6';
const root = fileURLToPath(new URL('../../../', import.meta.url));
const evidence = realpathSync(
  mkdtempSync(join(tmpdir(), 'modeling-rollback-')),
);
const cwd = join(evidence, 'checkout');
console.log('Evidence directory:', evidence);
const env = {
  HOME: process.env.HOME,
  PATH: process.env.PATH,
  DEVELOPER_DIR: process.env.DEVELOPER_DIR,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  NX_DAEMON: 'false',
  NX_NO_CLOUD: 'true',
  NX_ISOLATE_PLUGINS: 'false',
  NX_TUI: 'false',
  CARGO_NET_OFFLINE: 'true',
  RUSTUP_AUTO_INSTALL: '0',
};
const run = (binary, args, extra = {}) =>
  execFileSync(binary, args, {
    cwd,
    env: { ...env, ...extra },
    encoding: 'utf8',
    timeout: 240000,
    maxBuffer: 32 * 1024 * 1024,
  }).trim();
const git = (...args) => run('git', args);
const nx = (...args) => run('yarn', ['nx', ...args]);
const json = (path) => JSON.parse(readFileSync(path));
execFileSync(
  'git',
  ['clone', '--quiet', '--no-local', '--no-checkout', root, cwd],
  { env },
);
git('remote', 'remove', 'origin');
git('checkout', '--quiet', '--detach', explicit);

// Compare release calculations before moving HEAD. The merged commits affect
// Conventional Commits independently of the plugin and its resolved graph.
function preview(label) {
  const report = join(evidence, label + '-versions.json');
  run(
    process.execPath,
    [
      'tools/release/preview.mjs',
      report,
      'next',
      'modeling-core',
      'modeling-metamodel',
      'method-pack-er',
    ],
    { NX_WORKSPACE_DATA_DIRECTORY: join(evidence, label + '-release-data') },
  );
  return json(report);
}

// Refuse any drift before touching the index or the working files. The patch
// must reproduce the entire reviewed destination tree in either direction.
function migrate(from, to) {
  assert.equal(git('status', '--porcelain', '-uall'), '', 'Local changes');
  const head = git('rev-parse', 'HEAD');
  if (head === to) return false;
  assert.equal(head, from, 'Unexpected source revision');
  const patch = join(evidence, to + '.patch');
  git('diff', '--binary', '--full-index', '--output=' + patch, from, to);
  git('apply', '--check', '--index', patch);
  const versions = from === integrated ? preview('integrated') : null;
  git('apply', '--index', patch);
  assert.equal(git('write-tree'), git('rev-parse', to + '^{tree}'));
  if (versions) {
    run('yarn', ['install', '--immutable']);
    assert.deepEqual(preview('explicit'), versions);
    console.log('Same-history Nx Release previews matched.');
  }
  git('checkout', '--quiet', '--detach', to);
  assert.equal(git('status', '--porcelain', '-uall'), '');
  return true;
}

const member = join(cwd, 'packages/modeling-metamodel/rust/project.json');
const original = readFileSync(member);
for (const conflict of [
  (p) => {
    p.name = 'modeling-core-rust';
  },
  (p) => {
    p.targets['cargo-test'].options = { features: ['local'] };
  },
  (p) => {
    p.targets['cargo-check'] = { command: 'echo local' };
  },
]) {
  const project = json(member);
  conflict(project);
  writeFileSync(member, JSON.stringify(project));
  const before = git('diff', 'HEAD');
  assert.throws(() => migrate(explicit, integrated), /Local changes/);
  assert.equal(git('diff', 'HEAD'), before);
  git('diff', '--cached', '--exit-code');
  writeFileSync(member, original);
}
console.log('Name, option and target conflicts rejected without mutation.');

const actions = [
  'run-many',
  '-t',
  'cargo-build',
  'cargo-build-release',
  'cargo-test',
  'binding-check',
  '--exclude=method-pack-*',
];
function probe(label, inferred) {
  const file = (suffix) => join(evidence, label + '-' + suffix);
  env.NX_CACHE_DIRECTORY = file('cache');
  env.NX_WORKSPACE_DATA_DIRECTORY = file('data');
  run('yarn', ['install', '--immutable']);
  const manifest = join(cwd, 'node_modules/@anarchitects/nx-rust/package.json');
  assert.equal(existsSync(manifest), inferred);
  if (inferred) assert.equal(json(manifest).version, '0.0.4');
  const names = JSON.parse(nx('show', 'projects', '--json'));
  nx(...actions, '--graph=' + file('graph.json'));
  const { graph, tasks } = json(file('graph.json'));
  assert.deepEqual(checkProjectGraph(graph).sort(), names.sort());
  if (inferred) checkRustIntegration(graph);
  const edges = checkCrateEdges(cwd, env, graph, file('cargo.json'), {
    requireBindings: true,
  });
  assert.equal(edges.length, 7);
  const projects = {};
  for (const [name, { data }] of Object.entries(graph.nodes)) {
    const targets = { ...data.targets };
    if (inferred && data.tags.includes('language:rust')) {
      assert.deepEqual(data.implicitDependencies ?? [], []);
      for (const action of ['check', 'lint', 'format'])
        delete targets['cargo-' + action];
    }
    projects[name] = {
      root: data.root,
      tags: data.tags,
      targets,
      dependencies: graph.dependencies[name]
        .map((e) => [e.target, e.type])
        .sort(),
    };
  }
  const coreRoot = graph.nodes['modeling-core-rust'].data.root;
  const metaRoot = graph.nodes['modeling-metamodel-rust'].data.root;
  const clear = () => {
    for (const path of [
      'tmp/cargo',
      coreRoot + '/dist/native',
      metaRoot + '/dist/native',
    ])
      rmSync(join(cwd, path), { recursive: true, force: true });
  };
  const { digests } = nativeArtifacts(
    cwd,
    file('cargo.json'),
    coreRoot,
    metaRoot,
  );
  clear();
  nx(...actions, '--parallel=6');
  const cold = digests();
  writeFileSync(file('outputs.json'), JSON.stringify(cold, null, 2));
  clear();
  const trace = file('restore.json');
  run('yarn', ['nx', ...actions, '--parallel=6'], { NX_PROFILE: trace });
  const events = json(trace).filter((e) => e.ph === 'X');
  assert.deepEqual(
    events.map((e) => e.name).sort(),
    Object.keys(tasks.dependencies).sort(),
  );
  assert.equal(events.length, 7);
  for (const event of events)
    assert.match(
      event.args.status,
      event.name.endsWith(':binding-check') ? /^success$/ : /^local-cache/,
    );
  assert.ok(!existsSync(join(cwd, 'tmp/cargo')));
  assert.deepEqual(digests(), cold);
  const consumer = run(process.execPath, [
    'fixtures/node-binding-reference/probe.mjs',
  ]);
  assert.equal(git('status', '--porcelain', '-uall'), '');
  console.log(label, edges.length, 'Cargo edges, six restores,', consumer);
  return { projects, order: tasks.dependencies, consumer };
}

const baseline = probe('explicit', false);
for (const [label, from, to] of [
  ['migrated', explicit, integrated],
  ['rollback', integrated, explicit],
  ['reapplied', explicit, integrated],
]) {
  assert.ok(migrate(from, to));
  assert.equal(migrate(from, to), false);
  assert.deepEqual(probe(label, to === integrated), baseline);
}
