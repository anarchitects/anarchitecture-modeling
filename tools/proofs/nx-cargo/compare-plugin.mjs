// Replay #299 at the last explicit baseline, even after plugin adoption.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkProjectGraph } from '../../ci/check-project-graph.mjs';
import { checkCrateEdges } from './graph.mjs';

const plugin = '@anarchitects/nx-rust';
const version = '0.0.4';
const nxVersion = '24.1.1';
const digest =
  'b2d1588444d315e43dacc9dc802e05b4b2e7ea21705f80099e146ba6a2f41e9f';
const repo = fileURLToPath(new URL('../../../', import.meta.url));
assert.equal(process.argv.length, 3, 'Usage: compare-plugin.mjs <nx-rust.tgz>');
const archive = realpathSync(process.argv[2]);
assert.equal(
  createHash('sha256').update(readFileSync(archive)).digest('hex'),
  digest,
);
const scratch = realpathSync(
  mkdtempSync(join(tmpdir(), 'modeling-rust-graph-')),
);
const cwd = join(scratch, 'checkout');
console.log('Evidence directory:', scratch);
const env = {
  HOME: process.env.HOME,
  PATH: process.env.PATH,
  NX_NO_CLOUD: 'true',
  NX_DAEMON: 'false',
  NX_ISOLATE_PLUGINS: 'false',
  NX_TUI: 'false',
  CARGO_NET_OFFLINE: 'true',
  RUSTUP_AUTO_INSTALL: '0',
  NO_COLOR: '1',
};
const run = (binary, args, options = env, stdio) =>
  execFileSync(binary, args, {
    cwd,
    env: options,
    stdio,
    encoding: 'utf8',
    timeout: 240000,
    maxBuffer: 32 * 1024 * 1024,
  }).trim();
const git = (...args) => run('git', args);
const read = (file) => JSON.parse(readFileSync(join(cwd, file), 'utf8'));
const write = (file, data) =>
  writeFileSync(join(cwd, file), JSON.stringify(data, null, 2) + '\n');
execFileSync('git', ['clone', '--quiet', '--no-local', repo, cwd], { env });
git('remote', 'remove', 'origin');
git(
  'checkout',
  '--quiet',
  '--detach',
  '57bdbdc583d9b271f511249770555aafac18faed',
);
console.log('Source:', git('rev-parse', 'HEAD'));
assert.equal(run('yarn', ['--version']), '4.18.1');
for (const tool of ['cargo', 'rustc']) {
  const toolVersion = run(tool, ['--version']);
  assert.equal(toolVersion.split(' ')[1], '1.100.1', toolVersion);
  console.log(toolVersion);
}
run('yarn', ['install', '--immutable', '--mode=skip-build']);

// Allow only frozen Cargo discovery during the probes, including child Nx calls.
const bin = join(scratch, 'bin');
mkdirSync(bin);
writeFileSync(
  join(bin, 'cargo'),
  `#!/bin/sh
case "$1" in metadata|locate-project) ;; *) exit 91 ;; esac
case " $* " in *" --frozen "*) ;; *) exit 92 ;; esac
printf '%s\\n' "$*" >> "$CARGO_TRACE"
exec "$REAL_CARGO" "$@"
`,
  { mode: 0o755 },
);
const cargo = run('which', ['cargo']);
function offline(label) {
  return {
    ...env,
    REAL_CARGO: cargo,
    CARGO_TRACE: join(scratch, label + '-commands.log'),
    PATH: bin + ':' + env.PATH,
    YARN_ENABLE_NETWORK: '0',
    npm_config_offline: 'true',
    NX_WORKSPACE_DATA_DIRECTORY: join(scratch, label + '-data'),
  };
}
function probe(label) {
  const options = offline(label);
  const snapshot = () =>
    git('diff', '--binary') + '\n' + git('status', '--porcelain', '-uall');
  const before = snapshot();
  // Nx graph --file may return success with a partial graph after plugin errors.
  const names = JSON.parse(
    run('yarn', ['nx', 'show', 'projects', '--json'], options),
  );
  const output = join(scratch, label + '.json');
  run(
    'yarn',
    [
      'nx',
      'run-many',
      '-t',
      'cargo-build',
      'cargo-build-release',
      'cargo-test',
      'binding-check',
      '--graph=' + output,
    ],
    options,
  );
  const { graph, tasks } = JSON.parse(readFileSync(output));
  assert.deepEqual(checkProjectGraph(graph).sort(), names.sort());
  if (label === 'inferred') {
    const owners = Object.keys(graph.nodes).filter(
      (name) => graph.nodes[name].data.metadata?.nxRust?.project === name,
    );
    assert.deepEqual(owners.sort(), crates.map(([name]) => name).sort());
    assert.match(
      readFileSync(options.CARGO_TRACE, 'utf8'),
      /^metadata .*--all-features/m,
    );
  }
  const edges = checkCrateEdges(
    cwd,
    options,
    graph,
    join(scratch, label + '-cargo.json'),
    { requireBindings: true },
  );
  assert.equal(edges.length, 7);
  const bindings = run(
    process.execPath,
    ['tools/binding-candidates/graph-check.mjs'],
    options,
  );
  writeFileSync(join(scratch, label + '-selection.log'), bindings + '\n');
  assert.equal(snapshot(), before, 'Discovery changed workspace files');
  for (const path of ['target', 'dist'])
    assert.ok(!existsSync(join(cwd, path)), path);
  const projects = Object.fromEntries(
    Object.entries(graph.nodes).map(([name, { data }]) => [
      name,
      {
        root: data.root,
        type: data.projectType,
        tags: data.tags,
        targets: data.targets,
        edges: graph.dependencies[name].map((e) => [e.target, e.type]).sort(),
      },
    ]),
  );
  console.log(
    label,
    Object.keys(projects).length,
    'projects,',
    edges.length,
    'Cargo edges,',
    Object.keys(tasks.dependencies).length,
    'scheduled tasks',
  );
  return { projects, order: tasks.dependencies, edges, bindings };
}

