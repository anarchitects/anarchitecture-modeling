import * as core from '@anarchitects/modeling-core/wasm';
import * as meta from '@anarchitects/modeling-metamodel/wasm';
import * as rootCore from '@anarchitects/modeling-core';
import * as refCore from 'reference/modeling-core';
import * as rootMeta from '@anarchitects/modeling-metamodel';
import * as refMeta from 'reference/modeling-metamodel';

function check(value, label) {
  if (!value) throw new Error(label);
}
function equal(actual, expected, path) {
  if (Object.is(actual, expected)) return;
  check(
    actual &&
      expected &&
      typeof actual === 'object' &&
      typeof expected === 'object',
    path + ' value mismatch',
  );
  check(
    Object.getPrototypeOf(actual) === Object.getPrototypeOf(expected),
    path + ' prototype',
  );
  const keys = Object.keys(expected);
  check(keys.length === Object.keys(actual).length, path + ' number of keys');
  for (const k of keys) {
    check(Object.hasOwn(actual, k), path + ' missing ' + k);
    equal(actual[k], expected[k], path + '.' + k);
  }
}
function outcome(fn, args) {
  try {
    return { value: fn(...args) };
  } catch (error) {
    return { error: { name: error.name, message: error.message } };
  }
}
async function rejected(promise, label, expected) {
  let rejected = false;
  try {
    await promise;
  } catch (error) {
    rejected = expected(error);
  }
  check(rejected, label);
}
const json = async (path) => (await fetch(path)).json();
function compare({ id, name, args }) {
  const [api, ref] = Object.hasOwn(core, name)
    ? [core, refCore]
    : [meta, refMeta];
  if (name.startsWith('decode') && typeof args[0] === 'string')
    args[0] = Uint8Array.fromHex(args[0]);
  const actual = outcome(api[name], structuredClone(args));
  const reference = outcome(ref[name], args);
  equal(actual, reference, id + ' ' + name);
}
export async function run() {
  const fixtures = await json('/fixtures');
  if (fixtures.rustRoots) {
    check(
      rootCore === core && rootMeta === meta,
      'package roots must resolve to their WASM entries',
    );
  }
  for (const [actual, reference] of [
    [core, refCore],
    [meta, refMeta],
  ]) {
    const names = new Set(Object.keys(reference));
    if (actual === meta && fixtures.notation.cases) {
      names.add('validateNotationRegistry');
      check(
        outcome(meta.validateNotationRegistry, []).error?.message.includes(
          'await init()',
        ),
        'validateNotationRegistry before init',
      );
    }
    equal(
      Object.keys(actual).filter((k) => k !== 'init'),
      [...names].sort(),
      'export names',
    );
    for (const [k, v] of Object.entries(reference)) {
      if (typeof v === 'function')
        check(
          outcome(actual[k], []).error?.message.includes('await init()'),
          k + ' before init',
        );
      else equal(actual[k], v, k + ' before init');
    }
  }
  // The HTTP server returns 503 and then invalid bytes on these two requests.
  const first = meta.init();
  check(first === meta.init(), 'concurrent init must share its promise');
  await rejected(first, 'fetch failure', (e) => e.message.includes('HTTP 503'));
  await rejected(
    meta.init(),
    'instantiation failure',
    (e) => e instanceof WebAssembly.CompileError,
  );
  const ready = meta.init();
  await ready;
  await meta.init();
  check(
    meta.openDocumentSession({}).checkpoint !== undefined,
    'internal core available',
  );
  check(
    outcome(core.createModelId, ['c']).error?.message.includes('await init()'),
    'public core must initialize independently',
  );
  await core.init();

  const { calls, data, captures, notation } = fixtures;
  if (notation.cases) {
    const composed = meta.composeModelingProfile(notation.profile, [
      notation.pack,
    ]);
    check(composed.ok, 'compose ER in WASM');
    for (const [i, { options, expected }] of notation.cases.entries()) {
      equal(
        meta.validateNotationRegistry({
          composition: composed.value,
          ...options,
        }),
        expected,
        'ER registry case ' + i,
      );
    }
  }
  for (const test of calls) compare(structuredClone(test));
  let captured = 0;
  for (let i = 0; i < captures; i++) {
    const response = await fetch('/captures/' + i);
    for (const line of (await response.text()).trimEnd().split('\n')) {
      compare({ id: 'capture ' + ++captured, ...JSON.parse(line) });
    }
  }
  const { checkpoint, context, command } = data;
  const descriptor = { ...data.pin, extra: {} };
  const match = meta.resolveModelingPack([descriptor], data.pin);
  check(
    match !== descriptor && match.extra === descriptor.extra,
    'shallow descriptor copy',
  );
  equal(
    meta.packReference(descriptor),
    refMeta.packReference(descriptor),
    'pack pin fields',
  );
  for (const matches of [[], [descriptor, descriptor]])
    compare({
      id: 'descriptor count',
      name: 'resolveModelingPack',
      args: [matches, data.pin],
    });
  const envelope = {
    ...data.extension,
    get payload() {
      throw new Error('opaque payload read');
    },
  };
  const support = meta.inspectExtensionSupport(envelope, {
    packs: [data.pack],
  });
  check(support.envelope === envelope, 'opaque extension identity');
  for (const undo of [[], ['missing']])
    compare({
      id: 'history diagnostics',
      name: 'historyDiagnostics',
      args: [{ checkpoint, history: { undo, redo: [] } }],
    });
  compare({
    id: 'negative deletion index',
    name: 'reviewDeletion',
    args: [checkpoint.snapshot, [], [{ operationIndex: -1, dependents: [] }]],
  });
  const prepared = meta.prepareSessionCommand(
    meta.openDocumentSession(checkpoint),
    command,
    context,
  );
  check(prepared.status === 'prepared', 'prepare command');
  check(
    meta.prepareSessionCommand(prepared.candidate, command, context).status ===
      'replayed',
    'exact retry',
  );
  const imported = meta.prepareAuthoringImport(
    checkpoint,
    data.importCommand,
    data.authoring,
  );
  check(
    imported.status === 'authoring-prepared',
    'prepare authoring checkpoint',
  );
  const encodings = [];
  for (const [cp, ctx, encode, decode] of [
    [checkpoint, context, meta.encodeDocument, meta.decodeDocument],
    [
      imported.candidate.checkpoint,
      data.authoring,
      meta.encodeAuthoringDocument,
      meta.decodeAuthoringDocument,
    ],
  ]) {
    const encoded = encode(cp, ctx);
    check(encoded.status === 'encoded', 'encoded bytes');
    const before = encoded.bytes.slice();
    encodings.push({
      bytes: encoded.bytes,
      before,
      again: () => encode(cp, ctx).bytes,
    });
    const padded = new Uint8Array(before.length + 9);
    padded.set(before, 4);
    const view = padded.subarray(4, -5);
    for (const [source, status] of [
      [view, 'decoded'],
      [view.subarray(1), 'not-decoded'],
    ]) {
      const result = decode(source, ctx);
      check(
        result.status === status && result.source === source,
        'original byte view ' + status,
      );
    }
    const oversized = decode(view, {}, { maxBytes: 1 });
    check(
      oversized.reason === 'resource-limit' && oversized.source === view,
      'early byte limit',
    );
  }
  for (const v of [-0, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    check(
      meta.encodeDocument({ ...checkpoint, extra: v }, context).diagnostics[0]
        .code === 'codec.number',
      'numeric refusal',
    );
  }
  check(core.createElementId('\ud800') === '\ud800', 'UTF-16 identity');
  equal(
    meta.generatedMemberIdentity('m', '\ud800', 'p', 'r', 'o'),
    refMeta.generatedMemberIdentity('m', '\ud800', 'p', 'r', 'o'),
    'UTF-16 generated identity',
  );
  // Exercise an actual growth (and a bounded failure) through the private
  // proof-only module handle. Public callers never receive a memory view.
  const glue = await import('/modeling-metamodel/wasm/backend.mjs');
  const { memory } = await glue.default();
  const size = memory.buffer.byteLength;
  memory.grow(1);
  check(memory.buffer.byteLength > size, 'module memory grew');
  let failed = false;
  try {
    memory.grow(65536);
  } catch (error) {
    failed = error instanceof RangeError;
  }
  check(failed, 'impossible memory growth must throw');
  for (const { bytes, before, again } of encodings) {
    equal(again(), before, 'subsequent encode');
    equal(bytes, before, 'retained bytes after growth and failure');
  }
  const report = {
    fixtureCases: calls.length,
    notationCases: notation.cases?.length ?? 0,
    captured,
  };
  if (fixtures.oracle) {
    const { replay } = await import('/parity.mjs');
    const browserRoot = await replay(
      refCore,
      refMeta,
      fixtures,
      fixtures.oracle,
    );
    report.referenceDifferences = browserRoot.rows.filter(
      (r) => r.status !== 'passed',
    );
    report.parity = await replay(core, meta, fixtures, browserRoot);
  }
  return report;
}
