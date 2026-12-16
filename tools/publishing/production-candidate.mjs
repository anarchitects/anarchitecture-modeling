// Retain the first four production archives after their unprivileged builds.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { digest } from '../boundaries/policy.mjs';
import { inspectRegistryNames } from './registry-readiness.mjs';

const [cargo, npm, pair, receipts, versionFile, output] = process.argv.slice(2);
assert.ok(
  output,
  'Expected Cargo, npm, binding, Linux receipt, version and output paths',
);
const source = execFileSync('git', ['rev-parse', 'HEAD'], {
  encoding: 'utf8',
}).trim();
assert.equal(source, process.env.GITHUB_SHA);
const run = Number(process.env.GITHUB_RUN_ID);
assert.ok(Number.isSafeInteger(run) && run > 0);
const names = ['modeling-core', 'modeling-metamodel'];
const read = (file) => JSON.parse(readFileSync(file));
const native = read(join(cargo, 'evidence.json'));
const released = read(versionFile);
const js = read(join(npm, 'candidate.json'));
const repack = read(join(npm, 'nx-publication-check.json'));
const pin = read(join(pair, 'pin.json'));
for (const sha of [
  native.sourceRevision,
  released.source,
  js.sourceSha,
  repack.sourceSha,
  pin.source,
])
  assert.equal(sha, source, 'Mixed source revisions');
