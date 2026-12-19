import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { parseArgs } from 'node:util';
import { nativeTargets } from '../../bindings/node/loader.mjs';
import { savePublishedReader } from './root-rollback.mjs';

const {
  values: {
    pair,
    support,
    lane,
    safari,
    report,
    parity,
    record,
    examples,
    'rust-roots': rustRoots,
    'rollback-readers': rollbackReaders,
  },
} = parseArgs({
  options: {
    pair: { type: 'string', default: 'dist/binding-candidates' },
    support: { type: 'string', default: 'dist/binding-inputs/support' },
    lane: { type: 'string' },
    safari: { type: 'boolean' },
    parity: { type: 'string' },
    record: { type: 'boolean' },
    'rust-roots': { type: 'boolean' },
    'rollback-readers': { type: 'string' },
    examples: { type: 'boolean' },
    report: { type: 'string' },
  },
});
if (rollbackReaders)
  assert.ok(
    rustRoots && parity && !record,
    'Rollback needs a verified Rust root pair',
  );
if (record) assert.ok(parity, 'Recording differences requires a parity oracle');
assert.ok(Object.hasOwn(nativeTargets, lane), 'Supply an explicit test lane');
assert.equal(
  process.platform + '-' + process.arch,
  lane.split('-').slice(0, 2).join('-'),
);
assert.equal(process.version, 'v24.24.0');
assert.equal(process.versions.napi, '10');
const glibc = process.report.getReport().header.glibcVersionRuntime;
if (lane === 'linux-x64-gnu') assert.equal(glibc, '2.39');
if (lane === 'linux-arm64-gnu') assert.equal(glibc, '2.36');
if (lane.endsWith('musl')) {
  assert.equal(glibc, undefined);
  assert.equal(readFileSync('/etc/alpine-release', 'utf8').trim(), '3.24.4');
}
const read = (file) => JSON.parse(readFileSync(file));
const write = (file, v) =>
  writeFileSync(file, JSON.stringify(v, null, 2) + '\n');
const sri = (bytes) =>
  'sha512-' + createHash('sha512').update(bytes).digest('base64');
const pins = read(new URL('./inputs.json', import.meta.url));
const receipts = {};
const packages = ['modeling-core', 'modeling-metamodel'];
const scratch = realpathSync(
  mkdtempSync(join(tmpdir(), 'modeling-installed-bindings-')),
);
const app = join(scratch, 'consumer'),
  tooling = join(scratch, 'tooling'),
  bin = join(scratch, 'bin');
const npm = realpathSync(
  execFileSync('which', ['npm'], { encoding: 'utf8' }).trim(),
);
const output = resolve(report ?? 'dist/binding-receipts/' + lane + '.json');
const env = {
  HOME: scratch,
  PATH: bin,
  TMPDIR: scratch,
  CI: 'true',
  npm_config_cache: join(scratch, 'cache'),
  npm_config_userconfig: join(scratch, 'user.npmrc'),
  npm_config_globalconfig: join(scratch, 'global.npmrc'),
  npm_config_registry: 'http://127.0.0.1:1',
  npm_config_offline: 'true',
  npm_config_audit: 'false',
  npm_config_fund: 'false',
  npm_config_engine_strict: 'true',
  npm_config_ignore_scripts: 'true',
};
const node = (args, cwd = app) =>
  execFileSync(process.execPath, args, { cwd, env, encoding: 'utf8' });
const install = (cwd, ...files) =>
  node(
    [
      npm,
      'install',
      '--offline',
      '--ignore-scripts',
      '--no-audit',
      '--no-fund',
      ...files,
    ],
    cwd,
  );
