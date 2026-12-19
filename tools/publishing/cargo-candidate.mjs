// Unprivileged branded Cargo producer. Binding proofs are separate CI artifacts.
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
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { digest } from '../boundaries/policy.mjs';
import {
  cargoFirst,
  cargoNext,
  cargoNames,
  cargoUnits,
  checkCargoLedger,
} from './cargo-first.mjs';
import { inspectCargoName } from './registry-readiness.mjs';
import { cargoHistoryRows } from './cargo-next.mjs';
import { verifyPublishedCrate } from './cargo-readback.mjs';

export async function retainCargo(
  cargo,
  versionFile,
  output,
  sourceSha,
  producerRun,
  request = fetch,
) {
  assert.equal(
    execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    sourceSha,
  );
  assert.ok(Number.isSafeInteger(producerRun) && producerRun > 0);
  const native = JSON.parse(readFileSync(join(cargo, 'evidence.json')));
  const nx = JSON.parse(readFileSync(versionFile));
  assert.equal(native.sourceRevision, sourceSha);
  assert.equal(native.registry, 'https://crates.io');
  assert.equal(native.workspaceLockSha256, digest(readFileSync('Cargo.lock')));
  assert.equal(
    native.packagingScriptSha256,
    digest(readFileSync('tools/cargo/stage-candidates.py')),
  );
  assert.deepEqual(Object.keys(native.packages).sort(), cargoNames);
  assert.equal(nx.source, sourceSha);
  const next = nx.mode === 'prepared-next';
  if (!next) assert.equal(nx.mode, 'prepared-first');
  assert.equal(nx.patch, '');
  assert.deepEqual(
    nx.distributions.map(({ name, project, tagPrefix }) => ({
      name,
      project,
      tagPrefix,
    })),
    cargoUnits,
  );
  assert.deepEqual(
    [...nx.tags].sort(),
    cargoUnits
      .flatMap(({ project, tagPrefix }) => {
        const { newVersion } = nx.projectsVersionData[project];
        return newVersion ? [tagPrefix + newVersion] : [];
      })
      .sort(),
  );
  const ledger = {
    operation: next ? cargoNext : cargoFirst,
    sourceSha,
    producerRun,
    projectsVersionData: nx.projectsVersionData,
    archives: [],
    evidence: {},
    registryCheckedAt: new Date().toISOString(),
  };
  const directory = resolve(output);
  assert.ok(!existsSync(directory), 'Use a fresh destination');
  mkdirSync(dirname(directory), { recursive: true });
  const stage = mkdtempSync(join(dirname(directory), '.cargo-'));
  try {
    mkdirSync(join(stage, 'evidence'));
    function retain(file, name) {
      const key = 'evidence/' + name;
      copyFileSync(file, join(stage, key));
      ledger.evidence[key] = digest(readFileSync(join(stage, key)));
    }
    retain(versionFile, 'cargo-versions.json');
    retain(join(cargo, 'evidence.json'), 'cargo-build.json');
    retain(join(cargo, 'staging.patch'), 'cargo-staging.patch');
    retain(join(cargo, 'Cargo.lock'), 'Cargo.lock');
    assert.equal(
      ledger.evidence['evidence/Cargo.lock'],
      native.workspaceLockSha256,
    );
    for (const [i, { name, project, tagPrefix }] of cargoUnits.entries()) {
      const { version, sha256, readmeOutput } = native.packages[name];
      const history = next
        ? (await cargoHistoryRows(name, request)).map((row) => row.num)
        : [];
      assert.equal(nx.distributions[i].registry, 'crates.io');
      assert.equal(nx.distributions[i].sourceVersion, version);
      assert.ok(readmeOutput?.trim(), 'Missing packed README output');
      const file = name + '-' + version + '.crate';
      const entry = {
        registry: native.registry,
        name,
        project,
        version,
        tag: tagPrefix + version,
        channel: null,
        history,
        sha256,
        file,
      };
      ledger.archives.push(entry);
      const path = join(stage, file);
      copyFileSync(join(cargo, 'registry', file), path);
      assert.equal(digest(readFileSync(path)), sha256);
      const index = join(cargo, 'registry/index/an/ar', name);
      const row = JSON.parse(readFileSync(index));
      assert.deepEqual(
        [row.name, row.vers, row.cksum],
        [name, version, sha256],
      );
      retain(index, name + '-index.json');
      execFileSync(
        'python3',
        [
          '-I',
          fileURLToPath(
            new URL('./inspect-production-archive.py', import.meta.url),
          ),
          path,
        ],
        { input: JSON.stringify([entry, ledger.archives[0]]) },
      );
    }
    checkCargoLedger(ledger, ledger.operation);
    for (const entry of ledger.archives) {
      const { name, project } = entry;
      if (next) {
        if (!nx.projectsVersionData[project].newVersion)
          await verifyPublishedCrate(entry, request);
        continue;
      }
      const history = await inspectCargoName(name, request);
      assert.ok(
        history.every((row) => row.api === 404 && row.index === 404),
        'Expected unallocated crate: ' + name,
      );
    }
    writeFileSync(
      join(stage, 'ledger.json'),
      JSON.stringify(ledger, null, 2) + '\n',
    );
    renameSync(stage, directory);
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const [cargo, versionFile, output] = process.argv.slice(2);
  await retainCargo(
    cargo,
    versionFile,
    output,
    process.env.GITHUB_SHA,
    Number(process.env.GITHUB_RUN_ID),
  );
}
