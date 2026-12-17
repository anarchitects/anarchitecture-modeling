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

// The #242 source transition had three independently validated init
// commits. Only this linear series may omit the hypothetical squash check.
// Pin the two project trees and both Cargo manifest/lock pairs to the reviewed
// transition. A squash pushed to main still fails ordinary commit validation.
function preservedCargoTransition(base, head, commits, pr) {
  if (
    base !== '97b76720fc3720e673ab737d8d1a53fc3b8baec9' ||
    pr.title !==
      'build: switch the semantic crates to branded Cargo identities' ||
    !/^Refs #242$/m.test(pr.body ?? '') ||
    !/^Merge or rebase only\. Do not squash\.$/m.test(pr.body ?? '') ||
    /^BREAKING[ -]CHANGE:/m.test(pr.body) ||
    commits.length !== 3
  )
    return false;
  const scopes = [...cargoProjects, 'node-binding-reference'];
  let parent = base;
  for (const [i, commit] of commits.entries()) {
    const [sha, previous] = commit.split(' ');
    if (
      previous !== parent ||
      !git('show', '-s', '--format=%s', sha).startsWith(
        'init(' + scopes[i] + '): ',
      )
    )
      return false;
    const files = git('diff', '--name-only', '--no-renames', previous, sha)
      .trim()
      .split('\n');
    if (
      i < 2 &&
      !files.includes('packages/' + scopes[i].slice(0, -5) + '/rust/Cargo.toml')
    )
      return false;
    if (
      i === 2 &&
      (files.length !== 1 ||
        files[0] !== 'fixtures/node-binding-reference/probe.mjs')
    )
      return false;
    parent = sha;
  }
  const reviewed = {
    packages: '4e724b6e7e8014ee16ce0f048fc645c1e6536738',
    fixtures: 'b304039e9bc6ebf145e1751454ae8f30380ec7f0',
    'Cargo.toml': '45b848ff6b9da4414bd75afcebbe17da38fac449',
    'Cargo.lock': '749bfc6f8340218400344ecf8356e23b62b01082',
    'tools/conformance/rust/Cargo.toml':
      '9370904a9c3c38f2c30ed8df6ae5d0a7e48b242f',
    'tools/conformance/rust/Cargo.lock':
      '784325c49a56e02ec50c862f907bac169d792082',
  };
  return (
    parent === head &&
    Object.entries(reviewed).every(
      ([path, oid]) => git('rev-parse', head + ':' + path).trim() === oid,
    )
  );
}

// Separate owner approval for the #242 first-version preparation. The first
// tree pins the core-only commit. The second completes the pair and both locks.
// Neither the individual commit checks nor validation on push are bypassed.
function preservedCargoPreparation(base, head, commits, pr) {
  if (
    base !== '294debf3cca723bdbfc474ff53d85c741a4dc617' ||
    pr.title !== 'build: prepare the first branded Cargo releases' ||
    !/^Refs #242$/m.test(pr.body ?? '') ||
    !/^Merge or rebase only\. Do not squash\.$/m.test(pr.body ?? '') ||
    /^BREAKING[ -]CHANGE:/m.test(pr.body) ||
    commits.length !== 2
  )
    return false;
  const [core, parent] = commits[0].split(' ');
  if (parent !== base || commits[1] !== head + ' ' + core) return false;
  if (
    git('rev-parse', core + '^{tree}').trim() !==
      'e3fb74900bac3229be0b6203eb15c87360235df2' ||
    git('rev-parse', head + ':packages').trim() !==
      '52c212270d7ceebdca78eaf499a3df0a69207c9b' ||
    git('rev-parse', head + ':Cargo.lock').trim() !==
      '4ac8ba264aed1e092857f80c1a84dc00a587c303' ||
    git('rev-parse', head + ':tools/conformance/rust/Cargo.lock').trim() !==
      '51671241f89451a74a2963c97d7354ffe1de6ccd'
  )
    return false;
  const allowed = new Set([
    'Cargo.lock',
    'docs/cargo-release.md',
    'docs/releases.md',
    'packages/modeling-metamodel/rust/CHANGELOG.anarchitects.md',
    'packages/modeling-metamodel/rust/Cargo.toml',
    'packages/modeling-metamodel/rust/README.md',
    'tools/conformance/rust/Cargo.lock',
    'tools/release/check-commits.mjs',
  ]);
  const { files, deletedFiles } = changesBetween(core, head);
  return (
    !deletedFiles.length &&
    files.length === allowed.size &&
    files.every((file) => allowed.has(file))
  );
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
  if (
    pullRequest &&
    !preservedCargoTransition(base, head, commits, pullRequest) &&
    !preservedCargoPreparation(base, head, commits, pullRequest)
  ) {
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
    `Commit/lifecycle policy passed for ${count} commits${event?.pull_request ? ' and PR merge policy' : ''}.`,
  );
}
