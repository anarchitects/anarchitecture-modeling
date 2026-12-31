import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { hostTarget } from '../../bindings/node/loader.mjs';
import { digest, filesWithoutLinks } from '../boundaries/policy.mjs';

export const workspaceEntry = "export * from './native/index.mjs';\n";

export function workspaceGlue(name) {
  const capability = name.slice('modeling-'.length);
  const glue = {
    'loader.mjs': 'bindings/node/loader.mjs',
    'index.mjs': 'bindings/portable/js/' + capability + '/entry.mjs',
  };
  if (capability === 'metamodel')
    for (const file of ['arguments.mjs', 'codec-input.mjs', 'results.mjs'])
      glue[file] = 'bindings/portable/js/metamodel/' + file;
  return glue;
}

export function checkWorkspaceRuntime(directory, name) {
  const built = join('dist/node-bindings', name);
  const target = hostTarget();
  const receipt = JSON.parse(
    readFileSync(join(built, 'build-' + target + '.json')),
  );
  const binary = name + '-' + target + '.node';
  assert.equal(receipt.binary, binary);
  const glue = workspaceGlue(name);
  const hashes = {
    'index.js': digest(workspaceEntry),
    ['native/' + binary]: receipt.sha256,
  };
  for (const [file, source] of Object.entries(glue)) {
    hashes['native/' + file] = digest(readFileSync(source));
    assert.equal(receipt.glue[file], hashes['native/' + file], file);
  }
  const runtime = filesWithoutLinks(directory)
    .map((file) => relative(directory, file))
    .filter((file) => !file.endsWith('.d.ts'));
  assert.deepEqual(
    runtime.sort(),
    Object.keys(hashes).sort(),
    name + ': workspace runtime inventory',
  );
  for (const file of runtime)
    assert.equal(
      digest(readFileSync(join(directory, file))),
      hashes[file],
      file,
    );
  return runtime;
}
