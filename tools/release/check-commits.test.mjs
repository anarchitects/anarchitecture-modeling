import test from 'node:test';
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
import { dirname, join } from 'node:path';
import { checkCommitRange } from './check-commits.mjs';

test('Cargo lifecycle follows the crate at each revision with unchanged Nx scopes', (t) => {
  const checkout = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), 'cargo-histories-'));
  t.after(() => {
    process.chdir(checkout);
    rmSync(dir, { recursive: true, force: true });
  });
  process.chdir(dir);
  const git = (...args) =>
    execFileSync('git', args, { encoding: 'utf8' }).trim();
  git('init', '--quiet');
  git('config', 'user.name', 'Policy fixture');
  git('config', 'user.email', 'fixture@example.invalid');
  git('config', 'commit.gpgsign', 'false');
  git('config', 'tag.gpgsign', 'false');
  const project = 'modeling-core-rust';
  const root = 'packages/modeling-core/rust';
  const graph = {
    nodes: { [project]: { data: { root, tags: ['lifecycle:released'] } } },
  };
  mkdirSync(root, { recursive: true });
  const commit = (title, name, version) => {
    writeFileSync(
      root + '/Cargo.toml',
      `[package]\nname = "${name}"\nversion = "${version}"\n`,
    );
    writeFileSync(root + '/README.md', title);
    git('add', '.');
    git('commit', '--quiet', '-m', title);
    return git('rev-parse', 'HEAD');
  };
  const check = (base, head, title) =>
    checkCommitRange({
      graph,
      base,
      head,
      types: { init: {}, fix: {} },
      pullRequest: { title },
    });
  const original = commit('original', 'modeling-core', '0.0.1');
  git('tag', project + '@0.0.1');
  const fix = 'fix(modeling-core-rust): correct core';
  const old = commit(fix, 'modeling-core', '0.0.1');
  const init = 'init(modeling-core-rust): introduce branded core';
  const name = 'anarchitects-modeling-core';
  const renamed = commit(init, name, '0.0.0');
  assert.equal(check(original, old, fix), 1);
  assert.equal(check(old, renamed, init), 1);
  assert.throws(
    () => check(old, renamed, fix),
    /Proposed squash message: Unreleased/,
  );
  const prepared = commit(
    'init(modeling-core-rust): prepare branded core',
    name,
    '0.0.1',
  );
  const branded = 'anarchitects-' + project + '@0.0.1';
  git('tag', branded);
  const next = commit(fix, name, '0.0.1');
  assert.equal(check(old, prepared, init), 2);
  assert.equal(check(prepared, next, fix), 1);
  assert.throws(
    () => check(prepared, next, init),
    /init requires an unreleased/,
  );
  git('tag', 'anarchitects-' + project + '@0.0.2', original);
  assert.throws(
    () => check(prepared, next, fix),
    /Cargo tag does not match its manifest/,
  );
});

test('commit and squash checks follow owners across nested project moves and deletions', (t) => {
  const checkout = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), 'nested-ownership-'));
  t.after(() => {
    process.chdir(checkout);
    rmSync(dir, { recursive: true, force: true });
  });
  process.chdir(dir);
  const git = (...args) =>
    execFileSync('git', args, { encoding: 'utf8' }).trim();
  const commit = (title) => {
    git('add', '.');
    git('commit', '--quiet', '-m', title);
    return git('rev-parse', 'HEAD');
  };
  git('init', '--quiet');
  git('config', 'user.name', 'Policy fixture');
  git('config', 'user.email', 'fixture@example.invalid');
  git('config', 'commit.gpgsign', 'false');
  const npm = 'modeling-core',
    rust = 'rust-modeling-core';
  const parent = 'packages/' + npm,
    old = 'crates/' + npm,
    nested = parent + '/rust';
  const init = 'init(rust-modeling-core): move crate';
  const fix = 'fix(modeling-core): update npm entry';
  for (const [root, name] of [
    [parent, npm],
    [old, rust],
  ]) {
    mkdirSync(root, { recursive: true });
    writeFileSync(root + '/project.json', JSON.stringify({ name }));
  }
  writeFileSync(old + '/lib.rs', 'initial');
  const base = commit('chore: fixture baseline');
  git('tag', npm + '@0.0.4');
  renameSync(old, nested);
  const move = commit(init);
  writeFileSync(nested + '/lib.rs', 'edited');
  const edit = commit(init);
  writeFileSync(parent + '/rust-notes.md', 'parent');
  const parentEdit = commit(fix);
  renameSync(nested + '/lib.rs', parent + '/entry.js');
  const crossOwner = commit(fix);
  rmSync(nested, { recursive: true });
  const retire = commit(init);
  writeFileSync(parent + '/entry.js', 'ordinary parent change');
  const wrongScope = commit(init);

  // The graph CI supplies belongs to the checkout, where the child is gone.
  const graph = { nodes: { [npm]: { data: { root: parent } } } };
  const check = (from, to, title) =>
    checkCommitRange({
      graph,
      base: from,
      head: to,
      types: { init: {}, fix: {} },
      pullRequest: { title },
    });
  assert.equal(check(base, move, init), 1);
  assert.equal(check(base, edit, init), 2);
  assert.equal(check(edit, parentEdit, fix), 1);
  assert.throws(
    () => check(base, parentEdit, init),
    /Proposed squash message: Split init changes/,
  );
  assert.throws(
    () => check(base, parentEdit, fix),
    /Proposed squash message: Unreleased package changes/,
  );
  assert.throws(
    () => check(parentEdit, crossOwner, fix),
    new RegExp(crossOwner + ': Unreleased package changes'),
  );
  assert.equal(check(crossOwner, retire, init), 1);
  assert.throws(
    () => check(retire, wrongScope, init),
    /Scope must be an exact Nx project name/,
  );
});

