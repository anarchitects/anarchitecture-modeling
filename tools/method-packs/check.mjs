import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  readdirSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, basename, dirname } from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { stringify } from 'yaml';
import { checkProjection } from './workbench.mjs';
import { checkCases, fixtureInputs } from '../conformance/typescript.mjs';

const root = resolve(process.argv[2]);
const candidate =
  process.argv[3] === '--candidate' ? resolve(process.argv[4]) : null;
const installed = process.argv[3] === '--installed';
const { cases, change, checkView } = await import(
  pathToFileURL(join(root, 'tests/cases.mjs'))
);
const project = 'method-pack-' + basename(root);
const temp = mkdtempSync(join(tmpdir(), project + '-'));
const read = (file) => JSON.parse(readFileSync(file, 'utf8'));
const write = (file, data) => writeFileSync(file, JSON.stringify(data));
const run = (cmd, args, cwd) =>
  execFileSync(cmd, args, { cwd, encoding: 'utf8' });
const npm = (cwd, ...args) =>
  run('npm', [...args, '--ignore-scripts', '--no-fund', '--no-audit'], cwd);
const archive = (dir, action) =>
  run('python3', ['tools/method-packs/archive.py', action, dir]).trim();

// Build outside the repository. Only the two public crates are in scope.
function standaloneConsumer() {
  const app = join(temp, 'standalone');
  mkdirSync(join(app, 'src'), { recursive: true });
  copyFileSync(
    'tools/method-packs/native-consumer.rs',
    join(app, 'src/main.rs'),
  );
  if (installed || candidate) {
    for (const file of ['Cargo.toml', 'Cargo.lock']) {
      copyFileSync(
        join(
          'tools/method-packs/consumer',
          file === 'Cargo.toml' ? 'Cargo.toml.in' : file,
        ),
        join(app, file),
      );
    }
    run(
      'cargo',
      ['build', '--locked', '--target-dir', join(app, 'target')],
      app,
    );
  } else {
    const dependencies = ['core', 'metamodel'].map(
      (name) =>
        `anarchitects-modeling-${name} = { path = ${JSON.stringify(resolve('packages/modeling-' + name + '/rust'))} }`,
    );
    writeFileSync(
      join(app, 'Cargo.toml'),
      `[package]
name = "pack-consumer"
version = "0.0.0"
edition = "2024"
[dependencies]
${dependencies.join('\n')}
`,
    );
    run('cargo', [
      'build',
      '--offline',
      '--manifest-path',
      join(app, 'Cargo.toml'),
      '--target-dir',
      join(app, 'target'),
    ]);
  }
  return join(
    app,
    'target/debug/pack-consumer' + (process.platform === 'win32' ? '.exe' : ''),
  );
}

function nativeConsumer() {
  const output = run('cargo', [
    'build',
    '--locked',
    '--manifest-path',
    'tools/conformance/rust/Cargo.toml',
    '--message-format=json',
  ]);
  const { executable } = output
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
    .find(
      (event) =>
        event.target?.name === 'modeling-conformance' && event.executable,
    );
  return executable;
}