const baseline = probe('explicit');
run('yarn', [
  'add',
  '--dev',
  '--exact',
  '--mode=skip-build',
  plugin + '@' + version,
  '@nx/devkit@' + nxVersion,
]);
for (const name of ['nx', '@nx/devkit', '@nx/js'])
  assert.equal(
    read('node_modules/' + name + '/package.json').version,
    nxVersion,
    name,
  );
const installed = join(cwd, 'node_modules', plugin);
const manifest = read('node_modules/' + plugin + '/package.json');
assert.equal(manifest.name, plugin);
assert.equal(manifest.version, version);
assert.equal(manifest.license, 'Apache-2.0');
const expected = join(scratch, 'archive');
mkdirSync(expected);
run('tar', ['-xzf', archive, '--strip-components=1', '-C', expected]);
run('diff', ['-qr', expected, installed]);
console.log(
  plugin + '@' + version,
  'installed files match release SHA-256',
  digest,
);

// Only remove Cargo-to-Cargo edges, never distribution or fixture ownership.
const crates = Object.entries(baseline.projects).filter(([, p]) =>
  p.tags.includes('language:rust'),
);
assert.equal(crates.length, 6);
for (const [name, { root }] of crates) {
  const file = root + '/project.json';
  const project = read(file);
  const dependencies = (project.implicitDependencies ?? []).map(
    (to) => name + ' -> ' + to,
  );
  assert.deepEqual(
    dependencies.sort(),
    baseline.edges.filter((e) => e.startsWith(name + ' -> ')),
  );
  if (dependencies.length) {
    delete project.implicitDependencies;
    write(file, project);
  }
}
const nx = read('nx.json');
const registration = {
  plugin,
  include: ['Cargo.toml', 'packages/**/Cargo.toml'],
  options: { workspaceManifests: ['Cargo.toml'] },
};
nx.plugins.unshift(registration);
write('nx.json', nx);
// The workspace-wide cache defaults are unsafe for inferred binding builds.
// An unrelated graph error must not count as a successful negative control.
assert.throws(
  () =>
    run(
      'yarn',
      ['nx', 'show', 'projects', '--json'],
      offline('defaults'),
      'pipe',
    ),
  (error) => {
    const output = error.stdout + '\n' + error.stderr;
    writeFileSync(join(scratch, 'defaults.log'), output);
    return (
      error.status === 1 &&
      /modeling-(core|metamodel)-(node|wasm):cargo-build cannot cache unverified Cargo outputs/.test(
        output,
      )
    );
  },
  'Reassess default inference if the cache collision changes',
);
console.log(
  'Default task inference rejected unsafe binding caching as expected.',
);
registration.options.targetNames = {
  build: false,
  buildRelease: false,
  test: false,
  check: false,
  lint: false,
  format: false,
};
write('nx.json', nx);
const candidate = probe('inferred');
assert.deepEqual(candidate, baseline);
console.log(
  'Identical roots, tags, local edges, resolved targets, task ordering and binding selections.',
);
