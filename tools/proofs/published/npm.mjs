// Read-only proof of the pinned npm publications, independent of Cargo availability.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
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
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { verifyNpmProvenance } from '../../publishing/npm-provenance.mjs';
import { verifyPublishedArtifact } from '../../publishing/registry.mjs';
import { recover, saveReader } from './recovery.mjs';

// Keep the original #209 replay command and its immutable inputs intact.
const args = process.argv.slice(2);
const current = args[0] === '--release=0.1.1';
if (current) args.shift();
const [lane, destination, native] = args;
const inputs = current
  ? join(import.meta.dirname, '0.1.1')
  : import.meta.dirname;
const platforms = ['darwin-arm64', 'linux-x64-gnu', 'linux-x64-musl'];
if (current) platforms.push('darwin-x64', 'linux-arm64-gnu');
const registry = 'https://registry.npmjs.org';
const controller = current
  ? 'adb3749d2f6a024869f641574bf1b4a4a1a89535'
  : '6ee56a6019b7530481a94cb69e01d7dfbef0f60e';
const runs = {
  'modeling-core': current ? 50490851325 : 49768319359,
  'modeling-metamodel': current ? 50490851325 : 49769575935,
};
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const read = (file) => JSON.parse(readFileSync(file));
const write = (file, data) =>
  writeFileSync(file, JSON.stringify(data, null, 2) + '\n', { flag: 'wx' });
const host = (cmd, ...args) =>
  execFileSync(cmd, args, { encoding: 'utf8' }).trim();
const pinFile = join(inputs, 'pin.json');
assert.equal(
  sha(readFileSync(pinFile)),
  current
    ? '5426f7334587ca8738b60653db7431a6492c7554314ed664c0c84b6dd4b222f4'
    : 'e7b5152e952ea1b8550b9af0f964a14507306304f70d0175122723995783a9fd',
);
const pin = read(pinFile);
const lockFile = join(inputs, 'npm-lock.json');
const lockSha256 = sha(readFileSync(lockFile));
assert.equal(
  lockSha256,
  current
    ? '00137b636922ab78f84b179ff52f48e53568259da5baa9d80ab232a8f10826c2'
    : 'e1c47dd8dcf7574e40735363a68fa4025030bb0156fbea6ab347749575ebe172',
);
const lock = read(lockFile);
const locked = (name) => lock.packages['node_modules/' + name];

function checkHost() {
  assert.ok(
    platforms.includes(lane) && destination,
    'Supply lane and new report directory',
  );
  assert.equal(
    process.platform + '-' + process.arch,
    lane.split('-').slice(0, 2).join('-'),
  );
  assert.equal(process.version, 'v24.24.0');
  assert.equal(process.versions.napi, '10');
  const glibc = process.report.getReport().header.glibcVersionRuntime;
  if (process.platform === 'darwin') {
    if (lane === 'darwin-x64')
      assert.notEqual(host('sysctl', '-in', 'sysctl.proc_translated'), '1');
    return { macOS: host('sw_vers', '-productVersion') };
  }
  if (lane === 'linux-arm64-gnu') {
    const os = readFileSync('/etc/os-release', 'utf8');
    assert.match(os, /^ID=debian$/m);
    assert.match(os, /^VERSION_ID="12"$/m);
    assert.equal(glibc, '2.36');
    return {
      debian: host('cat', '/etc/debian_version'),
      glibc,
      libc: host('dpkg-query', '-W', 'libc6'),
    };
  }
  if (lane === 'linux-x64-gnu') {
    assert.match(readFileSync('/etc/os-release', 'utf8'), /^ID=ubuntu$/m);
    assert.match(
      readFileSync('/etc/os-release', 'utf8'),
      /^VERSION_ID="24\.04"$/m,
    );
    assert.equal(glibc, '2.39');
    return { ubuntu: '24.04', glibc, libc: host('dpkg-query', '-W', 'libc6') };
  }
  assert.equal(glibc, undefined);
  const alpine = readFileSync('/etc/alpine-release', 'utf8').trim();
  assert.equal(alpine, '3.24.4');
  const musl = host('apk', 'list', '--installed', 'musl');
  assert.match(musl, /^musl-1\.2\.6-r\d+ /m);
  return { alpine, musl };
}