function native(executable, suites) {
  write(join(temp, 'manifest.json'), {
    fixtureVersion: 1,
    inputs: 'inputs.json',
    suites: Object.keys(suites),
    negativeControl: '',
  });
  write(join(temp, 'inputs.json'), []);
  for (const [name, tests] of Object.entries(suites))
    write(join(temp, name), tests);
  const result = spawnSync(executable, ['--fixtures', temp], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  if (result.error) throw result.error;
  const report = JSON.parse(result.stdout);
  assert.deepEqual(
    report.cases.filter((c) => c.status !== 'passed'),
    [],
  );
  assert.equal(result.status, 0);
  assert.equal(report.summary.passed, Object.values(suites).flat().length);
  console.log('Rust:', report.summary.passed, 'passed');
}

function install(stage, dir, files, identity) {
  const app = dir + '-consumer';
  mkdirSync(app);
  write(join(app, 'package.json'), { private: true });
  let tarball = stage;
  if (!candidate) {
    const [tar] = JSON.parse(npm(app, 'pack', '--offline', '--json', stage));
    assert.deepEqual(
      tar.files.map((f) => f.path).sort(),
      [...files, 'package.json'].sort(),
    );
    tarball = join(app, tar.filename);
  }
  npm(app, 'install', '--offline', '--no-save', tarball);
  const local = createRequire(join(app, 'package.json'));
  const name = '@anarchitects/' + identity.id;
  const pkg = local(name + '/package.json');
  assert.equal(pkg.version, identity.version);
  assert.equal(pkg.dependencies, undefined);
  assert.equal(pkg.scripts, undefined);
  const location = dirname(local.resolve(name + '/package.json'));
  for (const file of files)
    assert.deepEqual(
      readFileSync(join(location, file)),
      readFileSync(join(dir, file)),
      file,
    );
  assert.deepEqual(local(name + '/manifest'), read(join(dir, 'manifest.json')));
  assert.deepEqual(
    local(name + '/example'),
    local(
      name +
        '/examples/' +
        basename(local(name + '/manifest').examples[0], '.json'),
    ),
  );
  return local;
}

function consume(executable, standalone, source, label) {
  const version = read(join(source, 'package.json')).version;
  const zip = join(
    candidate ?? join(source, 'dist/portable'),
    project + '-' + version + '.zip',
  );
  const dir = join(temp, label);
  // Only unpack the archive built locally from the reviewed inputs.
  run('python3', ['-m', 'zipfile', '-e', zip, dir]);
  const manifest = read(join(dir, 'manifest.json'));
  assert.deepEqual(manifest.artifact, { id: project, version });
  const optional = ['workbench', 'coverage'];
  const files = [
    ...optional
      .map((key) => key + '.json')
      .filter((file) => existsSync(join(source, file))),
    'manifest.json',
    'pack.json',
    'README.md',
    'LICENSE',
    'NOTICE',
    ...manifest.examples,
  ];
  assert.deepEqual(
    readdirSync(dir, { recursive: true }).sort(),
    [...files, 'examples'].sort(),
  );
  const policyFile = join(source, 'tests/consumer.json');
  const policy = read(policyFile);
  const { id, version: semantic, contractVersion } = policy.pack;
  const { dimension } = read(
    join(dir, manifest.examples[0]),
  ).profile.selections.find((s) => s.pack.id === id);
  process.stdout.write(
    run(standalone, [
      dir,
      project,
      version,
      id,
      semantic,
      contractVersion,
      dimension,
    ]),
  );
  if (executable) {
    const args = ['--method-pack', dir, project + '@' + version, policyFile];
    process.stdout.write(run(executable, args));
    const mismatch = spawnSync(
      executable,
      [...args.slice(0, 2), project + '@wrong', policyFile],
      { encoding: 'utf8' },
    );
    assert.equal(mismatch.status, 1);
    assert.match(mismatch.stderr, /pack\.mismatch/);
  }
  const wrapper = candidate
    ? read(join(candidate, 'provenance.json')).npm
    : null;
  const local =
    (installed || wrapper) &&
    install(
      wrapper ? join(candidate, wrapper.file) : join(source, 'dist/npm'),
      dir,
      files,
      manifest.artifact,
    );
  const name = '@anarchitects/' + project;
  const pack = local ? local(name) : read(join(dir, 'pack.json'));
  const examples = Object.fromEntries(
    manifest.examples.map((file) => {
      const key = basename(file, '.json');
      return [
        key,
        local ? local(name + '/examples/' + key) : read(join(dir, file)),
      ];
    }),
  );
  const companions = {};
  for (const key of optional) {
    const file = key + '.json';
    const entry = name + '/' + key;
    if (files.includes(file)) {
      companions[key] = local ? local(entry) : read(join(dir, file));
      assert.deepEqual(companions[key], {
        ...read(join(source, file)),
        artifact: manifest.artifact,
      });
    } else if (local) {
      assert.throws(() => local.resolve(entry), {
        code: 'ERR_PACKAGE_PATH_NOT_EXPORTED',
      });
    }
  }
  if (companions.coverage)
    assert.deepEqual(companions.coverage.pack, manifest.pack);
  return { pack, examples, policy, workbench: companions.workbench };
}

function variant(original) {
  const source = join(temp, basename(root));
  mkdirSync(join(source, 'examples'), { recursive: true });
  mkdirSync(join(source, 'tests'));
  copyFileSync(join(root, 'README.md'), join(source, 'README.md'));
  const pkg = read(join(root, 'package.json'));
  pkg.version += '-fixture.1';
  write(join(source, 'package.json'), pkg);
  const { pack, examples, policy } = structuredClone(original);
  const version = change(pack, examples);
  assert.notEqual(version, policy.pack.version);
  // Repin references in the disposable fixture, including the consumer policy.
  const save = (path, value) => {
    const json = JSON.stringify(value, (_, v) =>
      v?.id === policy.pack.id &&
      v.contractVersion === policy.pack.contractVersion
        ? { ...v, version }
        : v,
    );
    writeFileSync(
      join(source, path),
      path === 'pack.yaml' ? stringify(JSON.parse(json)) : json,
    );
  };
  save('pack.yaml', pack);
  save('tests/consumer.json', policy);
  for (const [key, value] of Object.entries(examples))
    save('examples/' + key + '.json', value);
  archive(source, 'build');
  archive(source, 'npm');
  return source;
}

async function bindings(suites, original) {
  const lock = read('tools/method-packs/consumer/npm-lock.json');
  write(join(temp, 'package.json'), lock.packages['']);
  write(join(temp, 'package-lock.json'), lock);
  const graphical = Boolean(original.workbench);
  npm(
    temp,
    'ci',
    graphical ? '--include=dev' : '--omit=dev',
    '--prefer-offline',
  );
  // Resolve import-only exports from the isolated consumer, outside the workspace.
  const entry = join(temp, 'consumer.mjs');
  writeFileSync(
    entry,
    `export const load = (names, suffix) => Promise.all(names.map(name=>import('@anarchitects/modeling-'+name+suffix)));`,
  );
  const { load } = await import(pathToFileURL(entry));
  const names = ['core', 'metamodel'];
  if (graphical) names.push('workbench');
  for (const suffix of ['', '/wasm']) {
    const [core, meta, workbench] = await load(names, suffix);
    if (suffix) {
      // Node has no file: fetch. Supply only the installed WASM resources.
      const saved = globalThis.fetch;
      try {
        globalThis.fetch = async (url) => {
          assert.equal(url.protocol, 'file:');
          return new Response(readFileSync(url), {
            headers: { 'Content-Type': 'application/wasm' },
          });
        };
        await Promise.all([core.init(), meta.init(), workbench?.init()]);
      } finally {
        globalThis.fetch = saved;
      }
    }
    if (workbench) {
      checkProjection(workbench.execute, original, meta, checkView);
      console.log(suffix ? 'WASM' : 'Node-API', 'Workbench projection passed');
    }
    for (const [name, cases] of Object.entries(suites)) {
      checkCases(core, meta, {}, cases, name);
      console.log(suffix ? 'WASM' : 'Node-API', name, cases.length, 'passed');
    }
  }
}

try {
  const executable = candidate ? null : nativeConsumer();
  const standalone = standaloneConsumer();
  const original = consume(executable, standalone, root, 'original');
  const suites = { 'original.json': cases(original, null, fixtureInputs()) };
  if (installed) {
    const changed = consume(
      executable,
      standalone,
      variant(original),
      'changed',
    );
    suites['changed.json'] = cases(changed, original.pack, fixtureInputs());
  }
  if (executable) native(executable, suites);
  if (installed || candidate) await bindings(suites, original);
} finally {
  rmSync(temp, { recursive: true, force: true });
}
