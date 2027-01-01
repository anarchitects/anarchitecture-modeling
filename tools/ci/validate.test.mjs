import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { parse } from 'yaml';
import {
  impact,
  workbenchImpact,
  nxArguments,
  runValidation,
  selectComparison,
} from './validate.mjs';
import {
  checkProjectGraph,
  checkRustIntegration,
  packages,
} from './check-project-graph.mjs';

test('only unshipped prose can omit the snapshot and independent consumer', () => {
  const docs = [
    'README.md',
    'docs/ci.md',
    'docs/adr/README.md',
    'docs/proofs/nx-cache-inputs.md',
  ];
  assert.equal(impact(docs), 'prose');
  assert.equal(impact([]), 'full');
  for (const file of [
    'packages/method-pack/relational/README.md',
    'packages/method-pack/er/pack.json',
    'packages/method-pack/dimensional/examples/order-line.yaml',
    'tools/method-packs/archive.py',
    'tools/ci/validate.test.mjs',
    'tools/release/policy.test.mjs',
  ])
    assert.equal(impact([...docs, file]), 'nonbinding', file);

  for (const file of [
    ...['modeling-core', 'modeling-metamodel'].flatMap((name) =>
      [
        'README.md',
        'rust/README.md',
        'rust/src/lib.rs',
        'rust/Cargo.toml',
        'bindings/napi/src/lib.rs',
        'bindings/wasm/adapter.mjs',
        'package.json',
        'project.json',
        'CHANGELOG.md',
      ].map((path) => `packages/${name}/${path}`),
    ),
    'docs/consumer/api.md',
    'docs/consumer/examples/lifecycle.mts',
    'docs/proofs/branded-240/core.md',
    'docs/proofs/published-242/ledger.json',
    'bindings/node/loader.mjs',
    'bindings/portable/core/validation.rs',
    '.github/workflows/ci.yml',
    '.github/workflows/node-bindings.yml',
    'tools/ci/prepare-dependencies.sh',
    'tools/release/selection.mjs',
    'tools/publishing/prepare.mjs',
    'tools/consumer/check.mjs',
    'nx.json',
    'package.json',
    'yarn.lock',
    'Cargo.lock',
    'rust-toolchain.toml',
    'unknown',
    'docs/new/file.md',
    'docs/ci.md\nother',
  ]) {
    assert.equal(impact([file]), 'full', file);
    assert.equal(
      impact([...docs, 'packages/method-pack/er/pack.json', file]),
      'full',
      file,
    );
  }
});

test('main and lifecycle checks always report, including on PR edits', () => {
  const {
    on,
    jobs: { main },
  } = parse(readFileSync('.github/workflows/ci.yml', 'utf8'));
  assert.deepEqual(on.pull_request, {
    types: ['opened', 'synchronize', 'reopened', 'edited', 'ready_for_review'],
  });
  assert.deepEqual(on.push, { branches: ['main'] });
  assert.equal(main.if, undefined);
  for (const command of [
    'verify-auth.mjs',
    'check-project-graph.mjs',
    'check-commits.mjs',
    'validate.mjs',
    'tools/publishing/*.test.mjs',
  ]) {
    const step = main.steps.find((s) => s.run?.includes(command));
    assert.ok(step, command);
    assert.equal(step.if, undefined);
    assert.equal(step['continue-on-error'], undefined);
  }
  const guarded = main.steps.filter(
    (s) => s.if === "steps.validation.outputs.impact != 'prose'",
  );
  assert.deepEqual(
    guarded.map((s) => s.run ?? s.with.name),
    [
      'node tools/publishing/verify-archives.mjs',
      'node tools/consumer/check.mjs tmp/independent-consumer',
      'independent-consumer-evidence',
    ],
  );
  for (const step of guarded)
    assert.equal(step['continue-on-error'], undefined);
  assert.equal(guarded.at(-1).with['if-no-files-found'], 'error');

  const publishing = main.steps.find((s) =>
    s.run?.includes('tools/publishing/*.test.mjs'),
  );
  assert.equal(publishing.env.IMPACT, '${{ steps.validation.outputs.impact }}');
  // Capture the expanded test arguments without recursively running the suite.
  const tests = (IMPACT) =>
    execFileSync(
      publishing.shell,
      ['-ec', `node() { printf '%s\\n' "$@"; }\n${publishing.run}`],
      { encoding: 'utf8', env: { ...process.env, IMPACT } },
    )
      .trim()
      .split('\n');
  const all = tests('full');
  const archive = 'tools/publishing/source-versions.test.mjs';
  assert.ok(all.includes(archive));
  assert.ok(all.includes('tools/publishing/authorization.test.mjs'));
  assert.deepEqual(tests(''), all);
  assert.deepEqual(tests('nonbinding'), all);
  assert.deepEqual(
    tests('prose'),
    all.filter((file) => file !== archive),
  );
});

