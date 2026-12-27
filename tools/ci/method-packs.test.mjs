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
  assert.throws(check, /mismatched artifact/);

  // The wrapper must use only the already-built assets, even if the source changes.
  write('pack.json', { ...pack, version: 'other' });
  const staged = build('npm');
  assert.deepEqual(JSON.parse(readFileSync(join(staged, 'pack.json'))), pack);
  assert.throws(() => build('build'), /does not select/);
  writeFileSync(join(root, 'pack.json'), '{"id":"one","id":"two"}');
  assert.throws(() => build('build'), /duplicate JSON key/);
});
