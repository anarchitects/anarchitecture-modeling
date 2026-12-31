// Exercise the tracked working tree with private build outputs and Nx cache.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hostTarget } from '../../../bindings/node/loader.mjs';

const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'binding-reuse-')));
const env = {
  ...process.env,
  NX_DAEMON: 'false',
  NX_NO_CLOUD: 'true',
  NX_DISABLE_REMOTE_CACHE: 'true',
  NX_ISOLATE_PLUGINS: 'false',
  NX_TUI: 'false',
  NO_COLOR: '1',
  NX_CACHE_DIRECTORY: join(cwd, '.nx/cache'),
  NX_WORKSPACE_DATA_DIRECTORY: join(cwd, '.nx/workspace-data'),
};
delete env.NX_CLOUD_ACCESS_TOKEN;
delete env.NX_SKIP_NX_CACHE;
const run = (command, args, extra) =>
  execFileSync(command, args, {
    cwd,
    env: { ...env, ...extra },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
const host = hostTarget();
const names = ['modeling-core', 'modeling-metamodel'];
const read = (file) => readFileSync(join(cwd, file));
const hash = (file) => createHash('sha256').update(read(file)).digest('hex');
const outputs = names.flatMap((name) => [
  'dist/node-bindings/' + name,
  'dist/wasm-bindings/' + name,
  'packages/' + name + '/dist',
]);
function build(label, revision, hits) {
  const log = run(
    'yarn',
    [
      'nx',
      'run-many',
      '-t',
      'build',
      'wasm-build',
      '-p',
      ...names,
      '--outputStyle=static',
    ],
    { MODELING_SOURCE_REVISION: revision },
  );
  const replayed = [
    ...log.matchAll(/^> nx run (modeling-\w+):build\s+\[local cache/gm),
  ]
    .map((m) => m[1])
    .sort();
  assert.deepEqual(replayed, hits, log);
  const compiled = [...log.matchAll(/^Cargo (compiled|reused) (\S+)/gm)];
  assert.equal(compiled.length, 4, log);
  for (const name of names) {
    const node = 'dist/node-bindings/' + name;
    const wasm = 'dist/wasm-bindings/' + name;
    const receipt = JSON.parse(read(join(node, 'build-' + host + '.json')));
    const { binary, sha256, glue } = receipt;
    assert.equal(receipt.sourceRevision, revision);
    assert.equal(receipt.platform, host);
    assert.equal(receipt.profile, 'release');
    assert.deepEqual(JSON.parse(read(join(node, 'runtime.json'))), {
      binary,
      sha256,
      glue,
    });
    for (const [file, expected] of Object.entries({
      ...glue,
      [binary]: sha256,
    })) {
      assert.equal(hash(join(node, file)), expected);
      assert.equal(hash(join('packages', name, 'dist/native', file)), expected);
    }
    const web = JSON.parse(read(join(wasm, 'build.json')));
    assert.equal(web.target, 'wasm32-unknown-unknown');
    assert.equal(web.profile, 'release');
    for (const [file, expected] of Object.entries(web.artifacts))
      assert.equal(hash(join(wasm, file)), expected);
    for (const [file, expected] of Object.entries(web.inputs))
      assert.equal(hash(file), expected);
  }
  console.log(
    label,
    log.match(/Run duration:\s+(\S+)/)?.[1],
    replayed.length,
    'package hits',
  );
  return compiled
    .filter((m) => m[1] === 'reused')
    .map((m) => m[2])
    .sort();
}

function snapshot() {
  const files = {};
  for (const dir of outputs) {
    for (const file of readdirSync(join(cwd, dir), {
      recursive: true,
      withFileTypes: true,
    })) {
      if (!file.isFile() || file.name === 'build-' + host + '.json') continue;
      const path = join(file.parentPath, file.name).slice(cwd.length + 1);
      files[path] = hash(path);
    }
  }
  return files;
}

try {
  const tracked = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' })
    .split('\0')
    .filter(Boolean);
  for (const file of tracked) cpSync(file, join(cwd, file));
  run('yarn', ['install', '--immutable']);
  const first = '1'.repeat(40),
    second = '2'.repeat(40);
  assert.deepEqual(build('Cold', first, []), []);
  const cold = snapshot();
  const products = names
    .flatMap((name) => [name + '-node', name + '-wasm'])
    .sort();
  assert.deepEqual(build('Warm', first, names), products);
  for (const dir of outputs) rmSync(join(cwd, dir), { recursive: true });
  assert.deepEqual(build('Clean, changed revision', second, names), products);
  assert.deepEqual(snapshot(), cold);
  console.log(Object.keys(cold).length, 'restored file hashes matched');
  console.log(run(process.execPath, ['bindings/node/check.mjs', host]).trim());
  console.log(
    run(process.execPath, [
      '--import',
      './bindings/wasm/behavior-setup.mjs',
      'tools/conformance/typescript.mjs',
      'native',
      'dist/wasm-bindings',
    ]).trim(),
  );

  if (process.platform === 'darwin') {
    const addon = 'modeling-core-' + host + '.node';
    const file = 'dist/node-bindings/modeling-core/' + addon;
    const minimum = () => run('otool', ['-l', file]).match(/\bminos (\S+)/)[1];
    const initial = minimum();
    const alternate = initial === '13.0' ? '14.0' : '13.0';
    assert.ok(run('otool', ['-D', file]).includes('@rpath/' + addon));
    const command = [
      'nx',
      'run',
      'modeling-core-node:node-build',
      '--outputStyle=static',
    ];
    run('yarn', command, { MACOSX_DEPLOYMENT_TARGET: alternate });
    assert.equal(minimum(), alternate);
    assert.notEqual(hash(file), cold[file]);
    run('yarn', command);
    assert.equal(minimum(), initial);
    assert.equal(hash(file), cold[file]);
    console.log(
      'Verified Mach-O deployment targets',
      initial,
      alternate,
      initial,
    );
  }

  const glue = 'bindings/portable/js/metamodel/entry.mjs';
  const original = read(glue);
  appendFileSync(join(cwd, glue), '\n// Changed projection\n');
  assert.deepEqual(build('Metamodel glue', second, [names[0]]), products);
  writeFileSync(join(cwd, glue), original);
  const source = 'packages/modeling-core/rust/src/identity.rs';
  const changed = read(source)
    .toString()
    .replace('identity must be non-empty.', 'changed identity diagnostic.');
  assert.notEqual(changed, read(source).toString());
  writeFileSync(join(cwd, source), changed);
  assert.deepEqual(build('Semantic dependency', second, []), []);
  for (const file of Object.keys(cold).filter(
    (f) => f.endsWith('.node') || f.endsWith('.wasm'),
  ))
    assert.notEqual(hash(file), cold[file], file);
  for (const kind of ['node', 'wasm']) {
    assert.throws(
      () =>
        run(
          'yarn',
          [
            'nx',
            'run',
            `modeling-core-${kind}:${kind}-build`,
            '--outputStyle=static',
          ],
          {
            RUSTFLAGS: '--invalid-binding-proof-flag',
          },
        ),
      (e) => (e.stdout + e.stderr).includes('invalid-binding-proof-flag'),
    );
    assert.equal(
      existsSync(join(cwd, 'dist', kind + '-bindings', 'modeling-core')),
      false,
    );
  }
  console.log('Invalid flags blocked both producers and left no stale stage.');
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