test('only complete ancestor history narrows verification', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'modeling-ci-history-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) =>
    execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  git('init', '-b', 'main');
  git('config', 'commit.gpgsign', 'false');
  git('config', 'core.hooksPath', '/dev/null');
  git('config', 'user.name', 'CI fixture');
  git('config', 'user.email', 'ci@example.invalid');
  writeFileSync(join(cwd, 'source.txt'), 'base');
  git('add', '.');
  git('commit', '-m', 'base');
  const base = git('rev-parse', 'HEAD');
  writeFileSync(join(cwd, 'source.txt'), 'head');
  git('add', '.');
  git('commit', '-m', 'head');
  const head = git('rev-parse', 'HEAD');
  const valid = { status: 'success', base, head, cwd };
  assert.equal(selectComparison(valid).mode, 'affected');
  for (const change of [
    { status: 'failure' },
    { status: 'skipped' },
    { status: 'cancelled' },
    { base: undefined },
    { base: '--all' },
    { base: 'a'.repeat(40) },
    { head: base },
    { base: head },
  ]) {
    const selection = selectComparison({ ...valid, ...change });
    assert.equal(selection.mode, 'all');
    assert.equal(selection.impact, 'full');
  }
  const commit = () => {
    git('add', '-A');
    git('commit', '--allow-empty', '-m', 'fixture');
    return git('rev-parse', 'HEAD');
  };
  const compare = (from, to) =>
    selectComparison({ ...valid, base: from, head: to, prHead: true });
  assert.equal(compare(head, commit()).mode, 'all');
  mkdirSync(join(cwd, 'docs'));
  const doc = join(cwd, 'docs/ci.md');
  writeFileSync(doc, 'new prose');
  const prose = commit();
  assert.equal(compare(head, prose).impact, 'prose');
  git('switch', '-c', 'advanced-base', head);
  writeFileSync(join(cwd, 'Cargo.lock'), 'base only');
  const advanced = commit();
  git('switch', 'main');
  assert.equal(compare(advanced, prose).impact, 'prose');
  // Criss-cross history has two equally good merge bases.
  const merge = (a, b) =>
    git('commit-tree', a + '^{tree}', '-p', a, '-p', b, '-m', 'merge');
  const left = merge(advanced, prose);
  const right = merge(prose, advanced);
  git('checkout', '--detach', right);
  assert.equal(compare(left, right).reason, 'missing or ambiguous merge base');
  git('switch', 'main');
  const readme = join(cwd, 'packages/modeling-core/rust/README.md');
  mkdirSync(join(cwd, 'packages/modeling-core/rust'), { recursive: true });
  renameSync(doc, readme);
  const packed = commit();
  assert.equal(compare(prose, packed).impact, 'full');
  renameSync(readme, doc);
  const moved = commit();
  assert.equal(compare(packed, moved).impact, 'full');
  writeFileSync(readme, 'shipped');
  const restored = commit();
  rmSync(readme);
  assert.equal(compare(restored, commit()).impact, 'full');
  git('checkout', '--detach', head);
  git('checkout', '--orphan', 'unrelated');
  git('commit', '--allow-empty', '-m', 'unrelated');
  const unrelated = git('rev-parse', 'HEAD');
  git('checkout', '--detach', head);
  assert.equal(selectComparison({ ...valid, base: unrelated }).mode, 'all');
  writeFileSync(join(cwd, '.git/shallow'), `${base}\n`);
  assert.equal(selectComparison(valid).mode, 'all');
  rmSync(join(cwd, '.git/shallow'));
  const baseTree = git('rev-parse', `${base}^{tree}`);
  rmSync(join(cwd, '.git/objects', baseTree.slice(0, 2), baseTree.slice(2)));
  assert.equal(
    selectComparison(valid).reason,
    'comparison trees or diff unavailable',
  );
});

