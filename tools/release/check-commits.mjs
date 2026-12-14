import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { validateCommit } from './policy.mjs';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });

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
  const released = git('tag', '--list', '*@*')
    .trim()
    .split('\n')
    .map((tag) => tag.slice(0, tag.lastIndexOf('@')));
  function check(message, from, to, label) {
    try {
      validateCommit({
        message,
        ...changesBetween(from, to),
        baseGraph: graphAt(from),
        graph: graphAt(to),
        types,
        released,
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