// Validate every registry location before npm sees the lock.
function checkLock() {
  const names = Object.keys(runs).map((short) => '@anarchitects/' + short);
  assert.deepEqual(Object.keys(lock.packages).sort(), [
    '',
    ...[...names, 'tslib', 'typescript'].map((name) => 'node_modules/' + name),
  ]);
  for (const name of [...names, 'tslib', 'typescript']) {
    const short = name.split('/').at(-1);
    const version =
      pin.packages[short]?.npmVersion ??
      (name === 'typescript' ? '6.0.3' : '2.9.1');
    const entry = locked(name);
    assert.equal(entry.version, version);
    assert.equal(
      entry.resolved,
      registry + '/' + name + '/-/' + short + '-' + version + '.tgz',
    );
    assert.ok(!entry.link);
  }
  assert.equal(
    locked(names[1]).dependencies[names[0]],
    locked(names[0]).version,
  );
}

async function verifyDownloads(dir, short) {
  const expected = pin.packages[short];
  const name = '@anarchitects/' + short;
  const { version, integrity, resolved } = locked(name);
  const entry = { name, version, integrity, sha256: expected.npm };
  let archive;
  const manifest = await verifyPublishedArtifact(
    short,
    { ...entry, artifactVersion: version },
    async (url, options) => {
      const response = await fetch(url, {
        ...options,
        signal: AbortSignal.timeout(30000),
      });
      if (url === resolved) archive = response.clone();
      return response;
    },
  );
  assert.equal(manifest.dist.tarball, resolved);
  const invocation = await verifyNpmProvenance(entry, controller);
  assert.equal(
    invocation,
    'https://github.com/anarchitects/anarchitecture-modeling/actions/runs/' +
      runs[short] +
      '/attempts/1',
  );
  // Keep the separately verified public download only for the example harness.
  const path = join(
    dir,
    short,
    'anarchitects-' + short + '-' + version + '.tgz',
  );
  mkdirSync(join(dir, short));
  writeFileSync(path, Buffer.from(await archive.arrayBuffer()));
  const packed = JSON.parse(host('tar', '-xzOf', path, 'package/package.json'));
  assert.equal(packed.version, version);
  assert.equal(packed.name, name);
  assert.deepEqual(packed.dependencies, locked(name).dependencies);
  assert.equal(packed.exports['.'].node.import, './native/index.mjs');
  return {
    packed,
    evidence: {
      npm: { ...entry, resolved, invocation, payloads: expected.payloads },
    },
  };
}

function inspect(app, short, manifest) {
  const dir = join(app, 'node_modules', manifest.name);
  assert.equal(realpathSync(dir), dir);
  const files = readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((f) => {
      assert.ok(!f.isSymbolicLink());
      return f.isFile();
    })
    .map((f) => ({ path: join(f.parentPath, f.name).slice(dir.length + 1) }));
  const declarations = files.filter((f) => f.path.startsWith('dist/'));
  assert.ok(
    declarations.length && declarations.every((f) => f.path.endsWith('.d.ts')),
  );
  const builders = {};
  const payloads = pin.packages[short].payloads;
  for (const platform of platforms) {
    const binary = short + '-' + platform + '.node';
    const sha256 = sha(readFileSync(join(dir, 'native', binary)));
    assert.equal(sha256, payloads[platform]);
    builders[platform] = { binary, sha256 };
  }
  assert.equal(
    sha(readFileSync(join(dir, 'wasm/backend_bg.wasm'))),
    payloads.wasm,
  );
  return {
    artifact: { manifest, manifestVersion: manifest.version, files },
    builders,
  };
}

