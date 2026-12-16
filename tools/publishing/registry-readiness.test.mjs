import assert from 'node:assert/strict';
import test from 'node:test';
import { inspectRegistryNames } from './registry-readiness.mjs';

const name = '@anarchitects/modeling-core';
const npm = {
  name,
  'dist-tags': { latest: '0.0.4' },
  maintainers: [{ name: 'fixture' }],
  versions: {
    '0.0.4': {
      name,
      version: '0.0.4',
      license: 'Apache-2.0',
      dist: { integrity: 'fixture' },
    },
  },
};
test('records both Cargo spellings and the existing npm history without forwarding credentials', async () => {
  const result = await inspectRegistryNames(
    'modeling-core',
    async (url, opts) => {
      assert.equal(opts.redirect, 'error');
      assert.deepEqual(Object.keys(opts.headers), ['User-Agent']);
      if (url.startsWith('https://registry.npmjs.org/'))
        return Response.json(npm);
      if (url.endsWith('crates/modeling_core'))
        return Response.json({ crate: { name: 'modeling_core' } });
      return new Response(null, { status: 404 });
    },
  );
  assert.equal(result.cargo[1].listedName, 'modeling_core');
  assert.equal(result.cargo[0].api, 404);
  assert.deepEqual(result.npm.versions, ['0.0.4']);
});
test('refuses registry errors, an unknown identity and missing npm history', async () => {
  await assert.rejects(
    inspectRegistryNames(
      'modeling-core',
      async () => new Response(null, { status: 429 }),
    ),
    /Registry lookup failed/,
  );
  await assert.rejects(inspectRegistryNames('other'), /Unknown Modeling/);
  await assert.rejects(
    inspectRegistryNames(
      'modeling-core',
      async () => new Response(null, { status: 404 }),
    ),
    /Existing npm identity/,
  );
});

test('never treats an API denial as an unallocated crate', async () => {
  await assert.rejects(
    inspectRegistryNames(
      'modeling-core',
      async () => new Response(null, { status: 403 }),
    ),
    /Registry lookup failed: 403/,
  );
});