test('fallback runs all targets and task failures/signals cannot pass', () => {
  const selection = { mode: 'all' };
  assert.deepEqual(nxArguments(selection), [
    'nx',
    'run-many',
    '-t',
    'lint',
    'test',
    'build',
    'typecheck',
  ]);
  for (const status of [0, 1, 17, null]) {
    const exitCode = runValidation(selection, {
      env: { NX_BASE: 'unsafe', NX_HEAD: 'unsafe', RETAIN: 'yes' },
      run: (command, args, options) => {
        assert.equal(command, 'yarn');
        assert.deepEqual(args, nxArguments(selection));
        assert.deepEqual(options.env, { RETAIN: 'yes' });
        return { status };
      },
    });
    assert.equal(exitCode, status ?? 1);
  }
  assert.deepEqual(
    nxArguments({ mode: 'affected', base: 'base', head: 'head' }).slice(-2),
    ['--base=base', '--head=head'],
  );
});

function graphFixture() {
  return {
    nodes: Object.fromEntries(
      Object.entries(packages).map(([name, { root, type }]) => [
        name,
        {
          data: {
            root,
            tags: ['scope:foundation', `type:${type}`, 'lifecycle:unreleased'],
            targets: Object.fromEntries(
              ['build', 'lint', 'test', 'typecheck'].map((target) => [
                target,
                {
                  cache: true,
                  inputs: ['default', '^default'],
                  outputs: ['{projectRoot}/dist'],
                },
              ]),
            ),
          },
        },
      ]),
    ),
    dependencies: {
      'modeling-core': [],
      'modeling-metamodel': [{ target: 'modeling-core' }],
    },
  };
}

test('graph admits bootstrap, core alone, and metamodel -> core', () => {
  assert.deepEqual(checkProjectGraph({ nodes: {}, dependencies: {} }), []);
  const graph = graphFixture();
  assert.equal(checkProjectGraph(graph).length, 2);
  delete graph.nodes['modeling-metamodel'];
  delete graph.dependencies['modeling-metamodel'];
  assert.deepEqual(checkProjectGraph(graph), ['modeling-core']);
});

test('data-only pack builds independently and cannot become a runtime dependency', () => {
  const graph = graphFixture();
  const name = 'method-pack-er';
  const { targetDefaults } = JSON.parse(
    readFileSync(new URL('../../nx.json', import.meta.url)),
  );
  const targets = {};
  for (const target of ['build', 'test', 'npm-stage', 'binding-check']) {
    const shared = targetDefaults[target].find((entry) =>
      entry.filter?.projects.includes('method-pack-*'),
    );
    targets[target] = {
      ...shared,
      options: {
        command: shared.options.command.replace(
          '{projectRoot}',
          'packages/method-pack/er',
        ),
      },
    };
  }
  graph.nodes[name] = {
    data: {
      root: 'packages/method-pack/er',
      tags: ['scope:foundation', 'type:method-pack', 'lifecycle:unreleased'],
      targets,
    },
  };
  assert.ok(checkProjectGraph(graph).includes(name));
  for (const runtime of Object.keys(packages)) {
    graph.dependencies[runtime].push({ target: name });
    assert.throws(() => checkProjectGraph(graph), /Forbidden dependency/);
    graph.dependencies[runtime].pop();
  }
  const copy = structuredClone(graph);
  copy.nodes[name].data.targets.build.outputs = ['{projectRoot}/dist/npm'];
  assert.throws(() => checkProjectGraph(copy), /shared portable build/);
  graph.nodes[name].data.targets['binding-check'].cache = true;
  assert.throws(() => checkProjectGraph(graph), /run the consumer probe fresh/);
});

test('graph rejects reverse edges and incomplete projects', () => {
  const mutations = [
    (g) =>
      g.dependencies['modeling-core'].push({ target: 'modeling-metamodel' }),
    (g) => (g.dependencies['modeling-metamodel'] = []),
    (g) => delete g.nodes['modeling-core'].data.targets.test,
    (g) => (g.nodes['modeling-core'].data.targets.build.outputs = []),
    (g) => (g.nodes['modeling-core'].data.targets.test.cache = false),
    (g) => (g.nodes['modeling-core'].data.tags = ['scope:foundation']),
    (g) => (g.nodes['modeling-core'].data.root = 'wrong'),
    (g) => (g.nodes.host = { data: {} }),
  ];
  for (const mutate of mutations) {
    const graph = graphFixture();
    mutate(graph);
    assert.throws(() => checkProjectGraph(graph));
  }
  assert.throws(() => checkProjectGraph({}));
});

