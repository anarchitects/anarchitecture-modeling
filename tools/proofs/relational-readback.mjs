// Exercise both Sales profiles before release. The registry binding-check
// remains independent and uses only its locked published packages.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import {
  cases,
  checkView,
} from '../../packages/method-pack/relational/tests/cases.mjs';
import { checkCases } from '../conformance/typescript.mjs';
import { checkProjection } from '../method-packs/workbench.mjs';
import { fixture } from '../workbench/fixture.mjs';

const root = 'packages/method-pack/relational/';
const read = (file) => JSON.parse(readFileSync(root + file + '.json'));
const stage = (file) => read('dist/npm/' + file);
const prior = (file) =>
  JSON.parse(
    execFileSync('git', [
      'show',
      'method-pack-relational@0.0.2:' + root + file + '.json',
    ]),
  );
function load(get, policy) {
  return {
    pack: get('pack'),
    examples: { 'customer-orders': get('examples/customer-orders') },
    policy,
    workbench: get('workbench'),
  };
}
const current = load(stage, read('tests/consumer'));
const old = load(prior, prior('tests/consumer'));
const tests = cases(current, null);
const runtime = fixture('logical').context.runtime;

for (const kind of ['node', 'wasm']) {
  const [core, meta, wb] = await Promise.all(
    ['core', 'metamodel', 'workbench'].map(
      (name) =>
        import(
          '../../dist/' + kind + '-bindings/modeling-' + name + '/index.mjs'
        ),
    ),
  );
  if (kind === 'wasm') {
    const saved = globalThis.fetch;
    try {
      globalThis.fetch = async (url) => {
        assert.equal(url.protocol, 'file:');
        return new Response(readFileSync(url), {
          headers: { 'Content-Type': 'application/wasm' },
        });
      };
      await Promise.all([core.init(), meta.init(), wb.init()]);
    } finally {
      globalThis.fetch = saved;
    }
  }
  assert.deepEqual(wb.runtime(), runtime);
  checkCases(core, meta, {}, tests, 'relational');
  checkProjection(wb.execute, current, meta, checkView, runtime);
  checkProjection(wb.execute, old, meta, undefined, runtime);

  const context = {
    packs: [old.pack],
    validationRules: old.policy.rules.map((rule) => ({
      pack: old.policy.pack,
      rule,
    })),
    defaultRules: [],
    theme: { id: 'plain', tokens: {} },
    notations: [],
  };
  const checkpoint = {
    snapshot: old.examples['customer-orders'],
    commands: [],
  };
  const encoded = meta.encodeDocument(checkpoint, context);
  assert.equal(encoded.status, 'encoded');
  const decoded = meta.decodeDocument(encoded.bytes, context);
  assert.equal(decoded.classification, 'valid');
  assert.deepEqual(structuredClone(decoded.checkpoint), checkpoint);
  assert.notEqual(
    meta.assessDocument(checkpoint, { ...context, packs: [current.pack] })
      .status,
    'valid',
  );
  console.log(
    kind,
    tests.length,
    'cases, guarded edits, prior readback and cross-pin refusal passed',
  );
}
