// Run in the unprivileged producer after all five native receipts agree.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { digest } from '../boundaries/policy.mjs';
import { createPublishWorkspace } from '../publishing/nx-publish.mjs';
import { workbenchUnits } from '../publishing/workbench-first.mjs';

import {
  workbenchNext,
  checkNextLedger,
  nextUnit,
} from '../publishing/workbench-next.mjs';
const directory = 'dist/workbench';
const read = (file) => readFileSync(join(directory, file));
const proof = JSON.parse(read('proof.json'));
const sourceSha = execFileSync('git', ['rev-parse', 'HEAD'], {
  encoding: 'utf8',
}).trim();
assert.equal(sourceSha, process.env.MODELING_SOURCE_REVISION);
const producerRun = Number(process.env.GITHUB_RUN_ID);
assert.ok(Number.isSafeInteger(producerRun) && producerRun > 0);
const projectsVersionData = {};
const units = [];
for (const unit of workbenchUnits) {
  const output = execFileSync(
    process.execPath,
    ['tools/release/workbench-next.mjs', 'prepared', unit.project],
    { encoding: 'utf8' },
  );
  const data = JSON.parse(output.trim().split('\n').at(-1));
  const next = nextUnit(
    unit,
    data.projectsVersionData[unit.project],
    data.history,
  );
  assert.equal(next.tag, data.tag);
  units.push(next);
  Object.assign(projectsVersionData, data.projectsVersionData);
}
const locked = JSON.parse(
  execFileSync('python3', [
    '-I',
    '-c',
    `
import json,tarfile,tomllib,sys
with tarfile.open(sys.argv[1]) as archive:
    locks = [m for m in archive if m.name.endswith('/Cargo.lock')]
    assert len(locks) == 1
    print(json.dumps(tomllib.loads(archive.extractfile(locks[0]).read().decode())['package']))
`,
    join(directory, proof.rust.file),
  ]),
).filter((p) => p.source);
const pins = (key) => Object.fromEntries(locked.map((p) => [p.name, p[key]]));
const archives = [
  {
    ...units[0],
    dependencies: pins('version'),
    checksums: pins('checksum'),
    sha256: proof.rust.sha256,
  },
  {
    ...units[1],
    sha256: proof.sha256,
    integrity: proof.integrity,
    payloads: JSON.parse(read('payloads.json')),
  },
];
const ledger = {
  operation: workbenchNext,
  sourceSha,
  producerRun,
  projectsVersionData,
  archives,
};
checkNextLedger(ledger, { producerRun });
for (const [i, file] of [proof.rust.file, proof.file].entries()) {
  const entry = archives[i];
  assert.equal(digest(read(file)), entry.sha256);
  const manifest = JSON.parse(
    execFileSync(
      'python3',
      [
        '-I',
        'tools/publishing/inspect-production-archive.py',
        join(directory, file),
      ],
      { input: JSON.stringify([entry, archives[0]]) },
    ),
  );
  if (i === 1) assert.deepEqual(manifest, proof.manifest);
}
const scratch = mkdtempSync(join(tmpdir(), 'workbench-repack-'));
try {
  createPublishWorkspace(
    directory,
    join(scratch, 'check'),
    { artifacts: { 'modeling-workbench': proof } },
    { 'modeling-workbench': units[1].history },
    ['modeling-workbench'],
  );
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
writeFileSync(
  join(directory, 'ledger.json'),
  JSON.stringify(ledger, null, 2) + '\n',
);
console.log('Verified Workbench ledger SHA-256', digest(read('ledger.json')));
