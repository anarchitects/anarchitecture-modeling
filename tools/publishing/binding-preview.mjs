import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { nativeTargets } from '../../bindings/node/loader.mjs';
import { checkManifest, digest } from '../boundaries/policy.mjs';

export function checkBindingManifest(manifest, name, coreVersion) {
  checkManifest(manifest, name, { packed: true, binding: true, coreVersion });
  assert.equal(manifest.main, './native/index.mjs');
  assert.equal(manifest.module, manifest.main);
  assert.equal(manifest.browser, './wasm/index.mjs');
  assert.equal(manifest.private, false);
}

// Adopt bytes from the same revision's verified multi-host producer.
export function copyBindingPreview(
  directory,
  output,
  name,
  version,
  coreVersion,
  source,
) {
  const read = (path) => JSON.parse(readFileSync(path));
  const pin = read(join(directory, 'pin.json'));
  assert.equal(pin.source, source);
  const receipt = read(join(directory, name, 'assembly.json'));
  assert.equal(receipt.assembly, 'ci');
  assert.equal(receipt.source, source);
  assert.equal(
    receipt.nativeRun,
    'https://github.com/anarchitects/anarchitecture-modeling/actions/runs/' +
      pin.run,
  );
  const artifact = receipt.artifact;
  assert.equal(artifact.file, 'anarchitects-' + name + '-' + version + '.tgz');
  assert.equal(pin.packages[name].npmVersion, version);
  const archive = join(directory, name, artifact.file);
  const bytes = readFileSync(archive);
  assert.equal(
    digest(bytes),
    pin.packages[name].npm,
    name + ': archive digest',
  );
  assert.equal(pin.packages[name].npm, artifact.sha256);
  assert.equal(
    'sha512-' + createHash('sha512').update(bytes).digest('base64'),
    artifact.integrity,
  );
  const manifest = JSON.parse(
    execFileSync('tar', ['-xOf', archive, 'package/package.json']),
  );
  assert.deepEqual(manifest, artifact.manifest);
  checkBindingManifest(manifest, name, coreVersion);
  assert.equal(manifest.version, version);
  assert.equal(artifact.artifactVersion, version);
  assert.equal(artifact.manifestVersion, version);
  const files = execFileSync('tar', ['-tf', archive], { encoding: 'utf8' })
    .trim()
    .split('\n')
    .sort();
  assert.deepEqual(
    files,
    artifact.files.map((f) => 'package/' + f.path).sort(),
  );
  assert.ok(
    files
      .filter((f) => f.startsWith('package/dist/'))
      .every((f) => f.endsWith('.d.ts')),
  );
  for (const entry of [
    manifest.main,
    manifest.browser,
    manifest.types,
    manifest.exports['./wasm'].types,
  ])
    assert.ok(
      files.includes('package/' + entry.slice(2)),
      name + ': missing ' + entry,
    );
  const hosts = [...Object.keys(nativeTargets), 'wasm'].sort();
  assert.deepEqual(
    Object.keys(pin.packages[name].payloads).sort(),
    hosts,
    name + ': binding payload set',
  );
  for (const host of hosts) {
    const file =
      host === 'wasm'
        ? 'wasm/backend_bg.wasm'
        : 'native/' + name + '-' + host + '.node';
    const payload = execFileSync('tar', ['-xOf', archive, 'package/' + file], {
      maxBuffer: 64 * 1024 * 1024,
    });
    assert.equal(digest(payload), pin.packages[name].payloads[host]);
  }
  writeFileSync(join(output, artifact.file), bytes, { flag: 'wx' });
  return artifact;
}
