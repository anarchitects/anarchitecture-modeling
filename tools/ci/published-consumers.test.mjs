import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { verifyRelease } from '../proofs/published/cargo.mjs';

const release = readFileSync(
  new URL('../../docs/proofs/published-242/ledger.json', import.meta.url),
);

test('Cargo rejects a substituted release ledger before contacting the registry', async () => {
  const changed = JSON.parse(release);
  changed.archives[0].sha256 = '0'.repeat(64);
  await assert.rejects(
    verifyRelease(JSON.stringify(changed), () =>
      assert.fail('unexpected request'),
    ),
    /#242 release ledger/,
  );
});

test('a missing branded crate fails without trying an unprefixed name', async () => {
  const urls = [];
  await assert.rejects(
    verifyRelease(release, async (url) => {
      urls.push(url);
      return new Response(null, { status: 404 });
    }),
    /Incomplete crates.io readback/,
  );
  assert.deepEqual(urls, [
    'https://index.crates.io/an/ar/anarchitects-modeling-core',
  ]);
});

test('the published index cannot substitute its own digest for the approved core', async () => {
  const [core] = JSON.parse(release).archives;
  await assert.rejects(
    verifyRelease(release, async () =>
      Response.json({
        name: core.name,
        vers: core.version,
        cksum: '0'.repeat(64),
        yanked: false,
        deps: [],
      }),
    ),
    /Index checksum differs/,
  );
});
