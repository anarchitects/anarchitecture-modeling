// Run against the explicit graph; an inference plugin can later supply these
// same edges. The dependency installation is separate from the product workspace.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compareWorkspaceEdges, readCargoMetadata } from './graph.mjs';

const deps = realpathSync(process.argv[2] ?? 'node_modules');
const version = '24.1.1';
for (const name of ['nx', '@nx/js', '@nx/conformance']) {
  assert.equal(
    JSON.parse(readFileSync(join(deps, name, 'package.json'))).version,
    version,
    name,
  );
}
const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'cargo-conformance-')));
const env = {
  PATH: process.env.PATH,
  HOME: process.env.HOME,
  NX_NO_CLOUD: 'true',
  NX_CACHE_DIRECTORY: join(cwd, '.nx/cache'),
  NX_DAEMON: 'false',
  NX_ISOLATE_PLUGINS: 'false',
  NX_NATIVE_COMMAND_RUNNER: 'false',
  NX_TUI: 'false',
  NO_COLOR: '1',
  CI: 'true',
};
const options = { cwd, env, encoding: 'utf8' };
const write = (file, value) =>
  writeFileSync(
    join(cwd, file),
    typeof value === 'string' ? value : JSON.stringify(value, null, 2),
  );
symlinkSync(deps, join(cwd, 'node_modules'), 'dir');
write('package.json', {
  name: 'cargo-boundary-proof',
  private: true,
  devDependencies: {
    nx: version,
    '@nx/conformance': version,
    '@nx/js': version,
  },
});
write('nx.json', {
  conformance: {
    rules: [
      {
        rule: '@nx/conformance/enforce-project-boundaries',
        options: {
          depConstraints: [
            {
              sourceTag: 'type:core',
              onlyDependOnProjectsWithTags: ['type:core'],
            },
            {
              sourceTag: 'type:metamodel',
              onlyDependOnProjectsWithTags: ['type:core'],
            },
          ],
        },
      },
    ],
  },
});
write('Cargo.toml', '[workspace]\nresolver = "3"\nmembers = ["core","meta"]\n');
for (const name of ['core', 'meta']) {
  mkdirSync(join(cwd, name, 'src'), { recursive: true });
  write(name + '/src/lib.rs', '//! Boundary fixture.\n');
}
function declare(name, cargoDependency, nxDependencies) {
  const manifest = `[package]
name = "${name}"
version = "0.0.0"
edition = "2024"
publish = false
`;
  const dependency = cargoDependency
    ? `\n[dependencies]\n${cargoDependency} = { path = "../${cargoDependency}" }\n`
    : '';
  write(name + '/Cargo.toml', manifest + dependency);
  write(name + '/project.json', {
    name: 'rust-' + name,
    projectType: 'library',
    tags: [name === 'core' ? 'type:core' : 'type:metamodel'],
    implicitDependencies: nxDependencies,
  });
}
const nx = join(
  deps,
  'nx',
  JSON.parse(readFileSync(join(deps, 'nx/package.json'))).bin.nx,
);
function graph(label) {
  const file = label + '-graph.json';
  execFileSync(process.execPath, [nx, 'graph', '--file=' + file], options);
  return JSON.parse(readFileSync(join(cwd, file))).graph;
}
function fixtureEdges(label) {
  const metadata = readCargoMetadata(
    cwd,
    env,
    join(cwd, label + '-cargo.json'),
  );
  return compareWorkspaceEdges(metadata, graph(label));
}
function verify(expected, forbidden) {
  const label = forbidden ? 'forbidden' : 'allowed';
  execFileSync('cargo', ['generate-lockfile', '--offline'], options);
  const edges = fixtureEdges(label);
  assert.deepEqual(edges, [expected]);
  const run = spawnSync(process.execPath, [nx, 'conformance:check'], options);
  const output = run.stdout + run.stderr;
  console.log(
    edges.join(', '),
    'conformance exit',
    run.status,
    '\n' + output.trim(),
  );
  assert.equal(run.status, forbidden ? 1 : 0, output);
  const report = JSON.parse(
    readFileSync(join(cwd, 'dist/conformance-result.json')),
  );
  const [rule] = report.ruleResults;
  assert.equal(report.ruleResults.length, 1);
  assert.equal(
    rule.ruleSpecifier,
    '@nx/conformance/enforce-project-boundaries',
  );
  assert.equal(rule.resolvedStatus, 'enforced');
  const violations = rule.details.violations;
  assert.equal(violations.length, forbidden ? 1 : 0);
  if (forbidden) {
    assert.equal(violations[0].sourceProject, 'rust-core');
    assert.match(violations[0].message, /type:core.*only depend.*rust-meta/);
  }
  write(label + '-result.json', { edges, exit: run.status, report });
}
console.log('Nx / @nx/conformance ' + version + '; fixture ' + cwd);
declare('core', null, []);
declare('meta', 'core', ['rust-core']);
verify('rust-meta -> rust-core', false);
declare('meta', null, []);
declare('core', 'meta', []);
execFileSync('cargo', ['generate-lockfile', '--offline'], options);
assert.throws(
  () => fixtureEdges('missing'),
  /Cargo\/Nx edge mismatch at rust-core/,
);
console.log('Missing reverse edge rejected before running the rule');
declare('core', 'meta', ['rust-meta']);
verify('rust-core -> rust-meta', true);
