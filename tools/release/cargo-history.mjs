import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

// Nx owns the source directory across both releases. The crate name chooses
// which history that directory belongs to at a particular revision.
export const cargoProjects = ['modeling-core-rust', 'modeling-metamodel-rust'];
// #241 accepted the migration plan. Earlier commits describe the old crates.
export const brandedBaseline = 'a70329431a61f88ce84b8ea4969ea2f5a3abf0d4';

export function cargoHistory(project, name) {
  assert.ok(
    cargoProjects.includes(project),
    'Unknown Cargo project ' + project,
  );
  const original = project.slice(0, -'-rust'.length);
  const branded = name === 'anarchitects-' + original;
  assert.ok(
    branded || name === original,
    'Unexpected crate for ' + project + ': ' + name,
  );
  const prefix = branded ? 'anarchitects-' : '';
  return {
    tagPattern: prefix + '{projectName}@{version}',
    tagPrefix: prefix + project + '@',
    changelog: branded ? 'CHANGELOG.anarchitects.md' : 'CHANGELOG.md',
  };
}

// Use the same TOML parser as the Cargo release driver. Never check out a
// historical tree or execute its build scripts to inspect a commit or tag.
export function cargoPackageAt(revision, root) {
  const manifest = execFileSync('git', [
    'show',
    revision + ':' + root + '/Cargo.toml',
  ]);
  return JSON.parse(
    execFileSync(
      'python3',
      [
        '-I',
        '-c',
        'import json, sys, tomllib; print(json.dumps(tomllib.load(sys.stdin.buffer)["package"]))',
      ],
      { input: manifest },
    ),
  );
}

export function latestCargoTag({ name, root, tagPrefix }, revision) {
  const tag = execFileSync(
    'git',
    [
      'tag',
      '--merged',
      revision,
      '--sort=-version:refname',
      '--list',
      tagPrefix + '*',
    ],
    { encoding: 'utf8' },
  ).split('\n')[0];
  if (!tag) return null;
  const version = tag.slice(tagPrefix.length);
  assert.match(version, /^\d+\.\d+\.\d+$/, 'Invalid Cargo tag ' + tag);
  const pkg = cargoPackageAt('refs/tags/' + tag, root);
  assert.deepEqual(
    [pkg.name, pkg.version],
    [name, version],
    'Cargo tag does not match its manifest: ' + tag,
  );
  return tag;
}
