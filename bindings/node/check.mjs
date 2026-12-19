import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { hostTarget, selectTarget } from './loader.mjs';

const expected = process.argv[2] ?? hostTarget();
assert.equal(hostTarget(), expected);
if (process.env.CI) assert.equal(process.versions.node, '24.24.0');
const gnu = '/usr/lib/x86_64-linux-gnu/ld-linux-x86-64.so.2\n';
const musl = '/lib/libc.musl-x86_64.so.1\n';
assert.equal(selectTarget('linux', 'x64', '10', gnu), 'linux-x64-gnu');
assert.equal(selectTarget('linux', 'x64', '10', musl), 'linux-x64-musl');
for (const maps of ['', gnu + musl]) {
  assert.throws(
    () => selectTarget('linux', 'x64', '10', maps),
    /linux-x64-unknown/,
  );
}
const armGnu = '/usr/lib/aarch64-linux-gnu/ld-linux-aarch64.so.1\n';
const armMusl = '/lib/ld-musl-aarch64.so.1\n';
assert.equal(selectTarget('linux', 'arm64', '10', armGnu), 'linux-arm64-gnu');
assert.equal(selectTarget('darwin', 'x64', '10', ''), 'darwin-x64');
for (const maps of ['', gnu, musl, armGnu + armMusl, armGnu.trim() + '.bak']) {
  assert.throws(
    () => selectTarget('linux', 'arm64', '10', maps),
    /linux-arm64-unknown/,
  );
}
for (const maps of [armMusl, '/lib/libc.musl-aarch64.so.1']) {
  assert.throws(
    () => selectTarget('linux', 'arm64', '10', maps),
    /linux-arm64-musl/,
  );
}
assert.throws(
  () => selectTarget('linux', 'x64', '10', armGnu),
  /linux-x64-unknown/,
);
assert.throws(() => selectTarget('linux', 'arm64', '9', armGnu), /Node-API 9/);
assert.throws(() => selectTarget('darwin', 'arm64', '9', ''), /Node-API 9/);
assert.throws(() => selectTarget('win32', 'x64', '10', ''), /win32-x64/);

const runner = [
  'tools/conformance/typescript.mjs',
  'native',
  'dist/node-bindings',
];
const baseline = spawnSync(process.execPath, runner, { encoding: 'utf8' });
assert.equal(baseline.status, 0, baseline.stderr);
assert.match(baseline.stdout, /47 passed/);
const control = spawnSync(process.execPath, [...runner, '--negative-control'], {
  encoding: 'utf8',
});
assert.equal(control.status, 1, control.stderr);
assert.match(
  control.stderr,
  /wrong-expectation\.json \/ deliberately-wrong-identity/,
);
console.log(baseline.stdout.trim(), 'Negative control detected.', expected);

const { fixtureInputs } = await import(
  '../../tools/conformance/typescript.mjs'
);
const core = await import('../../dist/node-bindings/modeling-core/index.mjs');
const meta = await import(
  '../../dist/node-bindings/modeling-metamodel/index.mjs'
);
const data = fixtureInputs();
const pin = { id: 'x', version: '1', contractVersion: '1.2' };
const pack = { ...pin, extra: [] };
assert.deepEqual(meta.packReference(pack), pin);
const resolved = meta.resolveModelingPack([pack], pin);
assert.notEqual(resolved, pack);
assert.equal(resolved.extra, pack.extra);
for (const packs of [[], [pack, pack]]) {
  assert.throws(() => meta.resolveModelingPack(packs, pin), {
    name: 'Error',
    message: `Expected one modeling pack for x@1; found ${packs.length}.`,
  });
}
const extension = { id: 'test', version: '1' };
const envelope = {
  pack: pin,
  extension,
  get payload() {
    throw new Error('opaque payload read');
  },
};
const support = meta.inspectExtensionSupport(envelope, {
  packs: [
    { ...pin, extensions: [extension] },
    {
      ...pin,
      id: 'unrelated',
      get extensions() {
        throw new Error('unrelated pack read');
      },
    },
  ],
});
assert.equal(support.envelope, envelope);
assert.equal(support.status, 'supported');
const parts = ['a', '\ud800', '☃', '\n', '"'];
assert.equal(
  meta.generatedMemberIdentity(...parts),
  'generated:' + JSON.stringify(parts),
);
assert.equal(core.createElementId(parts[1]), parts[1]);
const { checkpoint, context } = data;
const history = meta.openDocumentSession(checkpoint);
assert.equal(history.checkpoint, checkpoint);
assert.deepEqual(meta.historyDiagnostics(history), []);
assert.equal(
  meta.historyDiagnostics({
    ...history,
    history: { undo: ['missing'], redo: [] },
  })[0].code,
  'history.invalid-stack',
);
assert.deepEqual(
  meta.reviewDeletion(
    checkpoint.snapshot,
    [],
    [{ operationIndex: -1, dependents: [] }],
  ),
  [
    {
      index: -1,
      message: 'Attach a deletion review only to an actual removal operation.',
    },
  ],
);
const encoded = meta.encodeDocument(checkpoint, context);
assert.equal(encoded.status, 'encoded');
const padded = new Uint8Array(encoded.bytes.length + 7);
padded.set(encoded.bytes, 3);
const view = padded.subarray(3, -4);
for (const [source, status] of [
  [view, 'decoded'],
  [view.subarray(1), 'not-decoded'],
]) {
  const result = meta.decodeDocument(source, context);
  assert.equal(result.status, status);
  assert.equal(result.source, source);
  if (status === 'decoded')
    assert.equal(Object.getPrototypeOf(result.checkpoint), null);
}
assert.deepEqual(view, encoded.bytes);
for (const value of [-0, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
  const rejected = meta.encodeDocument(
    { ...checkpoint, extra: value },
    context,
  );
  assert.equal(rejected.diagnostics[0].code, 'codec.number');
}
const { loadBackend } = await import('./loader.mjs');
assert.throws(
  () => loadBackend('missing-modeling-proof'),
  (error) =>
    error.message.includes(expected) &&
    error.cause?.code === 'MODULE_NOT_FOUND',
);
console.log('Helper, loader, history, numeric and byte-view checks passed.');
