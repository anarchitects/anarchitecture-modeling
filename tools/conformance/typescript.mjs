// Run from any checkout against the public entries in the selected reference.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const corpus = new URL('../../fixtures/conformance/v1/', import.meta.url);
const read = (file) => JSON.parse(readFileSync(file, 'utf8'));
const manifest = read(new URL('manifest.json', corpus));
const coreOps = ['createElementId', 'createModelRevision'];
const metaOps = [
  'assessDocument',
  'compareDocumentSnapshots',
  'composeModelingProfile',
  'decodeDocument',
  'encodeDocument',
  'inspectExtensionSupport',
  'openDocumentSession',
  'prepareAuthoringImport',
  'prepareSessionCommand',
  'resolveTypeDefinition',
];
const capabilities = {
  fixtureVersion: 1,
  operations: [...coreOps, ...metaOps],
};

export async function referenceEntries(reference, root) {
  const local = createRequire(path.join(root, 'package.json'));
  const pins = manifest.references;
  const installed =
    reference === 'registry'
      ? read(path.join(root, 'package-lock.json')).packages
      : null;
  if (reference === 'source') {
    const revision = execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], {
      encoding: 'utf8',
    }).trim();
    assert.equal(revision, pins.source, 'Unexpected source revision');
  }
  async function entry(suffix) {
    const name = '@anarchitects/modeling-' + suffix;
    if (reference === 'native') {
      return import(
        pathToFileURL(path.join(root, 'modeling-' + suffix, 'index.mjs'))
      );
    }
    const relative = 'node_modules/' + name;
    const directory = realpathSync(path.join(root, relative));
    const pin = pins.registry[name];
    if (reference === 'registry') {
      assert.equal(
        directory,
        path.join(root, relative),
        'Expected a separate registry install',
      );
      assert.equal(
        installed[relative]?.integrity,
        pin.integrity,
        'Unexpected package integrity in lockfile',
      );
    } else {
      assert.equal(
        directory,
        path.join(root, 'packages', 'modeling-' + suffix),
        'Expected source workspace entry',
      );
    }
    const metadata = read(path.join(directory, 'package.json'));
    assert.equal(metadata.name, name);
    assert.equal(metadata.version, pin.version);
    const file = realpathSync(local.resolve(name));
    assert.ok(
      file.startsWith(directory + path.sep),
      'Expected local reference entry',
    );
    return import(pathToFileURL(file));
  }
  const core = await entry('core');
  const meta = await entry('metamodel');
  return { core, meta };
}

function bindingOperations(core, meta) {
  const ops = new Map([
    ...coreOps.map((name) => [name, core[name]]),
    ...metaOps.map((name) => [name, meta[name]]),
  ]);
  for (const [name, fn] of ops) assert.equal(typeof fn, 'function', name);
  // Only bridge binary representation. Preserve all public result discriminants.
  ops.set('encodeDocument', (...args) => {
    const result = meta.encodeDocument(...args);
    return result.status === 'encoded'
      ? { ...result, bytes: Buffer.from(result.bytes).toString('hex') }
      : result;
  });
  ops.set('decodeDocument', (hex, ...args) => {
    assert.match(hex, /^(?:[0-9a-f]{2})*$/);
    const bytes = Uint8Array.from(Buffer.from(hex, 'hex'));
    const result = meta.decodeDocument(bytes, ...args);
    assert.equal(
      Buffer.from(bytes).toString('hex'),
      hex,
      'Decoder mutated its input',
    );
    return { ...result, source: Buffer.from(result.source).toString('hex') };
  });
  return ops;
}

const missing = Symbol('missing');
function lookup(root, pointer) {
  if (pointer === '') return root;
  assert.ok(
    pointer.startsWith('/') && !/~(?![01])/u.test(pointer),
    'Invalid JSON Pointer: ' + pointer,
  );
  for (const segment of pointer.slice(1).split('/')) {
    const key = segment.replaceAll('~1', '/').replaceAll('~0', '~');
    if (
      root === null ||
      typeof root !== 'object' ||
      (Array.isArray(root) && !/^(0|[1-9][0-9]*)$/.test(key)) ||
      !Object.hasOwn(root, key)
    )
      return missing;
    root = root[key];
  }
  return root;
}

function resolve(value, scope) {
  if (Array.isArray(value)) return value.map((item) => resolve(item, scope));
  if (value === null || typeof value !== 'object') return value;
  const { $ref, ...fields } = value;
  const overrides = Object.fromEntries(
    Object.entries(fields).map(([k, v]) => [k, resolve(v, scope)]),
  );
  if ($ref === undefined) return overrides;
  const base = lookup(scope, $ref);
  assert.notEqual(base, missing, 'Unknown fixture reference ' + $ref);
  if (!Object.keys(fields).length) return structuredClone(base);
  assert.ok(
    base && typeof base === 'object' && !Array.isArray(base),
    'Overrides require an object',
  );
  return { ...structuredClone(base), ...overrides };
}

