// Run in the unprivileged producer after all five native receipts agree.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { digest } from '../boundaries/policy.mjs';
import { createPublishWorkspace } from '../publishing/nx-publish.mjs';
import {
  workbenchFirst,
  workbenchUnits,
  checkWorkbenchLedger,
} from '../publishing/workbench-first.mjs';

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
for (const unit of workbenchUnits) {
  const output = execFileSync(
    process.execPath,
    ['tools/release/workbench-first.mjs', 'prepared', unit.project],
    { encoding: 'utf8' },
  );
  const data = JSON.parse(output.trim().split('\n').at(-1));
  assert.equal(unit.tag, data.tag);
  Object.assign(projectsVersionData, data.projectsVersionData);
}
const archives = [
  { ...workbenchUnits[0], sha256: proof.rust.sha256 },
  {
    ...workbenchUnits[1],
    sha256: proof.sha256,
    integrity: proof.integrity,
    payloads: JSON.parse(read('payloads.json')),
  },
];
const ledger = {
  operation: workbenchFirst,
  sourceSha,
  producerRun,
  projectsVersionData,
  archives,
};
checkWorkbenchLedger(ledger, { producerRun });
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
    { 'modeling-workbench': [] },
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
