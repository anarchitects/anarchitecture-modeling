// Reuse this workflow's already downloaded, matching dependency archives.
// Run inside the target container (including musl) without registry access.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { hostTarget } from '../../bindings/node/loader.mjs';
import { race, scenarios } from './scenarios.mjs';

const read = (file) => JSON.parse(readFileSync(file));
function checked(dir, artifact) {
  const path = resolve(dir, artifact.file);
  assert.equal(
    createHash('sha256').update(readFileSync(path)).digest('hex'),
    artifact.sha256,
  );
  return path;
}
const cwd = mkdtempSync(join(tmpdir(), 'installed-workbench-'));
try {
  const lane = hostTarget();
  assert.equal(lane, process.env.LANE);
  const proof = read('dist/workbench/proof.json');
  assert.ok(proof.platforms.includes(lane));
  const inputs = ['modeling-core', 'modeling-metamodel'].map((name) => {
    const dir = 'dist/binding-candidates/' + name;
    return checked(dir, read(dir + '/assembly.json').artifact);
  });
  writeFileSync(join(cwd, 'package.json'), '{"private":true,"type":"module"}');
  execFileSync(
    'npm',
    [
      'install',
      '--offline',
      '--ignore-scripts',
      '--no-audit',
      '--no-fund',
      resolve('dist/binding-inputs/support/tslib-2.9.1.tgz'),
      ...inputs,
      checked('dist/workbench', proof),
    ],
    { cwd, stdio: 'inherit' },
  );
  writeFileSync(
    join(cwd, 'load.mjs'),
    "export * from '@anarchitects/modeling-workbench';",
  );
  const api = await import(pathToFileURL(join(cwd, 'load.mjs')));
  race(api.execute);
  console.log(
    lane,
    (await scenarios(api, api.execute)).length,
    'installed Workbench calls passed',
  );
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