function checkCase(test, scope, ops) {
  const { id, op, args, expect, absent = [], throws } = test;
  for (const key of Object.keys(test))
    assert.ok(
      ['id', 'op', 'args', 'expect', 'absent', 'throws'].includes(key),
      'Unknown case field ' + key,
    );
  assert.ok(ops.has(op), 'Unsupported operation ' + op);
  assert.ok(Array.isArray(args) && Array.isArray(absent));
  assert.ok(
    throws ? !expect && !absent.length : expect && Object.keys(expect).length,
    'Expected a test oracle',
  );
  const inputs = resolve(args, scope);
  const original = structuredClone(inputs);
  let result;
  try {
    if (throws) {
      assert.deepEqual(Object.keys(throws).sort(), ['message', 'name']);
      assert.throws(() => ops.get(op)(...inputs), throws);
      return;
    }
    result = structuredClone(ops.get(op)(...inputs));
  } finally {
    assert.deepEqual(inputs, original, 'Operation mutated supplied arguments');
  }
  for (const [pointer, wanted] of Object.entries(expect)) {
    const actual = lookup(result, pointer);
    assert.notEqual(actual, missing, 'Missing result at ' + pointer);
    try {
      assert.deepEqual(actual, resolve(wanted, scope));
    } catch (error) {
      throw new Error(
        'Result at ' + (pointer || '<root>') + ': ' + error.message,
      );
    }
  }
  for (const pointer of absent)
    assert.equal(
      lookup(result, pointer),
      missing,
      'Unexpected result at ' + pointer,
    );
  scope.results[id] = result;
}

export function fixtureInputs() {
  const data = Object.create(null);
  for (const [key, value] of read(new URL(manifest.inputs, corpus))) {
    assert.ok(
      typeof key === 'string' && !Object.hasOwn(data, key),
      'Expected a unique input name',
    );
    data[key] = resolve(value, { data });
  }
  return data;
}

export function checkCases(core, meta, data, tests, file, verbose = false) {
  const ops = bindingOperations(core, meta);
  assert.ok(Array.isArray(tests) && tests.length);
  const scope = { data, results: Object.create(null) };
  const seen = new Set();
  for (const test of tests) {
    try {
      assert.ok(
        typeof test.id === 'string' && test.id.length && !seen.has(test.id),
        'Expected unique case ID',
      );
      seen.add(test.id);
      checkCase(test, scope, ops);
    } catch (error) {
      throw new Error(file + ' / ' + test.id + ': ' + error.message);
    }
    if (verbose) console.log(file + ' / ' + test.id + ': passed');
  }
}

// Materialize the same ordered calls for a remote browser. Resolve references
// against the checked TypeScript oracle, including results of earlier cases.
export function fixtureCalls(core, meta) {
  const calls = [];
  const ops = bindingOperations(core, meta);
  const data = fixtureInputs();
  for (const file of manifest.suites) {
    const scope = { data, results: Object.create(null) };
    for (const test of read(new URL(file, corpus))) {
      calls.push({
        suite: file,
        id: test.id,
        name: test.op,
        args: resolve(test.args, scope),
      });
      checkCase(test, scope, ops);
    }
  }
  return calls;
}

async function main() {
  const [reference, root, flag, ...rest] = process.argv.slice(2);
  if (reference === '--capabilities' && !root) {
    console.log(JSON.stringify(capabilities));
    return;
  }
  assert.ok(
    ['source', 'registry', 'native'].includes(reference) &&
      root &&
      (!flag || ['--negative-control', '--cases'].includes(flag)) &&
      !rest.length,
    'Usage: node tools/conformance/typescript.mjs source|registry|native ENTRY_ROOT [--negative-control | --cases]',
  );
  assert.equal(manifest.fixtureVersion, capabilities.fixtureVersion);
  const { core, meta } = await referenceEntries(reference, realpathSync(root));
  const data = fixtureInputs();
  const files =
    flag === '--negative-control'
      ? [manifest.negativeControl]
      : manifest.suites;
  assert.ok(files.length);
  let passed = 0;
  for (const file of files) {
    const tests = read(new URL(file, corpus));
    checkCases(core, meta, data, tests, file, flag === '--cases');
    passed += tests.length;
    console.log(file + ': ' + tests.length + ' passed');
  }
  console.log('Fixture v1 (' + reference + '): ' + passed + ' passed');
}

if (import.meta.main)
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
