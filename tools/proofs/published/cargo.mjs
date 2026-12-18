// Verify the #242 release independently of the #209 npm and archive proofs.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import baseline from '../../../docs/proofs/published-209/rust.json' with { type: 'json' };
import inputs from '../../../fixtures/conformance/v1/inputs.json' with { type: 'json' };
import { checkCargoLedger } from '../../publishing/cargo-first.mjs';
import { verifyPublishedCrate } from '../../publishing/cargo-readback.mjs';

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const ledgerUrl = new URL(
  '../../../docs/proofs/published-242/ledger.json',
  import.meta.url,
);

export async function verifyRelease(bytes, request = fetch) {
  const ledgerSha256 = sha(bytes);
  assert.equal(
    ledgerSha256,
    '3a66ff3a784a942dc2899032e17a4e071819df39c5217df3524f628b3d3ba718',
    '#242 release ledger',
  );
  const ledger = JSON.parse(bytes);
  checkCargoLedger(ledger);
  const [core, meta] = ledger.archives;
  const archives = [
    await verifyPublishedCrate(core, request),
    await verifyPublishedCrate({ ...meta, coreVersion: core.version }, request),
  ];
  return {
    source: ledger.sourceSha,
    producerRun: ledger.producerRun,
    ledgerSha256,
    archives,
  };
}

function install(archives) {
  const cwd = mkdtempSync(join(tmpdir(), 'branded-consumer-'));
  const home = join(cwd, 'cargo');
  const { PATH, DEVELOPER_DIR, RUSTUP_HOME } = process.env;
  const cargo = (...args) =>
    execFileSync('cargo', args, {
      cwd,
      env: {
        PATH,
        DEVELOPER_DIR,
        HOME: cwd,
        CARGO_HOME: home,
        RUSTUP_HOME: RUSTUP_HOME || join(homedir(), '.rustup'),
        RUSTUP_TOOLCHAIN: '1.100.1',
      },
      encoding: 'utf8',
      timeout: 180000,
    }).trim();
  try {
    const version = cargo('-V');
    assert.match(version, /^cargo 1\.100\.1 /);
    const deps = archives.map(
      ({ name, version }) =>
        `${name.slice('anarchitects-'.length)} = { package = "${name}", version = "=${version}" }`,
    );
    writeFileSync(
      join(cwd, 'Cargo.toml'),
      '[package]\nname = "registry-consumer"\nversion = "0.1.0"\nedition = "2024"\n[dependencies]\n' +
        deps.join('\n') +
        '\n',
    );
    mkdirSync(join(cwd, 'src'));
    copyFileSync(
      new URL('../native-consumer/main.rs', import.meta.url),
      join(cwd, 'src/main.rs'),
    );
    writeFileSync(
      join(cwd, 'empty.json'),
      Buffer.from(new Map(inputs).get('emptyEnvelopeHex'), 'hex'),
    );
    cargo('generate-lockfile');
    const lock = join(cwd, 'Cargo.lock');
    const lockSha256 = sha(readFileSync(lock));
    // Pin Cargo's entire resolved graph (including both archive checksums)
    // before compiling anything, independently of the direct registry reads.
    assert.equal(
      lockSha256,
      '1b8e303ce21f4f1143b9549d57ff538a8d85aa965fa65b585d77c763f690138a',
      'branded consumer lock',
    );
    cargo('fetch', '--locked');
    const output = cargo('run', '--frozen');
    assert.equal(sha(readFileSync(lock)), lockSha256);
    const checkpoints = Object.fromEntries(
      ['small.json', 'large.json'].map((file) => [
        file,
        sha(readFileSync(join(cwd, file))),
      ]),
    );
    assert.deepEqual(checkpoints, baseline.checkpoints);
    return { cargo: version, lockSha256, output, checkpoints };
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const [destination] = process.argv.slice(2);
  assert.ok(destination, 'Supply a new Cargo report path');
  const release = await verifyRelease(readFileSync(ledgerUrl));
  const report = { ...release, ...install(release.archives) };
  writeFileSync(destination, JSON.stringify(report, null, 2) + '\n', {
    flag: 'wx',
  });
  console.log('Verified branded Cargo release', report.source, report.output);
}
