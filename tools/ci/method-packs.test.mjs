import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { stringify } from 'yaml';
import { fixtureInputs } from '../conformance/typescript.mjs';

test('a second method builds reproducibly and stages npm from the ZIP alone', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'method-pack-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, 'sample');
  mkdirSync(join(root, 'examples'), { recursive: true });
  const write = (path, data) =>
    writeFileSync(join(root, path), JSON.stringify(data));
  const { pack, pin, snapshot } = fixtureInputs();
  write('package.json', {
    name: '@anarchitects/method-pack-sample',
    version: '0.0.0',
    private: true,
    license: 'Apache-2.0',
  });
  write('pack.json', pack);
  write('examples/second.json', snapshot);
  write('examples/first.json', snapshot);
  writeFileSync(join(root, 'README.md'), 'Synthetic fixture');
  writeFileSync(join(root, 'unrelated.js'), 'throw new Error()');
  const build = (action) =>
    execFileSync('python3', ['tools/method-packs/archive.py', action, root], {
      encoding: 'utf8',
      stdio: 'pipe',
    }).trim();
  const file = build('build');
  const bytes = readFileSync(file);
  assert.deepEqual(readFileSync(build('build')), bytes);
  const extracted = join(dir, 'unpacked');
  execFileSync('python3', ['-m', 'zipfile', '-e', file, extracted]);
  const manifest = JSON.parse(readFileSync(join(extracted, 'manifest.json')));
  assert.deepEqual(manifest.pack, pin);
  assert.deepEqual(manifest.examples, [
    'examples/first.json',
    'examples/second.json',
  ]);
  assert.deepEqual(manifest.artifact, {
    id: 'method-pack-sample',
    version: '0.0.0',
  });
  const policy = join(dir, 'policy.json');
  writeFileSync(policy, JSON.stringify({ pack: pin, rules: [] }));
  const check = () =>
    execFileSync(
      'cargo',
      [
        'run',
        '--locked',
        '--quiet',
        '--manifest-path',
        'tools/conformance/rust/Cargo.toml',
        '--',
        '--method-pack',
        extracted,
        'method-pack-sample@0.0.0',
        policy,
      ],
      { encoding: 'utf8', stdio: 'pipe' },
    );
  assert.equal(check().match(/valid complete/g)?.length, 2);
  writeFileSync(
    join(extracted, 'manifest.json'),
    JSON.stringify({ ...manifest, requires: [pin] }),
  );
  assert.throws(check, /pack\.mismatch/);

  // The wrapper must use only the already-built assets, even if the source changes.
  write('pack.json', { ...pack, version: 'other' });
  const staged = build('npm');
  assert.deepEqual(JSON.parse(readFileSync(join(staged, 'pack.json'))), pack);
  assert.throws(() => build('build'), /does not select/);
  writeFileSync(join(root, 'pack.json'), '{"id":"one","id":"two"}');
  assert.throws(() => build('build'), /duplicate JSON key/);
});

test('one YAML source produces the same portable definition as JSON', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'method-yaml-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, 'sample');
  mkdirSync(join(root, 'examples'), { recursive: true });
  const save = (file, data) => writeFileSync(join(root, file), data);
  const { pack, snapshot } = fixtureInputs();
  save(
    'package.json',
    JSON.stringify({
      name: '@anarchitects/method-pack-sample',
      version: '0.0.0',
      private: true,
      license: 'Apache-2.0',
    }),
  );
  save('README.md', 'Synthetic method');
  save('examples/sample.json', JSON.stringify(snapshot));
  const build = () =>
    execFileSync('python3', ['tools/method-packs/archive.py', 'build', root], {
      encoding: 'utf8',
      stdio: 'pipe',
    }).trim();
  assert.throws(build, /exactly one/);
  save('pack.json', JSON.stringify(pack, null, 2) + '\n');
  const expected = readFileSync(build());
  const yaml = stringify(pack);
  save('pack.yaml', yaml);
  assert.throws(build, /exactly one/);
  rmSync(join(root, 'pack.json'));
  assert.deepEqual(readFileSync(build()), expected);
  assert.deepEqual(readFileSync(build()), expected);
  save('pack.yaml', stringify({ ...pack, contractVersion: 1 }));
  assert.throws(build, /exact pack pin/);
  for (const extra of [
    'id: duplicate',
    'nested: {a: 1, a: 2}',
    'alias: *unknown',
    'anchor: &id text',
    'tag: !custom foo',
    'tag: !!str 1',
    '<<: {key: value}',
    'false: value',
    'number: 9007199254740993',
    'number: 0.1234567890123456789',
    'number: .inf',
    'number: -0',
    'empty:',
    '---\nsecond: document',
  ]) {
    save('pack.yaml', yaml + extra + '\n');
    assert.throws(build, /Invalid Method Pack YAML/, extra);
  }
  save('pack.yaml', Buffer.from([0xff]));
  assert.throws(build, /Invalid Method Pack YAML/);
  rmSync(join(root, 'pack.yaml'));
  save('pack.yml', yaml);
  assert.deepEqual(readFileSync(build()), expected);
});
