import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  symlinkSync,
  rmSync,
  realpathSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const nxJson = JSON.parse(readFileSync(join(root, 'nx.json'), 'utf8'));
const names = ['modeling-core', 'modeling-metamodel'];
const projectRoot = (name) =>
  name.startsWith('method-pack-')
    ? 'packages/method-pack/' + name.slice('method-pack-'.length)
    : `packages/${name}`;

function dryRun({
  versions,
  commits,
  first = false,
  projects = names,
  fixtureProjects = nxJson.release.projects,
  dependency = false,
  apply = false,
  changelogs = false,
}) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'foundation-release-')));
  const env = {
    ...process.env,
    NX_WORKSPACE_ROOT_PATH: dir,
    NX_DAEMON: 'false',
    NX_ISOLATE_PLUGINS: 'false',
    NX_NO_CLOUD: 'true',
    NX_INTERACTIVE: 'false',
    NX_WORKSPACE_DATA_DIRECTORY: join(dir, '.nx/workspace-data'),
  };
  // Never forward CI tokens to disposable fixtures.
  for (const key of [
    'NX_CLOUD_ACCESS_TOKEN',
    'NX_CLOUD_AUTH_TOKEN',
    'NX_CLOUD_PERSONAL_ACCESS_TOKEN',
    'GITHUB_TOKEN',
    'GH_TOKEN',
    'NODE_AUTH_TOKEN',
    'NPM_TOKEN',
  ])
    delete env[key];
  const run = (cmd, args) =>
    execFileSync(cmd, args, {
      cwd: dir,
      env,
      encoding: 'utf8',
      timeout: 60000,
      stdio: 'pipe',
    });
  const git = (...args) => run('git', args).trim();
  const json = (file, value) =>
    writeFileSync(join(dir, file), JSON.stringify(value));
  try {
    symlinkSync(join(root, 'node_modules'), join(dir, 'node_modules'), 'dir');
    writeFileSync(
      join(dir, '.gitignore'),
      'node_modules/\n.nx/\nresult.json\n',
    );
    const config = {
      release: { ...nxJson.release, projects: fixtureProjects },
      namedInputs: {
        default: [
          '{projectRoot}/**/*',
          '{workspaceRoot}/nx.json',
          '{workspaceRoot}/tools/ci/**/*',
          '{workspaceRoot}/bindings/**/*',
        ],
      },
    };
    json('nx.json', config);
    json('package.json', {
      private: true,
      devDependencies: {},
      workspaces: ['packages/*', 'packages/method-pack/*'],
      packageManager: 'yarn@4.18.1',
    });
    const lock = '__metadata:\n  version: 10\n';
    // Already resolved before the root adds the direct authoring dependency.
    const workspaceLock = `"yaml@npm:2.9.0":
  version: 2.9.0
  resolution: "yaml@npm:2.9.0"
  languageName: node
  linkType: hard

"@anarchitecture-modeling/source@workspace:.":
  version: 0.0.0-use.local
  resolution: "@anarchitecture-modeling/source@workspace:."
  languageName: unknown
  linkType: soft
  dependencies:
    nx: "npm:24.1.1"
`;
    writeFileSync(
      join(dir, 'yarn.lock'),
      commits.some((c) => c.yaml) ? lock + workspaceLock : lock,
    );
    for (const name of fixtureProjects) {
      const root = projectRoot(name);
      mkdirSync(join(dir, root), { recursive: true });
      json(`${root}/project.json`, {
        name,
        root,
        targets: { build: { executor: 'nx:noop', inputs: ['default'] } },
        ...(dependency && name === names[1]
          ? { implicitDependencies: [names[0]] }
          : {}),
      });
      json(`${root}/package.json`, {
        name: `@anarchitects/${name}`,
        version: versions[name] ?? '0.0.0',
        ...(dependency && name === names[1]
          ? { dependencies: { '@anarchitects/modeling-core': 'workspace:*' } }
          : {}),
      });
      writeFileSync(
        join(dir, root, 'index.js'),
        'export const initial = true;\n',
      );
    }
    const adapter = 'packages/modeling-core/bindings/napi';
    mkdirSync(join(dir, adapter), { recursive: true });
    json(adapter + '/project.json', { name: 'modeling-core-node' });
    const baseline = 'tools/boundaries/runtime-baseline.json';
    if (commits.some((commit) => commit.baseline)) {
      mkdirSync(dirname(join(dir, baseline)), { recursive: true });
      json(baseline, { packages: {} });
    }
    git('init', '--quiet');
    git('config', 'user.name', 'Release fixture');
    git('config', 'user.email', 'fixture@example.invalid');
    git('config', 'commit.gpgsign', 'false');
    git('config', 'tag.gpgsign', 'false');
    git('add', '.');
    git('commit', '--quiet', '-m', 'chore: synthetic baseline');
    for (const [name, version] of Object.entries(versions)) {
      if (version !== '0.0.0') git('tag', `${name}@${version}`);
    }
    for (const [index, commit] of commits.entries()) {
      if (commit.merge) git('switch', '--quiet', '-c', 'topic');
      if (commit.project)
        writeFileSync(
          join(dir, projectRoot(commit.project), commit.file ?? 'index.js'),
          commit.file === 'pack.json'
            ? JSON.stringify({ version: index })
            : `export const value = ${index};\n`,
        );
      if (commit.baseline)
        json(baseline, { packages: { [commit.baseline]: { hash: index } } });
      if (commit.packInputs) {
        config.namedInputs.methodPackSources = ['{projectRoot}/pack.yaml'];
        json('nx.json', config);
      }
      if (commit.yaml) {
        const manifest = JSON.parse(
          readFileSync(join(dir, 'package.json'), 'utf8'),
        );
        manifest.devDependencies = { yaml: '2.9.0' };
        json('package.json', manifest);
        writeFileSync(
          join(dir, 'yarn.lock'),
          lock + workspaceLock + '    yaml: "npm:2.9.0"\n',
        );
      }
      if (commit.shared) {
        const path = join(dir, commit.shared);
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, String(index));
      }
      git('add', '.');
      git('commit', '--quiet', '-m', commit.message);
      if (commit.merge) {
        git('switch', '--quiet', '-');
        git('merge', '--no-ff', '--no-commit', 'topic');
        if (commit.merge === 'edited') {
          writeFileSync(
            join(dir, projectRoot(names[0]), 'extra.js'),
            'export {};',
          );
          git('add', '.');
        }
        git(
          'commit',
          '--quiet',
          '-m',
          'Merge pull request #1 from fixture/topic',
        );
      }
    }
    const before = {
      head: git('rev-parse', 'HEAD'),
      tags: git('tag'),
      status: git('status', '--porcelain'),
    };
    const args = {
      projects,
      dryRun: true,
      gitCommit: false,
      gitTag: false,
      gitPush: false,
      stageChanges: false,
      ...(first ? { firstRelease: true, specifier: '0.0.1' } : {}),
    };
    // Fixture-only disk fallback permits proving non-bumping init without an existing tag.
    const override = { version: { fallbackCurrentVersionResolver: 'disk' } };
    const script = apply
      ? `import(${JSON.stringify(new URL('./version.mjs', import.meta.url).href)}).then(({versionSource})=>versionSource(${JSON.stringify(first ? 'first' : 'next')},${JSON.stringify(projects)}))
      .then(r=>require('node:fs').writeFileSync('result.json',JSON.stringify(r.projectsVersionData)))
      .catch(e=>{console.error(e);process.exitCode=1});`
      : `const {ReleaseClient}=require(${JSON.stringify(resolve(root, 'node_modules/nx/dist/release/index.js'))});
      new ReleaseClient(${JSON.stringify(override)}).releaseVersion(${JSON.stringify(args)})
      .then(r=>require('node:fs').writeFileSync('result.json',JSON.stringify(r.projectsVersionData)))
      .catch(e=>{console.error(e);process.exitCode=1});`;
    try {
      const invocation = changelogs
        ? [
            join(root, 'tools/release/preview.mjs'),
            '--changelogs',
            'result.json',
            first ? 'first' : 'next',
            ...projects,
          ]
        : ['-e', script];
      const output = run(process.execPath, invocation);
      if (process.env.RELEASE_TEST_DEBUG) console.log(output);
    } catch (e) {
      throw new Error(`Nx dry run failed:\n${e.stdout}\n${e.stderr}`);
    }
    if (apply) {
      const result = JSON.parse(readFileSync(join(dir, 'result.json'), 'utf8'));
      assert.equal(
        git('rev-parse', 'HEAD'),
        before.head,
        'No automatic release commit',
      );
      assert.equal(git('tag'), before.tags, 'No automatic tags');
      assert.equal(
        git('diff', '--cached', '--name-only'),
        '',
        'Changes remain unstaged for review',
      );
      for (const [name, data] of Object.entries(result)) {
        const manifest = JSON.parse(
          readFileSync(join(dir, projectRoot(name), 'package.json'), 'utf8'),
        );
        assert.equal(manifest.version, data.newVersion ?? data.currentVersion);
        if (data.newVersion)
          assert.ok(
            readFileSync(
              join(dir, projectRoot(name), 'CHANGELOG.md'),
              'utf8',
            ).includes(data.newVersion),
          );
        if (dependency && name === names[1])
          assert.equal(
            manifest.dependencies['@anarchitects/modeling-core'],
            'workspace:*',
          );
      }
      if (first) {
        git('add', '.');
        git('commit', '--quiet', '-m', 'chore: prepare first release');
        run(process.execPath, [
          '-e',
          `const {releaseVersion}=require(${JSON.stringify(resolve(root, 'node_modules/nx/dist/release/index.js'))});
          releaseVersion(${JSON.stringify(args)}).then(r=>require('node:fs').writeFileSync('result.json',JSON.stringify(r.projectsVersionData)));`,
        ]);
        const candidate = JSON.parse(
          readFileSync(join(dir, 'result.json'), 'utf8'),
        );
        for (const data of Object.values(candidate)) {
          assert.equal(data.currentVersion, '0.0.1');
          assert.equal(data.newVersion, '0.0.1');
        }
      }
      return result;
    }
    assert.deepEqual(
      {
        head: git('rev-parse', 'HEAD'),
        tags: git('tag'),
        status: git('status', '--porcelain'),
      },
      before,
      'Dry runs must not change manifests, lockfiles, commits or tags',
    );
    return JSON.parse(readFileSync(join(dir, 'result.json'), 'utf8'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('a nested method pack versions independently of both runtimes', () => {
  const pack = 'method-pack-er';
  const result = dryRun({
    versions: {
      'modeling-core': '0.1.1',
      'modeling-metamodel': '0.1.1',
      [pack]: '0.0.1',
    },
    projects: nxJson.release.projects,
    commits: [
      {
        project: pack,
        file: 'pack.json',
        message: `feat(${pack}): extend attribute domains`,
      },
    ],
  });
  assert.equal(result[pack].newVersion, '0.0.2');
  for (const name of names) assert.equal(result[name].newVersion, null);
});

test('first release writes source versions and remains reproducible before tagging', () => {
  dryRun({
    versions: {},
    commits: [],
    first: true,
    apply: true,
    dependency: true,
  });
});

test('installed Nx calculates lifecycle, zero-major and stable versions without mutation', () => {
  const core = names[0],
    meta = names[1];
  const cases = [
    ['0.0.0', `init(${core}): initial implementation`, null],
    ['0.3.2', `fix(${core}): repair`, '0.3.3'],
    ['0.3.2', `feat(${core}): compatible extension`, '0.3.3'],
    ['0.3.2', `feat(${core})!: incompatible extension`, '0.4.0'],
    ['0.3.2', `fix(${core}): change\n\nBREAKING CHANGE: incompatible`, '0.4.0'],
    ['0.3.2', `docs(${core}): explain`, null],
    ['1.3.2', `feat(${core}): compatible extension`, '1.4.0'],
    ['1.3.2', `fix(${core})!: incompatible extension`, '2.0.0'],
    ...['perf', 'refactor', 'revert'].map((type) => [
      '0.3.2',
      `${type}(${core}): change`,
      '0.3.3',
    ]),
    ...['chore', 'style', 'test', 'e2e', 'build', 'ci'].map((type) => [
      '0.3.2',
      `${type}(${core}): maintain`,
      null,
    ]),
  ];
  for (const [version, message, expected] of cases) {
    const result = dryRun({
      versions: { [core]: version, [meta]: '0.1.7' },
      commits: [{ project: core, message }],
    });
    assert.equal(result[core].newVersion, expected, message);
    assert.equal(
      result[meta].newVersion,
      null,
      'independent unchanged package',
    );
  }
  const first = dryRun({
    versions: {},
    commits: [{ project: core, message: `init(${core}): create` }],
    first: true,
  });
  assert.equal(first[core].newVersion, '0.0.1');
  assert.equal(first[meta].newVersion, '0.0.1');
  const mixed = dryRun({
    versions: { [core]: '0.3.2' },
    commits: [
      { project: core, message: `fix(${core}): repair` },
      { project: meta, message: `init(${meta}): create` },
    ],
  });
  assert.equal(mixed[core].newVersion, '0.3.3');
  assert.equal(mixed[meta].newVersion, null);
  const dependent = dryRun({
    versions: { [core]: '0.3.2', [meta]: '0.1.7' },
    dependency: true,
    projects: [core],
    commits: [{ project: core, message: `fix(${core}): repair` }],
  });
  assert.equal(dependent[core].newVersion, '0.3.3');
  assert.equal(
    dependent[meta].newVersion,
    '0.1.8',
    'filtered release still includes dependent patch',
  );
});

test('source versioning uses installed Nx to update manifests and changelogs without commits or tags', () => {
  const [core, meta] = names;
  const result = dryRun({
    apply: true,
    dependency: true,
    projects: [core],
    versions: { [core]: '0.0.1', [meta]: '0.0.1' },
    commits: [{ project: core, message: `fix(${core}): repair` }],
  });
  assert.equal(result[core].newVersion, '0.0.2');
  assert.equal(result[meta].newVersion, '0.0.2');
});

test('preview-only wrapper renders selected and dependent changelogs and skips a no-op', () => {
  const versions = { 'modeling-core': '0.0.4', 'modeling-metamodel': '0.0.3' };
  const fixture = {
    versions,
    dependency: true,
    projects: [names[0]],
    changelogs: true,
  };
  const bumped = dryRun({
    ...fixture,
    commits: [
      { project: names[0], message: 'fix(modeling-core): repair identity' },
    ],
  });
  assert.equal(bumped.projectsVersionData[names[0]].newVersion, '0.0.5');
  assert.equal(bumped.projectsVersionData[names[1]].newVersion, '0.0.4');
  assert.match(bumped.changelogs[names[0]], /repair identity/);
  assert.match(bumped.changelogs[names[1]], /Updated modeling-core to 0\.0\.5/);
  const unchanged = dryRun({
    ...fixture,
    projects: names,
    commits: [{ project: names[0], message: 'docs: clarify identity' }],
  });
  assert.deepEqual(unchanged.changelogs, {});
  for (const project of names)
    assert.equal(unchanged.projectsVersionData[project].newVersion, null);
});

test('a nested private adapter init preserves both independent npm versions', () => {
  const versions = { 'modeling-core': '0.0.4', 'modeling-metamodel': '0.0.3' };
  const result = dryRun({
    versions,
    commits: [
      {
        project: names[0],
        file: 'bindings/napi/lib.rs',
        message: 'init(modeling-core-node): adapt host input',
      },
    ],
  });
  assert.deepEqual(Object.keys(result).sort(), names);
  for (const [name, version] of Object.entries(versions)) {
    assert.equal(result[name].currentVersion, version);
    assert.equal(result[name].newVersion, null);
  }
});

test('shared validation inputs keep an unchanged core out of the npm release', () => {
  const [core, meta] = names;
  const fixture = {
    versions: { [core]: '0.1.1', [meta]: '0.1.1' },
    dependency: true,
    commits: [
      {
        project: meta,
        packInputs: true,
        yaml: true,
        shared: 'tools/ci/check.mjs',
        message: 'feat(modeling-metamodel): load portable definitions',
      },
    ],
  };
  // Control with the same installed Nx, without the release wrapper.
  assert.equal(dryRun(fixture)[core].newVersion, '0.1.2');
  const { projectsVersionData, changelogs } = dryRun({
    ...fixture,
    changelogs: true,
  });
  assert.equal(projectsVersionData[core].newVersion, null);
  assert.equal(projectsVersionData[meta].newVersion, '0.1.2');
  assert.deepEqual(Object.keys(changelogs), [meta]);
  assert.match(changelogs[meta], /load portable definitions/);
  assert.doesNotMatch(changelogs[meta], /Updated modeling-core/);
  assert.deepEqual(dryRun({ ...fixture, apply: true }), projectsVersionData);
});

test('a metamodel feature with private bindings and its API baseline leaves core pinned', () => {
  const [core, meta] = names;
  const feature = {
    project: meta,
    shared: 'bindings/portable/metamodel/helpers.rs',
    baseline: meta,
    message: 'feat(modeling-metamodel): inspect deletion candidates',
  };
  const fixture = {
    versions: { [core]: '0.1.1', [meta]: '0.2.1' },
    dependency: true,
    commits: [feature],
  };
  const { projectsVersionData, changelogs } = dryRun({
    ...fixture,
    changelogs: true,
  });
  assert.equal(projectsVersionData[core].newVersion, null);
  assert.equal(projectsVersionData[meta].newVersion, '0.2.2');
  assert.doesNotMatch(changelogs[meta], /Updated modeling-core/);
  assert.deepEqual(dryRun({ ...fixture, apply: true }), projectsVersionData);
  for (const change of [
    { baseline: core },
    { shared: 'bindings/loader.mjs' },
  ]) {
    const result = dryRun({
      ...fixture,
      commits: [{ ...feature, ...change }],
      changelogs: true,
    });
    assert.equal(result.projectsVersionData[core].newVersion, '0.1.2');
  }
});

test('a scoped metamodel break survives clean merges without releasing core', () => {
  const [core, meta] = names;
  const feature = {
    project: meta,
    shared: 'bindings/portable/metamodel/wire.rs',
    baseline: meta,
    message:
      'feat(modeling-metamodel)!: require role membership\n\nBREAKING CHANGE: update the declaration',
  };
  const fixture = {
    versions: { [core]: '0.1.1', [meta]: '0.1.2' },
    dependency: true,
    commits: [{ ...feature, merge: 'clean' }],
  };
  assert.equal(dryRun(fixture)[core].newVersion, '0.2.0');
  const { projectsVersionData, changelogs } = dryRun({
    ...fixture,
    changelogs: true,
  });
  assert.equal(projectsVersionData[core].newVersion, null);
  assert.equal(projectsVersionData[meta].newVersion, '0.2.0');
  assert.deepEqual(Object.keys(changelogs), [meta]);
  assert.match(changelogs[meta], /update the declaration/);
  assert.deepEqual(dryRun({ ...fixture, apply: true }), projectsVersionData);
  for (const change of [
    { merge: 'edited' },
    { baseline: core },
    { shared: 'bindings/loader.mjs' },
    { message: 'feat!: require membership' },
    { project: core },
  ]) {
    const { projectsVersionData: retained } = dryRun({
      ...fixture,
      commits: [{ ...feature, ...change }],
      changelogs: true,
    });
    assert.equal(retained[core].newVersion, '0.2.0', JSON.stringify(change));
  }
});

test('release selection preserves shared payloads, breaking intent and required dependents', () => {
  const [core, meta] = names;
  const preview = (commits) =>
    dryRun({
      versions: { [core]: '0.1.1', [meta]: '0.1.1' },
      dependency: true,
      commits,
      changelogs: true,
    }).projectsVersionData;
  const tooling = {
    message: 'fix: improve validation',
    shared: 'tools/ci/check.mjs',
  };
  const versions = (commits) => {
    const data = preview(commits);
    return names.map((name) => data[name].newVersion);
  };
  assert.deepEqual(versions([tooling]), [null, null]);
  assert.deepEqual(
    versions([{ ...tooling, message: 'fix!: incompatible input' }]),
    ['0.2.0', '0.2.0'],
  );
  assert.deepEqual(
    versions([
      { message: 'fix: shared payload', shared: 'bindings/loader.mjs' },
    ]),
    ['0.1.2', '0.1.2'],
  );
  assert.deepEqual(
    versions([
      tooling,
      { message: 'fix(modeling-core): change identities', project: core },
    ]),
    ['0.1.2', '0.1.2'],
  );
  assert.deepEqual(
    versions([
      {
        message: 'fix: package the native adapter',
        project: core,
        file: 'bindings/napi/lib.rs',
        shared: 'tools/ci/check.mjs',
      },
    ]),
    ['0.1.2', '0.1.2'],
  );
});

test('a Workbench runtime break stays with its host while an independent pack ships its feature', () => {
  const workbench = 'modeling-workbench';
  const pack = 'method-pack-dimensional';
  const versions = {
    [names[0]]: '0.1.1',
    [names[1]]: '0.2.2',
    [pack]: '0.0.2',
    [workbench]: '0.0.1',
  };
  const host = {
    project: workbench,
    shared: 'bindings/portable/workbench/mod.rs',
    message: 'fix(modeling-workbench)!: require the updated embedded pin',
  };
  const feature = {
    project: pack,
    message: 'feat(method-pack-dimensional): add a view',
  };
  const fixture = {
    versions,
    fixtureProjects: Object.keys(versions),
    commits: [feature, host],
    projects: [pack],
  };
  assert.equal(dryRun(fixture)[pack].newVersion, '0.1.0');
  const preview = (input) =>
    dryRun({ ...fixture, ...input, changelogs: true }).projectsVersionData;
  const data = preview({});
  assert.equal(data[pack].newVersion, '0.0.3');
  assert.deepEqual(dryRun({ ...fixture, apply: true }), data);
  assert.equal(preview({ commits: [host] })[pack].newVersion, null);
  assert.equal(
    preview({ projects: [workbench] })[workbench].newVersion,
    '0.1.0',
  );
  const pair = preview({
    projects: names,
    dependency: true,
    commits: [
      host,
      {
        project: names[1],
        shared: 'bindings/wasm/browser-suite.mjs',
        message: 'feat(modeling-metamodel): validate registries',
      },
    ],
  });
  assert.equal(pair[names[0]].newVersion, null);
  assert.equal(pair[names[1]].newVersion, '0.2.3');
  for (const other of [
    { ...host, shared: 'bindings/loader.mjs' },
    { ...feature, message: 'feat(method-pack-dimensional)!: replace a pin' },
    { ...host, message: 'fix!: change shared inputs' },
    { ...host, merge: 'edited' },
  ])
    assert.equal(
      preview({ commits: [feature, host, other] })[pack].newVersion,
      '0.1.0',
    );
});

const packProjects = nxJson.release.projects.filter((name) =>
  name.startsWith('method-pack-'),
);
for (const project of packProjects) {
  const versions = {
    'modeling-core': '0.1.1',
    'modeling-metamodel': '0.2.0',
    ...Object.fromEntries(packProjects.map((name) => [name, '0.0.1'])),
  };
  test(`${project} plus shared checks leaves all other releases unchanged`, () => {
    const { projectsVersionData: data } = dryRun({
      versions,
      projects: nxJson.release.projects,
      changelogs: true,
      commits: [
        {
          message: `fix(${project}): change an example`,
          packInputs: true,
          project,
          file: 'pack.json',
          shared: 'tools/ci/check.mjs',
        },
      ],
    });
    for (const name of nxJson.release.projects)
      assert.equal(
        data[name].newVersion,
        name === project ? '0.0.2' : null,
        name,
      );
  });

  test(`the preview wrapper isolates first and subsequent ${project} releases from siblings`, () => {
    for (const first of [true, false]) {
      const { projectsVersionData, changelogs } = dryRun({
        versions: first ? { ...versions, [project]: '0.0.0' } : versions,
        projects: [project],
        first,
        changelogs: true,
        commits: [
          {
            project,
            file: 'pack.json',
            message:
              (first ? 'init' : 'fix') +
              '(' +
              project +
              '): describe the method',
          },
        ],
      });
      assert.deepEqual(Object.keys(projectsVersionData), [project]);
      assert.deepEqual(Object.keys(changelogs), [project]);
      assert.match(changelogs[project], /describe the method/);
      assert.equal(
        projectsVersionData[project].newVersion,
        first ? '0.0.1' : '0.0.2',
      );
    }
  });
}
