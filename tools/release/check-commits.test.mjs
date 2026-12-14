import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkCommitRange } from './check-commits.mjs';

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