test('the atomic semantic rename permits only the approved project declaration substitutions', (t) => {
  const checkout = process.cwd();
  const cwd = mkdtempSync(join(tmpdir(), 'semantic-rename-'));
  t.after(() => {
    process.chdir(checkout);
    rmSync(cwd, { recursive: true, force: true });
  });
  process.chdir(cwd);
  const git = (...args) =>
    execFileSync('git', args, { encoding: 'utf8' }).trim();
  const title = 'chore: rename the semantic Nx projects';
  const commit = (title) => {
    git('add', '.');
    git('commit', '--quiet', '-m', title);
    return git('rev-parse', 'HEAD');
  };
  git('init', '--quiet');
  git('config', 'user.name', 'Policy fixture');
  git('config', 'user.email', 'fixture@example.invalid');
  git('config', 'commit.gpgsign', 'false');
  const declarations = [];
  function project(root, name, dependency) {
    mkdirSync(root, { recursive: true });
    const file = root + '/project.json';
    writeFileSync(
      file,
      JSON.stringify({ name, implicitDependencies: [dependency] }),
    );
    declarations.push(file);
  }
  for (const capability of ['modeling-core', 'modeling-metamodel']) {
    const rust = 'rust-' + capability;
    const root = 'packages/' + capability;
    project(root, capability, rust);
    project(root + '/rust', rust, 'rust-modeling-core');
    writeFileSync(
      root + '/rust/Cargo.toml',
      '[package]\nname = "' + capability + '"\n',
    );
    for (const [host, suffix] of [
      ['napi', 'node'],
      ['wasm', 'wasm'],
    ])
      project(root + '/bindings/' + host, capability + '-' + suffix, rust);
  }
  project(
    'fixtures/node-binding-reference',
    'node-binding-reference',
    'rust-modeling-metamodel',
  );
  const base = commit('chore: fixture baseline');
  const nodes = {};
  for (const file of declarations) {
    const text = readFileSync(file, 'utf8').replace(
      /rust-(modeling-core|modeling-metamodel)/g,
      '$1-rust',
    );
    writeFileSync(file, text);
    nodes[JSON.parse(text).name] = { data: { root: dirname(file) } };
  }
  const rename = commit(title);
  const verify = (head, squash = title) =>
    checkCommitRange({
      graph: { nodes },
      types: { chore: {}, init: {}, fix: {} },
      base,
      head,
      pullRequest: { title: squash },
    });
  assert.equal(verify(rename), 1);
  assert.throws(
    () => verify(rename, 'fix: rename projects'),
    /Unreleased package changes/,
  );
  const file = 'packages/modeling-core/rust/project.json';
  writeFileSync(file, readFileSync(file, 'utf8') + '\n');
  const altered = commit('init(modeling-core-rust): change declaration');
  assert.throws(
    () => verify(altered),
    /Proposed squash message: Unreleased package changes/,
  );
  git('checkout', '--quiet', '--detach', rename);
  writeFileSync('packages/modeling-core/rust/lib.rs', 'extra');
  const mixed = commit('init(modeling-core-rust): edit runtime');
  assert.throws(
    () => verify(mixed),
    /Proposed squash message: Unreleased package changes/,
  );
});
