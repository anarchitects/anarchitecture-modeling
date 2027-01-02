import assert from 'node:assert/strict';
import { ReleaseClient } from 'nx/release';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { parse } from 'yaml';

const git = (...args) =>
  execFileSync('git', args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });

// Compare only these known build-only settings separately from the other
// inputs in a shared file. A changed resolution elsewhere keeps the Nx result.
function withoutPackSettings(file, text) {
  if (file === 'yarn.lock') {
    const lock = parse(text);
    delete lock['@anarchitecture-modeling/source@workspace:.']?.dependencies
      ?.yaml;
    return lock;
  }
  const json = JSON.parse(text);
  if (file === 'nx.json') delete json.namedInputs?.methodPackSources;
  else delete json.devDependencies?.yaml;
  return json;
}

function changesOnlyPackSettings(sha, file) {
  const read = (ref) => {
    if (!git('ls-tree', '--name-only', ref, '--', file)) return null;
    return withoutPackSettings(file, git('show', ref + ':' + file));
  };
  return isDeepStrictEqual(read(sha + '^'), read(sha));
}

// A negative proof only. Unknown paths (including shared bindings, build
// tooling and licensing) keep the full Nx proposal. Check both sides of moves.
function couldShip(project, file, sha) {
  const pack = project.startsWith('method-pack-')
    ? 'packages/method-pack/' + project.slice('method-pack-'.length) + '/'
    : null;
  const runtime = /^(modeling-(?:core|metamodel))(-rust)?$/.exec(project);
  if (!pack && !runtime) return true;
  if (/^(tools\/(ci|release|conformance)\/|docs\/proofs\/)/.test(file))
    return false;
  if (file.startsWith('packages/method-pack/'))
    return pack && file.startsWith(pack);
  if (file === 'nx.json') return !changesOnlyPackSettings(sha, file);
  if (file === 'package.json' || file === 'yarn.lock') {
    if (!changesOnlyPackSettings(sha, file)) return true;
    // Only the authoring dependency changed. JSON builds use Python alone.
    file = 'tools/method-packs/yaml.mjs';
  }
  if (file === 'tools/method-packs/yaml.mjs')
    return (
      pack &&
      !!git(
        'ls-tree',
        '--name-only',
        sha,
        '--',
        pack + 'pack.yaml',
        pack + 'pack.yml',
      )
    );
  if (file.startsWith('tools/method-packs/')) return !!pack;
  const owner = /^packages\/(modeling-core|modeling-metamodel)\/(.*)$/.exec(
    file,
  );
  if (!owner) return true;
  if (pack) return false;
  // npm ships compiled semantic code and private bindings. Cargo ships
  // the semantic crate. Metamodel also consumes its corresponding core.
  if (runtime[1] === 'modeling-core' && owner[1] !== runtime[1]) return false;
  return !runtime[2] || owner[2].startsWith('rust/');
}

// A stacked PR may wrap a change already in the log in a merge commit.
// Only skip when the base tree was unchanged and the merge added no edits.
function isCleanMerge(sha) {
  const base = git('merge-base', sha + '^1', sha + '^2').trim();
  const [before, first, second, result] = git(
    'rev-parse',
    ...[base, sha + '^1', sha + '^2', sha].map((ref) => ref + '^{tree}'),
  )
    .trim()
    .split('\n');
  return before === first && second === result;
}

// Core does not depend on metamodel. A scoped change still needs
// evidence in the owning project and must account for every changed path.
function metamodelOnly(sha, scope, files) {
  if (!['modeling-metamodel', 'modeling-metamodel-rust'].includes(scope))
    return false;
  const root = 'packages/modeling-metamodel/';
  if (
    !files.some((file) =>
      file.startsWith(scope.endsWith('-rust') ? root + 'rust/' : root),
    )
  )
    return false;
  return files.every((file) => {
    if (
      file.startsWith(root) ||
      file.startsWith('bindings/portable/metamodel/') ||
      file.startsWith('bindings/portable/js/metamodel/')
    )
      return true;
    // The common API guide accompanies both packages. A metamodel feature
    // can document its API here without changing the core runtime.
    if (
      [
        'docs/consumer/api.md',
        'bindings/node/reference-check.mjs',
        'bindings/wasm/browser-check.mjs',
        'bindings/wasm/browser-suite.mjs',
        'tools/binding-parity/replay.mjs',
      ].includes(file)
    )
      return true;
    if (file !== 'tools/boundaries/runtime-baseline.json') return false;
    const withoutMetamodel = (ref) => {
      if (!git('ls-tree', '--name-only', ref, '--', file)) return null;
      const snapshot = JSON.parse(git('show', ref + ':' + file));
      delete snapshot.packages['modeling-metamodel'];
      return snapshot;
    };
    return isDeepStrictEqual(
      withoutMetamodel(sha + '^'),
      withoutMetamodel(sha),
    );
  });
}

