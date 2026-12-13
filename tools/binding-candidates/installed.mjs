// Copied into the isolated application so all bare imports resolve there.
import assert from 'node:assert/strict';
import { readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
const [platform, mode] = process.argv.slice(2);
const receipts = JSON.parse(readFileSync('pair.json'));
const cores = '@anarchitects/modeling-core';
const metamodel = '@anarchitects/modeling-metamodel';
if (mode === 'unsupported')
  Object.defineProperty(process, 'arch', { value: 'unsupported-proof' });
for (const name of mode === 'core' ? [cores] : [cores, metamodel]) {
  const pkg = JSON.parse(
    readFileSync(fileURLToPath(import.meta.resolve(name + '/package.json'))),
  );
  assert.equal(pkg.name, name);
  const local = join(realpathSync('.'), 'node_modules', name);
  assert.equal(
    realpathSync(fileURLToPath(import.meta.resolve(name))),
    join(local, 'dist/index.js'),
  );
  const root = await import(name);
  if (mode === 'unsupported') {
    await assert.rejects(
      import(name + '/native'),
      /Unsupported modeling addon target/,
    );
    continue;
  }
  const receipt = receipts[name];
  assert.deepEqual(pkg, receipt.artifact.manifest);
  for (const entry of ['native', 'wasm']) {
    assert.equal(
      realpathSync(fileURLToPath(import.meta.resolve(name + '/' + entry))),
      join(local, entry, 'index.mjs'),
    );
    await assert.rejects(import(name + '/' + entry + '/index.mjs'), {
      code: 'ERR_PACKAGE_PATH_NOT_EXPORTED',
    });
  }
  await assert.rejects(import(name + '/dist/index.js'), {
    code: 'ERR_PACKAGE_PATH_NOT_EXPORTED',
  });
  const api = await import(name + '/native');
  assert.deepEqual(Object.keys(api), Object.keys(root));
  const binary = join(local, 'native', receipt.builders[platform].binary);
  assert.equal(
    createHash('sha256').update(readFileSync(binary)).digest('hex'),
    receipt.builders[platform].sha256,
  );
  const loaded =
    process.platform === 'linux'
      ? readFileSync('/proc/self/maps', 'utf8')
          .split('\n')
          .some((line) => line.endsWith(' ' + binary))
      : process.report.getReport().sharedObjects.includes(binary);
  assert.ok(loaded, 'Expected installed addon to load: ' + binary);
  if (name === cores) {
    const profile = { id: 'proof', version: '1' };
    const model = api.createModel('id', 'example', profile);
    assert.deepEqual(model, root.createModel('id', 'example', profile));
    assert.deepEqual(api.validateModelStructure(model), {
      valid: true,
      diagnostics: [],
    });
  } else {
    const pack = { id: 'p', version: '1', contractVersion: '1', extra: true };
    assert.deepEqual(api.packReference(pack), root.packReference(pack));
    const cp = {};
    const session = api.openDocumentSession(cp);
    assert.equal(session.checkpoint, cp);
    assert.deepEqual(session, root.openDocumentSession(cp));
    assert.equal(
      pkg.dependencies[cores],
      receipts[cores].artifact.manifestVersion,
    );
  }
}