assert.equal(native.registry, 'https://crates.io');
assert.equal(native.workspaceLockSha256, digest(readFileSync('Cargo.lock')));
assert.equal(released.mode, 'prepared-first');
assert.equal(released.patch, '');
assert.equal(js.mode, 'next');
assert.equal(js.licenseStatus, 'accepted');
assert.equal(js.toolchain.node, 'v24.24.0');
assert.equal(js.toolchain.npm, '11.19.1');
assert.equal(repack.npm, js.toolchain.npm);
assert.equal(repack.result, 'exact-repack-verified');
assert.equal(pin.run, run);
assert.deepEqual(Object.keys(js.artifacts).sort(), names);
assert.deepEqual(Object.keys(native.packages).sort(), names);
const projectsVersionData = {
  ...released.projectsVersionData,
  ...js.projectsVersionData,
};
const ledger = {
  sourceSha: source,
  producerRun: run,
  projectsVersionData,
  archives: [],
  evidence: {},
  registryCheckedAt: new Date().toISOString(),
};
const directory = resolve(output);
assert.ok(!existsSync(directory), 'Use a fresh destination');
mkdirSync(dirname(directory), { recursive: true });
const stage = mkdtempSync(join(dirname(directory), '.production-'));
try {
  const evidence = join(stage, 'evidence');
  mkdirSync(evidence);
  function retain(file, name) {
    copyFileSync(file, join(evidence, name));
    ledger.evidence['evidence/' + name] = digest(
      readFileSync(join(evidence, name)),
    );
  }
  retain(versionFile, 'cargo-versions.json');
  retain(join(cargo, 'evidence.json'), 'cargo-build.json');
  retain(join(cargo, 'staging.patch'), 'cargo-staging.patch');
  retain(join(npm, 'candidate.json'), 'npm-build.json');
  retain(join(npm, 'nx-publication-check.json'), 'npm-repack.json');
  // The binding CI pin includes rehearsal Cargo digests. Generate the production
  // pin using the same npm bytes and the crates.io-targeted archives.
  const productionPin = join(evidence, 'pin.json');
  execFileSync(process.execPath, [
    'tools/binding-parity/pin-candidate.mjs',
    source,
    pair,
    productionPin,
    join(cargo, 'evidence.json'),
  ]);
  ledger.evidence['evidence/pin.json'] = digest(readFileSync(productionPin));
  const packages = read(productionPin).packages;
  const npmEntries = [];
  for (const name of names) {
    const { cargo: history, npm: published } = await inspectRegistryNames(name);
    assert.ok(
      history.every((record) => record.api === 404 && record.index === 404),
      'Expected unallocated crate',
    );
    const rust = native.packages[name];
    const artifact = js.artifacts[name];
    const version = artifact.artifactVersion;
    assert.equal(rust.version, '0.0.1');
    assert.equal(rust.version, projectsVersionData[name + '-rust'].newVersion);
    assert.equal(version, projectsVersionData[name].newVersion);
    assert.equal(
      published.tags.latest,
      projectsVersionData[name].currentVersion,
    );
    assert.ok(!published.versions.includes(version));
    assert.equal(repack.artifacts[name], artifact.sha256);
    assert.equal(packages[name].npm, artifact.sha256);
    assert.equal(packages[name].cargo, rust.sha256);
    const crate = name + '-' + rust.version + '.crate';
    copyFileSync(join(cargo, 'registry', crate), join(stage, crate));
    retain(join(cargo, 'registry/index/mo/de', name), name + '-index.json');
    retain(join(pair, name, 'assembly.json'), name + '-assembly.json');
    assert.equal(
      artifact.file,
      'anarchitects-' + name + '-' + version + '.tgz',
    );
    copyFileSync(join(npm, artifact.file), join(stage, artifact.file));
    const payloads = {};
    for (const [platform, hash] of Object.entries(packages[name].payloads))
      payloads[
        platform === 'wasm'
          ? 'wasm/backend_bg.wasm'
          : 'native/' + name + '-' + platform + '.node'
      ] = hash;
    ledger.archives.push({
      registry: native.registry,
      name,
      version: rust.version,
      channel: null,
      history: [],
      sha256: rust.sha256,
      file: crate,
    });
    npmEntries.push({
      registry: 'https://registry.npmjs.org',
      name: published.name,
      version,
      channel: 'latest',
      history: published.versions.sort(),
      priorDistTags: published.tags,
      sha256: artifact.sha256,
      integrity: artifact.integrity,
      semanticCrates: packages[name].semanticCrates,
      payloads,
      file: artifact.file,
    });
  }
  ledger.archives.push(...npmEntries);
  const inspector = fileURLToPath(
    new URL('./inspect-production-archive.py', import.meta.url),
  );
  for (const entry of ledger.archives) {
    const file = join(stage, entry.file);
    assert.equal(digest(readFileSync(file)), entry.sha256, basename(file));
    execFileSync('python3', ['-I', inspector, file], {
      input: JSON.stringify([
        entry,
        entry.channel ? npmEntries[0] : ledger.archives[0],
      ]),
    });
  }
  const hashes = Object.fromEntries(npmEntries.map((e) => [e.name, e.sha256]));
  for (const lane of ['linux-x64-gnu', 'linux-x64-musl']) {
    const install = read(join(receipts, lane + '.json'));
    const rollback = read(join(receipts, lane + '-rollback.json'));
    assert.equal(install.source, source);
    assert.equal(
      install.nativeRun,
      'https://github.com/anarchitects/anarchitecture-modeling/actions/runs/' +
        run,
    );
    assert.equal(install.lane, lane);
    assert.equal(install.lockedReinstall, true);
    assert.deepEqual(install.archives, hashes);
    assert.deepEqual(install.publicExamples.archives, hashes);
    assert.equal(rollback.source, source);
    assert.ok(rollback.results.length > 0);
    for (const result of rollback.results) {
      assert.equal(result.producer, lane);
      const encoded = install.parity.envelopes[result.envelope];
      assert.equal(result.sha256, digest(Buffer.from(encoded, 'hex')));
    }
    for (const file of [lane + '.json', lane + '-rollback.json'])
      retain(join(receipts, file), file);
  }
  writeFileSync(
    join(stage, 'ledger.json'),
    JSON.stringify(ledger, null, 2) + '\n',
  );
  renameSync(stage, directory);
} finally {
  rmSync(stage, { recursive: true, force: true });
}
console.log('Retained four verified archives at', directory);