try {
  assert.ok(
    !scratch.startsWith(realpathSync('.') + '/'),
    'Consumer must be outside the workspace',
  );
  for (const dir of [app, tooling, bin]) mkdirSync(dir);
  symlinkSync(process.execPath, join(bin, 'node'));
  for (const f of [env.npm_config_userconfig, env.npm_config_globalconfig])
    writeFileSync(f, '');
  for (const cwd of [app, tooling])
    write(join(cwd, 'package.json'), { private: true, type: 'module' });
  const inputs = {};
  for (const [name, item] of Object.entries(pins.support)) {
    const bytes = readFileSync(join(support, item.filename));
    assert.equal(sri(bytes), item.integrity, name);
    const dest = join(scratch, item.filename);
    writeFileSync(dest, bytes);
    inputs[name] = dest;
  }
  for (const name of packages) {
    const receipt = read(join(pair, name, 'assembly.json')),
      a = receipt.artifact;
    assert.equal(basename(a.file), a.file);
    assert.equal(a.manifest.name, '@anarchitects/' + name);
    if (rustRoots) {
      assert.deepEqual(a.manifest.exports['.'], {
        node: { types: './dist/index.d.ts', import: './native/index.mjs' },
        default: { types: './wasm/index.d.ts', import: './wasm/index.mjs' },
      });
    }
    const bytes = readFileSync(join(pair, name, a.file));
    assert.equal(
      createHash('sha256').update(bytes).digest('hex'),
      a.sha256,
      name,
    );
    assert.equal(sri(bytes), a.integrity, name);
    const dest = join(scratch, a.file);
    writeFileSync(dest, bytes);
    inputs[name] = dest;
    receipts[a.manifest.name] = receipt;
  }
  assert.equal(new Set(Object.values(receipts).map((r) => r.source)).size, 1);
  assert.equal(
    new Set(Object.values(receipts).map((r) => r.nativeRun)).size,
    1,
  );
  if (process.env.MODELING_SOURCE_REVISION) {
    for (const r of Object.values(receipts)) {
      assert.equal(r.source, process.env.MODELING_SOURCE_REVISION);
      assert.equal(r.assembly, 'ci');
    }
  }
  write(join(app, 'pair.json'), receipts);
  copyFileSync(
    new URL('./installed.mjs', import.meta.url),
    join(app, 'proof.mjs'),
  );
  const hardCut = Object.values(receipts).every(
    (r) => r.artifact.manifest.exports['.'].node,
  );
  const baseline =
    (rollbackReaders || (hardCut && (parity || safari))) &&
    savePublishedReader({
      app,
      scratch,
      directory: rollbackReaders ?? 'dist/binding-parity/readers',
      tslib: inputs.tslib,
      install,
      node,
      npm,
    });
  install(app, inputs.tslib, inputs['modeling-core']);
  assert.ok(
    !existsSync(join(app, 'node_modules/@anarchitects/modeling-metamodel')),
  );
  node(['proof.mjs', lane, 'core']);
  install(app, inputs['modeling-metamodel']);
  const lock = read(join(app, 'package-lock.json'));
  for (const [name, receipt] of Object.entries(receipts))
    assert.equal(
      lock.packages['node_modules/' + name].integrity,
      receipt.artifact.integrity,
    );
  assert.equal(
    lock.packages['node_modules/tslib'].integrity,
    pins.support.tslib.integrity,
  );
  assert.deepEqual(Object.keys(lock.packages).sort(), [
    '',
    'node_modules/@anarchitects/modeling-core',
    'node_modules/@anarchitects/modeling-metamodel',
    'node_modules/tslib',
  ]);
  node(['proof.mjs', lane, 'pair']);
  node(['proof.mjs', lane, 'unsupported']);
  node(['proof.mjs', lane, 'missing']);
  node([npm, 'ci', '--offline', '--ignore-scripts']);
  node(['proof.mjs', lane, 'pair']);
  install(tooling, inputs.typescript);
  const declarations = packages.flatMap((name, i) => {
    const pkg = '@anarchitects/' + name;
    return [
      `import * as root${i} from '${pkg}';`,
      `import * as native${i} from '${pkg}/native';`,
      `import * as wasm${i} from '${pkg}/wasm';`,
      `const nativeAPI${i}:Omit<typeof root${i}, "init"> = native${i};`,
      `const wasmAPI${i}:typeof root${i} = wasm${i};`,
      `const init${i}:Promise<void> = wasm${i}.init();`,
    ];
  });

  for (const [module, resolution] of [
    ['Node16', 'Node16'],
    ['NodeNext', 'NodeNext'],
    ['ESNext', 'Bundler'],
  ]) {
    const hostChecks = hardCut
      ? packages.flatMap((_, i) =>
          resolution === 'Bundler'
            ? [`const browserInit${i}:Promise<void> = root${i}.init();`]
            : [
                `// @ts-expect-error Node roots load synchronously`,
                `root${i}.init();`,
              ],
        )
      : [];
    writeFileSync(
      join(app, 'consumer.mts'),
      [...declarations, ...hostChecks].join('\n'),
    );
    node([
      join(tooling, 'node_modules/typescript/bin/tsc'),
      '--ignoreConfig',
      '--strict',
      '--noEmit',
      '--target',
      'ES2022',
      '--module',
      module,
      '--moduleResolution',
      resolution,
      'consumer.mts',
    ]);
  }
  const { source, assembly, nativeRun } = Object.values(receipts)[0];
  const result = {
    source,
    assembly,
    nativeRun,
    lane,
    node: process.version,
    npm: node([npm, '--version']).trim(),
    system: execFileSync('uname', ['-mrs'], { encoding: 'utf8' }).trim(),
    glibc,
    executablePath: readdirSync(bin),
    offline: true,
    ignoreScripts: true,
    lockedReinstall: true,
    declarations: ['Node16', 'NodeNext', 'Bundler'],
    archives: Object.fromEntries(
      Object.entries(receipts).map(([name, r]) => [name, r.artifact.sha256]),
    ),
  };
  const matrix = parity && (await import('../binding-parity/check.mjs'));
  if (matrix)
    await matrix.collect({
      result,
      app,
      receipts,
      parity,
      node,
      safari,
      reference: baseline?.reference,
    });
  if (safari) {
    assert.equal(lane, 'darwin-arm64');
    const browserReport = join(scratch, 'safari.json');
    execFileSync(
      process.execPath,
      [
        'bindings/wasm/browser-check.mjs',
        '--installed',
        app,
        ...(baseline
          ? ['--reference', 'registry', '--root', baseline.reference]
          : []),
        '--report',
        browserReport,
        ...(parity ? ['--parity', join(app, 'oracle.json')] : []),
      ],
      { stdio: 'inherit' },
    );
    result.browser = read(browserReport);
  }
  mkdirSync(resolve(output, '..'), { recursive: true });
  if (examples) {
    const examplesReport = join(scratch, 'examples.json');
    assert.ok(
      process.env.MODELING_PARITY_PIN,
      'Select the independently pinned candidate pair',
    );
    execFileSync(
      process.execPath,
      [
        'tools/proofs/binding-public-examples.mjs',
        app,
        pair,
        examplesReport,
        process.env.MODELING_PARITY_PIN,
        safari ? 'safari' : 'node',
      ],
      { stdio: 'inherit' },
    );
    result.publicExamples = read(examplesReport);
    assert.equal(result.publicExamples.source, result.source);
    assert.deepEqual(result.publicExamples.archives, result.archives);
  }
  if (rollbackReaders) result.rootRollback = baseline.restore(result);
  write(output, result);
  if (matrix) matrix.checkReport(result, parity, record);
  else console.log(JSON.stringify(result, null, 2));
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
