import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { validateCommit } from './policy.mjs';
import {
  cargoHistory,
  cargoProjects,
  cargoPackageAt,
  latestCargoTag,
} from './cargo-history.mjs';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });

// Evaluate the manifest in the commit being checked, even if a later commit
// changed the package name again. A future tag cannot release an earlier edit.
function releasedProjects(from, to, before, after) {
  const tags = git('tag', '--list', '*@*').trim().split('\n').filter(Boolean);
  const released = tags
    .map((tag) => tag.slice(0, tag.lastIndexOf('@')))
    .filter((name) => !cargoProjects.includes(name));
  for (const project of cargoProjects) {
    const node = after.nodes[project] ?? before.nodes[project];
    if (!node) continue;
    const revision = after.nodes[project] ? to : from;
    const root = node.data.root;
    const { name } = cargoPackageAt(revision, root);
    const { tagPrefix } = cargoHistory(project, name);
    if (latestCargoTag({ name, root, tagPrefix }, from)) released.push(project);
  }
  return released;
}

function changesBetween(base, head, ...paths) {
  // Both ends of a move count, regardless of Git's rename similarity threshold.
  const fields = git(
    'diff',
    '--no-renames',
    '--name-status',
    '-z',
    base,
    head,
    '--',
    ...paths,
  ).split('\0');
  const files = [];
  const deletedFiles = [];
  for (let i = 0; i < fields.length - 1; i += 2) {
    (fields[i] === 'D' ? deletedFiles : files).push(fields[i + 1]);
  }
  return { files, deletedFiles };
}

// ADR 0006's pre-publication rename crosses nine project owners. Recognize
// only the complete transition and exact identifier substitutions in their
// declarations. All other changes still pass through the usual scope check.
function renameDeclarations(message, changes, from, to, before, after) {
  if (!/^chore: /.test(message) || /^BREAKING[ -]CHANGE:/m.test(message))
    return [];
  const files = ['fixtures/node-binding-reference/project.json'];
  for (const capability of ['modeling-core', 'modeling-metamodel']) {
    const root = 'packages/' + capability;
    if (
      before.nodes['rust-' + capability]?.data.root !== root + '/rust' ||
      after.nodes[capability + '-rust']?.data.root !== root + '/rust' ||
      after.nodes['rust-' + capability] ||
      before.nodes[capability + '-rust']
    )
      return [];
    for (const directory of ['', '/rust', '/bindings/napi', '/bindings/wasm'])
      files.push(root + directory + '/project.json');
  }
  if (!files.every((file) => changes.files.includes(file))) return [];
  const owned = Object.values({ ...before.nodes, ...after.nodes }).map(
    ({ data }) => data.root + '/',
  );
  if (
    [...changes.files, ...changes.deletedFiles].some(
      (file) =>
        !files.includes(file) && owned.some((root) => file.startsWith(root)),
    )
  )
    return [];
  if (git('diff', '--summary', from, to, '--', ...files).trim()) return [];
  for (const file of files) {
    const original = git('show', from + ':' + file);
    const expected = original.replace(
      /"rust-(modeling-core|modeling-metamodel)"/g,
      '"$1-rust"',
    );
    if (expected === original || git('show', to + ':' + file) !== expected)
      return [];
  }
  return files;
}

export function checkCommitRange({ graph, types, base, head, pullRequest }) {
  const checkout = git('rev-parse', 'HEAD').trim();
  const snapshots = new Map([[checkout, graph]]);
  function graphAt(revision) {
    if (snapshots.has(revision)) return snapshots.get(revision);
    // This workspace declares its projects explicitly. Restore only declarations
    // that differ from the checkout used to resolve the Nx graph (a merge ref in PR CI).
    const { files, deletedFiles } = changesBetween(
      checkout,
      revision,
      ':(glob)**/project.json',
    );
    const changedRoots = new Set(
      [...files, ...deletedFiles].map(posix.dirname),
    );
    const nodes = Object.fromEntries(
      Object.entries(graph.nodes).filter(
        ([, { data }]) => !changedRoots.has(data.root),
      ),
    );
    for (const file of files) {
      const { name, tags } = JSON.parse(git('show', revision + ':' + file));
      if (!name)
        throw new Error(`Missing Nx project name in ${revision}:${file}`);
      nodes[name] = { data: { root: posix.dirname(file), tags } };
    }
    const snapshot = { nodes };
    snapshots.set(revision, snapshot);
    return snapshot;
  }
  function check(message, from, to, label) {
    try {
      const changes = changesBetween(from, to);
      const before = graphAt(from),
        after = graphAt(to);
      const declarations = renameDeclarations(
        message,
        changes,
        from,
        to,
        before,
        after,
      );
      validateCommit({
        message,
        files: changes.files.filter((file) => !declarations.includes(file)),
        deletedFiles: changes.deletedFiles,
        baseGraph: before,
        graph: after,
        types,
        released: releasedProjects(from, to, before, after),
      });
    } catch (error) {
      throw new Error(`${label}: ${error.message}`, { cause: error });
    }
  }
  const commits = git(
    'rev-list',
    '--reverse',
    '--no-merges',
    '--parents',
    `${base}..${head}`,
  )
    .trim()
    .split('\n')
    .filter(Boolean);
  for (const commit of commits) {
    const [sha, parent = git('hash-object', '-t', 'tree', '--stdin').trim()] =
      commit.split(' ');
    check(git('show', '-s', '--format=%B', sha), parent, sha, sha);
  }
  if (pullRequest) {
    check(
      `${pullRequest.title}\n\n${pullRequest.body ?? ''}`,
      base,
      head,
      'Proposed squash message',
    );
  }
  return commits.length;
}

if (import.meta.main) {
  const { graph } = JSON.parse(readFileSync(process.argv[2], 'utf8'));
  const { release } = JSON.parse(readFileSync('nx.json', 'utf8'));
  const event = process.env.GITHUB_EVENT_PATH
    ? JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'))
    : null;
  // Only new work is governed by this rollout; never relabel historical commits.
  const rollout = 'db8b76f81144e2e1e3f9c36dca59ffc8dfcd0594';
  const head = event?.pull_request?.head.sha ?? process.argv[4] ?? 'HEAD';
  let base =
    event?.pull_request?.base.sha ??
    process.argv[3] ??
    event?.before ??
    rollout;
  if (/^0+$/.test(base)) base = rollout;
  git('merge-base', '--is-ancestor', rollout, head);
  git('cat-file', '-e', `${base}^{commit}`);
  const count = checkCommitRange({
    graph,
    types: release.conventionalCommits.types,
    base: git('merge-base', base, head).trim(),
    head,
    pullRequest: event?.pull_request,
  });
  console.log(
    `Commit/lifecycle policy passed for ${count} commits${event?.pull_request ? ' and proposed squash message' : ''}.`,
  );
}
