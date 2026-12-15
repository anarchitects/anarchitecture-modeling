import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { verifyPublishedLock } from '../conformance/published-reference.mjs';
import manifest from '../../fixtures/conformance/v1/manifest.json' with { type: 'json' };

// Establish the published installation before upgrading the same consumer.
export function savePublishedReader({
  app,
  scratch,
  directory,
  tslib,
  install,
  node,
  npm,
}) {
  const readers = manifest.references.registry;
  const archives = join(scratch, 'published');
  mkdirSync(archives);
  const files = Object.entries(readers).map(
    ([name, { version, integrity }]) => {
      const file = name.slice(1).replace('/', '-') + '-' + version + '.tgz';
      const bytes = readFileSync(join(directory, file));
      assert.equal(
        'sha512-' + createHash('sha512').update(bytes).digest('base64'),
        integrity,
        name,
      );
      const dest = join(archives, file);
      writeFileSync(dest, bytes);
      return dest;
    },
  );
  install(app, tslib, ...files);
  const pkg = join(app, 'package.json');
  const lock = join(app, 'package-lock.json');
  const savedManifest = readFileSync(pkg);
  const savedLock = readFileSync(lock);
  verifyPublishedLock(savedLock);
  // Keep the accepted reader installed while the consumer upgrades in place.
  const reference = join(scratch, 'reference');
  mkdirSync(reference);
  writeFileSync(join(reference, 'package.json'), savedManifest);
  writeFileSync(join(reference, 'package-lock.json'), savedLock);
  node([npm, 'ci', '--offline', '--ignore-scripts'], reference);
  node([
    npm,
    'uninstall',
    '--offline',
    '--ignore-scripts',
    ...Object.keys(readers),
  ]);

  function restore(result) {
    const producers = { [result.lane]: result.parity.envelopes };
    if (result.browser) producers.safari = result.browser.parity.envelopes;
    for (const [producer, envelopes] of Object.entries(producers))
      for (const [kind, hex] of Object.entries(envelopes))
        writeFileSync(
          join(app, producer + '-' + kind + '.json'),
          Buffer.from(hex, 'hex'),
        );
    writeFileSync(pkg, savedManifest);
    writeFileSync(lock, savedLock);
    node([npm, 'ci', '--offline', '--ignore-scripts']);
    assert.deepEqual(readFileSync(lock), savedLock);
    copyFileSync(
      new URL('./restored-reader.mjs', import.meta.url),
      join(app, 'restored-reader.mjs'),
    );
    return {
      readers,
      lockSha256: createHash('sha256').update(savedLock).digest('hex'),
      results: JSON.parse(
        node(['restored-reader.mjs', ...Object.keys(producers)]),
      ),
    };
  }
  return { reference, restore };
}
