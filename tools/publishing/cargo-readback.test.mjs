import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { verifyPublishedCrate } from './cargo-readback.mjs';

const bytes = Buffer.from('fixture archive');
const sha256 = createHash('sha256').update(bytes).digest('hex');
const name = 'modeling-metamodel';
const artifact = { name, version: '0.0.2', sha256, coreVersion: '0.0.1' };
const row = {
  name,
  vers: '0.0.2',
  cksum: sha256,
  yanked: false,
  deps: [
    {
      name: 'modeling-core',
      req: '=0.0.1',
      kind: 'normal',
      optional: false,
      target: null,
    },
  ],
};

function registry(entry, archive = bytes) {
  return async (url, options) => {
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers, undefined);
    assert.equal(options.method, undefined);
    if (url === 'https://index.crates.io/mo/de/' + name)
      return Response.json(entry);
    assert.equal(
      url,
      'https://static.crates.io/crates/modeling-metamodel/modeling-metamodel-0.0.2.crate',
    );
    return new Response(archive);
  };
}
test('crate recovery reads and hashes the approved coordinate and exact core requirement', async () => {
  assert.deepEqual(await verifyPublishedCrate(artifact, registry(row)), {
    registry: 'https://crates.io',
    ...artifact,
  });
  for (const entry of [
    { ...row, yanked: true },
    { ...row, cksum: '0'.repeat(64) },
    { ...row, deps: [{ ...row.deps[0], req: '^0.0.1' }] },
  ])
    await assert.rejects(verifyPublishedCrate(artifact, registry(entry)));
  await assert.rejects(
    verifyPublishedCrate(artifact, registry(row, Buffer.from('other'))),
    /digest differs/,
  );
  await assert.rejects(
    verifyPublishedCrate(
      artifact,
      async () => new Response(null, { status: 404 }),
    ),
    /Incomplete crates.io readback/,
  );
  await assert.rejects(
    verifyPublishedCrate({ ...artifact, name: 'elsewhere' }, registry(row)),
    /Unexpected crate/,
  );
});
