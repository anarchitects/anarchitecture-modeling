// Run the same consumer calls against the addon and a selected ESM package pair.
import assert from 'node:assert/strict';
import { readFileSync, realpathSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { publishedReference } from '../../tools/conformance/published-reference.mjs';
import {
  fixtureInputs,
  referenceEntries,
} from '../../tools/conformance/typescript.mjs';
import * as core from '../../dist/node-bindings/modeling-core/index.mjs';
import * as meta from '../../dist/node-bindings/modeling-metamodel/index.mjs';

using published = process.argv[2] ? null : publishedReference();
const directory = process.argv[2] && realpathSync(process.argv[2]);
const kind =
  directory && basename(directory) === 'packages' ? 'source' : 'registry';
const root =
  published?.root ?? resolve(directory, kind === 'source' ? '..' : '../..');
if (directory)
  assert.equal(
    directory,
    kind === 'source'
      ? join(root, 'packages')
      : join(root, 'node_modules/@anarchitects'),
  );
const { core: refCore, meta: refMeta } = await referenceEntries(kind, root);
for (const [actual, reference] of [
  [core, refCore],
  [meta, refMeta],
]) {
  const expected = new Set(Object.keys(reference));
  if (actual === meta) expected.add('validateNotationRegistry');
  assert.deepEqual(Object.keys(actual), [...expected].sort());
  for (const [name, value] of Object.entries(reference))
    if (typeof value !== 'function')
      assert.deepEqual(actual[name], value, name);
}
function exercise(m) {
  const d = fixtureInputs();
  const cp = d.checkpoint;
  const session = m.openDocumentSession(cp);
  const prepared = m.prepareSessionCommand(session, d.command, d.context);
  assert.equal(prepared.status, 'prepared');
  const replay = m.prepareSessionCommand(
    prepared.candidate,
    d.command,
    d.context,
  );
  assert.equal(replay.status, 'replayed');
  const encoded = m.encodeDocument(prepared.candidate.checkpoint, d.context);
  const decoded = m.decodeDocument(encoded.bytes, d.context);
  assert.equal(decoded.source, encoded.bytes);
  const comparison = m.compareDocumentSnapshots({
    contractVersion: '1',
    scope: 'semantic-model',
    before: d.comparison,
    after: d.comparison,
  });
  return [
    prepared,
    replay,
    encoded,
    decoded,
    comparison,
    m.historyDiagnostics({
      ...session,
      history: { undo: ['missing'], redo: [] },
    }),
    m.reviewDeletion(cp.snapshot, [], [{ operationIndex: -1, dependents: [] }]),
    m.packReference(d.pack),
    m.resolveModelingPack([d.pack], d.pin),
  ];
}
assert.deepEqual(exercise(meta), exercise(refMeta));
// A reversal's preview and its durable receipt must preserve observable key
// order, including when redo follows the inverse written by an earlier undo.
function reversalBytes(m) {
  const { checkpoint, command, context } = fixtureInputs();
  let { candidate } = m.prepareSessionCommand(
    m.openDocumentSession(checkpoint),
    command,
    context,
  );
  const bytes = [];
  for (const kind of ['undo', 'redo']) {
    const preview = m.inspectDocumentReversal(candidate, kind, command.id);
    assert.equal(preview.status, 'ready');
    bytes.push(JSON.stringify(preview.execution));
    const reversal = {
      kind,
      id: kind,
      transactionId: command.id,
      actor: command.actor,
      source: command.source,
      modelId: command.modelId,
      expectedRevision: candidate.checkpoint.snapshot.model.revision,
      nextRevision: kind,
    };
    const result = m.prepareSessionCommand(candidate, reversal, context);
    assert.equal(result.status, 'prepared');
    candidate = result.candidate;
    const encoded = m.encodeDocument(candidate.checkpoint, context);
    assert.equal(encoded.status, 'encoded');
    bytes.push(encoded.bytes);
  }
  return bytes;
}
assert.deepEqual(reversalBytes(meta), reversalBytes(refMeta));
console.log(
  'Public exports, constants, prototypes, helper results and receipt/codec round trip match ' +
    root,
);

const model = fixtureInputs().model;
const cycle = { kind: 'list', items: [] };
cycle.items.push(cycle);
const bad = {
  ...model,
  id: ' ',
  revision: '',
  elements: model.elements.map((e) => ({
    ...e,
    id: '',
    properties: { cycle, invalid: { kind: 'scalar', value: Infinity } },
  })),
};
assert.deepEqual(
  core.validateModelStructure(bad),
  refCore.validateModelStructure(bad),
);
const special = JSON.parse('{"__proto__":{"marker":1}}');
function receipt(m) {
  const d = fixtureInputs();
  const result = m.prepareSessionCommand(
    m.openDocumentSession(d.checkpoint),
    { ...d.command, extra: special },
    d.context,
  );
  assert.equal(result.status, 'prepared');
  return result.command.extra;
}
assert.deepEqual(receipt(meta), receipt(refMeta));

// Existing wider proof captures are newline-delimited public calls. They include
// rejected commands and refusal byte views as well as successful results.
function returned(api, name, args) {
  try {
    return { value: api[name](...args) };
  } catch (error) {
    return { error: { name: error.name, message: error.message } };
  }
}
let count = 0;
for (const file of process.argv.slice(3)) {
  for (const [index, line] of readFileSync(file, 'utf8')
    .trimEnd()
    .split('\n')
    .entries()) {
    const { name, args } = JSON.parse(line);
    if (name.startsWith('decode') && typeof args[0] === 'string')
      args[0] = Uint8Array.from(Buffer.from(args[0], 'hex'));
    assert.deepEqual(
      returned(meta, name, args),
      returned(refMeta, name, args),
      file + ':' + (index + 1) + ' ' + name,
    );
    count++;
  }
}
if (count)
  console.log(
    count + ' captured calls matched with strict prototypes and bytes.',
  );