const system = checkHost();
checkLock();
const output = resolve(destination);
mkdirSync(output, { recursive: true });
const npm = realpathSync(host('sh', '-c', 'command -v npm'));
const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'published-npm-')));
try {
  assert.ok(
    !scratch.startsWith(
      realpathSync(join(import.meta.dirname, '../../..')) + '/',
    ),
  );
  const bin = join(scratch, 'bin');
  mkdirSync(bin);
  symlinkSync(process.execPath, join(bin, 'node'));
  const env = {
    PATH: bin,
    HOME: scratch,
    TMPDIR: scratch,
    CI: 'true',
    npm_config_cache: join(scratch, 'cache'),
    npm_config_registry: registry,
    npm_config_ignore_scripts: 'true',
    npm_config_audit: 'false',
    npm_config_fund: 'false',
    npm_config_engine_strict: 'true',
    npm_config_update_notifier: 'false',
    npm_config_globalconfig: join(scratch, 'global.npmrc'),
  };
  const node = (cwd, ...args) =>
    execFileSync(process.execPath, args, {
      cwd,
      env,
      encoding: 'utf8',
      timeout: 180000,
    }).trim();
  const cli = node(scratch, npm, '--version');
  assert.equal(cli, '11.19.1');
  const downloads = {};
  for (const short of Object.keys(runs))
    downloads[short] = await verifyDownloads(scratch, short);
  const recovery = {
    scratch,
    node,
    npm,
    env,
    tslib: locked('tslib').version,
    pinFile,
    lane,
    output,
    native,
  };
  const install = (app, ...options) => {
    writeFileSync(
      join(app, 'package.json'),
      JSON.stringify({
        name: lock.name,
        private: true,
        type: 'module',
        ...lock.packages[''],
      }),
    );
    copyFileSync(lockFile, join(app, 'package-lock.json'));
    node(app, npm, 'ci', '--ignore-scripts', ...options);
    assert.deepEqual(
      readFileSync(join(app, 'package-lock.json')),
      readFileSync(lockFile),
    );
  };
  for (const stage of ['fresh', 'repeat']) {
    const app = join(scratch, stage);
    mkdirSync(app);
    const reader = stage === 'repeat' && saveReader({ ...recovery, app });
    install(app, '--omit=dev', ...(stage === 'repeat' ? ['--offline'] : []));
    assert.ok(!existsSync(join(app, 'node_modules/typescript')));
    const receipts = {};
    for (const [short, { packed }] of Object.entries(downloads))
      receipts[packed.name] = inspect(app, short, packed);
    write(join(app, 'pair.json'), receipts);
    copyFileSync(
      new URL('../../consumer/runtime.mjs', import.meta.url),
      join(app, 'runtime.mjs'),
    );
    copyFileSync(
      new URL('../../binding-candidates/installed.mjs', import.meta.url),
      join(app, 'installed.mjs'),
    );
    console.log(stage, node(app, 'runtime.mjs'));
    for (const mode of ['pair', 'unsupported', 'missing'])
      node(app, 'installed.mjs', lane, mode);
    if (stage === 'fresh') {
      if (lane === 'darwin-arm64')
        symlinkSync('/usr/bin/open', join(bin, 'open'));
      node(
        app,
        join(import.meta.dirname, '../binding-public-examples.mjs'),
        app,
        scratch,
        join(output, 'examples.json'),
        pinFile,
        lane === 'darwin-arm64' ? 'safari' : 'node',
      );
      if (lane === 'darwin-arm64') rmSync(join(bin, 'open'));
    } else {
      await recover({ ...recovery, app, reader });
    }
  }
  const types = join(scratch, 'types');
  mkdirSync(types);
  install(types, '--include=dev');
  const signatures = node(
    types,
    npm,
    'audit',
    'signatures',
    '--include-attestations',
  );
  assert.match(signatures, /^4 packages have verified registry signatures$/m);
  assert.match(signatures, /^2 packages have verified attestations$/m);
  for (const file of ['typecheck.mjs', 'types.mts', 'conceptual-logical.mts'])
    copyFileSync(
      new URL('../../consumer/' + file, import.meta.url),
      join(types, file),
    );
  copyFileSync(
    join(import.meta.dirname, 'bindings.mts'),
    join(types, 'bindings.mts'),
  );
  const modes = ['NodeNext', 'Node16'];
  for (const mode of modes)
    write(join(types, 'tsconfig.' + mode + '.json'), {
      compilerOptions: {
        target: 'ES2022',
        module: mode,
        moduleResolution: mode,
        strict: true,
        types: [],
        outDir: 'out-' + mode,
      },
      include: ['*.mts'],
    });
  console.log(node(types, 'typecheck.mjs'));
  const [a, b] = modes.map((mode) =>
    node(types, 'out-' + mode + '/conceptual-logical.mjs'),
  );
  assert.deepEqual(JSON.parse(a), JSON.parse(b));
  write(join(output, 'install.json'), {
    source: pin.source,
    controller,
    lane,
    system,
    kernel: host('uname', '-mrs'),
    node: process.version,
    napi: process.versions.napi,
    npm: cli,
    registry,
    lockSha256,
    registrySignatures: 4,
    attestations: 2,
    path: readdirSync(bin),
    ignoreScripts: true,
    offlineReinstall: true,
    loaderChecks: ['pair', 'unsupported', 'missing'],
    declarations: modes,
    typescript: locked('typescript').version,
    packages: Object.values(downloads).map((d) => d.evidence),
  });
  console.log('Verified published packages', lane, output);
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