test('staged builds enforce host eligibility and local cache safeguards', () => {
  const name = 'modeling-core-rust';
  const root = 'packages/modeling-core/rust';
  const staged = {};
  const targets = { 'cargo-test': { cache: true, inputs: ['default'] } };
  const graph = {
    nodes: {
      [name]: {
        data: {
          root,
          tags: ['scope:foundation', 'type:core', 'lifecycle:released'],
          targets,
          metadata: { nxRust: { staged } },
        },
      },
    },
    dependencies: { [name]: [] },
  };
  for (const profile of ['dev', 'release']) {
    const build = profile === 'dev' ? 'cargo-build' : 'cargo-build-release';
    const output = '{workspaceRoot}/' + root + '/dist/native/' + profile;
    const stage = { executor: '@anarchitects/nx-rust:stage', cache: false };
    targets[build + '-check'] = { ...stage, outputs: [output + '-inputs'] };
    targets[build + '-compile'] = {
      executor: '@anarchitects/nx-rust:cargo',
      dependsOn: [build + '-check'],
      inputs: [
        { dependentTasksOutputFiles: '**/*' },
        { env: 'NX_NO_CLOUD' },
        { env: 'NX_DISABLE_REMOTE_CACHE' },
        { env: 'NX_DAEMON' },
      ],
      outputs: [output + '-compiled'],
    };
    targets[build] = {
      ...stage,
      dependsOn: [build + '-compile'],
      outputs: [output],
    };
  }
  for (const [host, cache] of [
    ['aarch64-apple-darwin', true],
    ['x86_64-unknown-linux-gnu', true],
    ['x86_64-pc-windows-msvc', true],
    ['x86_64-apple-darwin', false],
    ['aarch64-unknown-linux-gnu', false],
    ['x86_64-unknown-linux-musl', false],
    ['aarch64-pc-windows-msvc', false],
  ]) {
    for (const id of ['cargo-build-compile', 'cargo-build-release-compile']) {
      staged[id] = { host };
      targets[id].cache = cache;
    }
    checkProjectGraph(graph);
    targets['cargo-build-compile'].cache = !cache;
    assert.throws(() => checkProjectGraph(graph), /host-qualified/);
    targets['cargo-build-compile'].cache = cache;
  }
  targets['cargo-build-release-compile'].inputs.pop();
  assert.throws(() => checkProjectGraph(graph), /host-qualified/);
});

test('Rust discovery keeps fresh quality checks and native cache ownership separate', () => {
  const graph = { nodes: {} };
  for (const capability of Object.keys(packages)) {
    for (const suffix of ['rust', 'node', 'wasm']) {
      const name = capability + '-' + suffix;
      const targets = {};
      for (const task of ['cargo-check', 'cargo-lint', 'cargo-format'])
        targets[task] = {
          executor: '@anarchitects/nx-rust:cargo',
          cache: false,
          outputs: [],
        };
      graph.nodes[name] = {
        data: { metadata: { nxRust: { project: name } }, targets },
      };
    }
  }
  checkRustIntegration(graph);
  const { targets } = graph.nodes['modeling-core-node'].data;
  targets['cargo-build'] = { cache: true };
  assert.throws(() => checkRustIntegration(graph), /unexpected native build/);
  delete targets['cargo-build'];
  targets['cargo-lint'].cache = true;
  assert.throws(() => checkRustIntegration(graph), /fresh nx-rust check/);
  targets['cargo-lint'].cache = false;
  delete graph.nodes['modeling-metamodel-wasm'];
  assert.throws(() => checkRustIntegration(graph), /missing nx-rust discovery/);
});

test('select the Workbench rehearsal independently of package release preparation', () => {
  for (const file of [
    'packages/modeling-workbench/rust/src/lib.rs',
    'packages/modeling-workbench/src/index.d.ts',
    'bindings/portable/metamodel/sessions.rs',
    'tools/workbench/client.mjs',
    'packages/modeling-core/rust/src/model.rs',
    '.github/workflows/node-bindings.yml',
  ]) {
    assert.equal(workbenchImpact([file]), true, file);
  }
  assert.equal(
    workbenchImpact([
      'packages/modeling-metamodel/package.json',
      'packages/modeling-metamodel/rust/Cargo.toml',
      'Cargo.lock',
    ]),
    false,
  );
});