// Workbench embeds Foundation. Neither Foundation nor a Method Pack ships
// the Workbench host, its examples or its private runtime transport.
function workbenchOnly(scope, files) {
  return (
    ['modeling-workbench', 'modeling-workbench-rust'].includes(scope) &&
    files.some((file) => file.startsWith('packages/modeling-workbench/')) &&
    files.every(
      (file) =>
        file.startsWith('packages/modeling-workbench/') ||
        file.startsWith('bindings/portable/workbench/') ||
        file.startsWith('tools/workbench/'),
    )
  );
}

function releaseInputs(project, tag, types) {
  let changed = false;
  let workbenchBreak = false;
  const log = git(
    'log',
    '-z',
    '--format=%H%x00%P%x00%B',
    'refs/tags/' + tag + '..HEAD',
  );
  const fields = log.split('\0');
  for (let i = 0; i + 2 < fields.length; i += 3) {
    const sha = fields[i],
      parents = fields[i + 1].split(' '),
      message = fields[i + 2];
    const trailer = /^BREAKING[ -]CHANGE:/m.test(message);
    if (parents.length > 1) {
      if (
        parents.length === 2 &&
        /^Merge pull request #\d+ from /.test(message) &&
        !trailer &&
        isCleanMerge(sha)
      )
        continue;
      return { changed: true };
    }
    const header = /^([a-z][a-z0-9-]*)(?:\(([^)]+)\))?(!)?: /.exec(message);
    if (!header) return { changed: true };
    const breaking = Boolean(header[3]) || trailer;
    if (!breaking && types[header[1]]?.semverBump === 'none') continue;
    const files = git(
      'diff-tree',
      '--root',
      '--no-commit-id',
      '--no-renames',
      '--name-only',
      '-r',
      '-z',
      sha,
    )
      .split('\0')
      .filter(Boolean);
    if (
      !project.startsWith('modeling-workbench') &&
      workbenchOnly(header[2], files)
    ) {
      workbenchBreak ||= breaking;
      continue;
    }
    if (
      ((!breaking && project.startsWith('method-pack-')) ||
        ['modeling-core', 'modeling-core-rust'].includes(project)) &&
      metamodelOnly(sha, header[2], files)
    )
      continue;
    if (breaking || !files.length) return { changed: true };
    if (files.some((file) => couldShip(project, file, sha))) {
      changed = true;
    }
  }
  return { changed, workbenchBreak };
}

// Ask Nx for the full selection first, including its dependent closure.
// Re-run with only eligible roots and let Nx add any required dependents back.
// A companion's current version remains available for packaging and readback.
export async function planRelease(releaseVersion, options, units = []) {
  let calculate = releaseVersion;
  const preview = (projects) =>
    calculate({ ...options, projects, dryRun: true });
  const full = await preview(options.projects);
  const all = full.projectsVersionData;
  const { types } = JSON.parse(readFileSync('nx.json', 'utf8')).release
    .conventionalCommits;
  const candidates = Object.keys(all);
  const scopedProjects = new Set();
  const eligible = candidates.filter((project) => {
    const data = all[project];
    if (options.firstRelease || !data?.newVersion) return true;
    const prefix =
      units.find((u) => u.project === project)?.tagPrefix ?? project + '@';
    const input = releaseInputs(project, prefix + data.currentVersion, types);
    if (
      input.workbenchBreak &&
      units.length === 0 &&
      data.currentVersion.startsWith('0.')
    )
      scopedProjects.add(project);
    return input.changed;
  });
  const projects =
    eligible.length === candidates.length ? options.projects : eligible;
  // The only breaking input to these independent 0.x projects was external.
  // Let Nx re-evaluate their own commits. Preserve the broad calculation
  // on a shared break, an edited merge or an ambiguous range.
  const scoped =
    projects.length > 0 && projects.every((name) => scopedProjects.has(name));
  if (scoped) {
    const client = new ReleaseClient({
      conventionalCommits: { useCommitScope: true, types },
    });
    calculate = client.releaseVersion.bind(client);
  }
  let active = all;
  if (scoped || projects !== options.projects) {
    active = projects.length
      ? (await preview(projects)).projectsVersionData
      : {};
    for (const name of eligible) {
      if (scoped) {
        assert.equal(active[name].currentVersion, all[name].currentVersion);
        assert.ok(active[name].newVersion, 'Expected a retained release');
        continue;
      }
      assert.equal(
        active[name].newVersion,
        all[name].newVersion,
        'Nx changed a retained release proposal for ' + name,
      );
    }
  }
  const projectsVersionData = { ...active };
  for (const [name, data] of Object.entries(all)) {
    if (active[name]) continue;
    console.log(
      `Retaining ${name}@${data.currentVersion} as a companion. No release input changed.`,
    );
    projectsVersionData[name] = { ...data, newVersion: null };
  }
  async function apply() {
    assert.ok(projects.length, 'Nothing selected for release');
    const applied = await calculate({
      ...options,
      projects,
      dryRun: false,
    });
    assert.deepEqual(
      applied.projectsVersionData,
      active,
      'Nx version calculation changed after preview',
    );
    return { ...applied, projectsVersionData };
  }
  return { projectsVersionData, apply };
}
