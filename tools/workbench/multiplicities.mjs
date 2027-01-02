// Test the installed Workbench against current definitions and the original
// published examples already installed by the independent consumer.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fixture } from './fixture.mjs';

const unknown = { provenance: 'unspecified' };
const unspecified = { min: unknown, max: unknown };
const bounds = (provenance, min, max) => ({
  min: { provenance, value: min },
  max: { provenance, value: max },
});

export function multiplicities(execute, cwd) {
  const installed = createRequire(join(cwd, 'package.json'));
  const traces = [];
  function example(method, prior = false) {
    const read = (file) =>
      JSON.parse(readFileSync('packages/method-pack/' + method + '/' + file));
    const name = '@anarchitects/method-pack-' + method;
    const companion = read('workbench.json');
    const pack = prior ? installed(name) : read('pack.json');
    const snapshot = prior
      ? installed(name + '/example')
      : read(companion.example);
    const pin = snapshot.profile.selections[0].pack;
    const policy = read('tests/consumer.json');
    if (prior) assert.equal(pin.version, '1.0.0');
    else assert.deepEqual(pin, policy.pack);
    const context = {
      runtime: fixture('logical').context.runtime,
      modelId: snapshot.model.id,
      profile: snapshot.profile,
      capabilities: { semantic: false, views: false },
      packs: [pack],
      validationRules: policy.rules
        .filter((rule) => pack.constraints.some((c) => c.rule.id === rule.id))
        .map((rule) => ({ pack: pin, rule })),
      defaultRules: [],
      theme: { id: 'plain', tokens: {} },
      notations: [],
    };
    if (!prior && companion.multiplicityRules)
      context.multiplicityRules = companion.multiplicityRules;
    const session = {
      checkpoint: { snapshot, commands: [] },
      history: { undo: [], redo: [] },
    };
    function project({ presentation, reject = false } = {}) {
      const request = presentation
        ? { kind: 'project', presentation }
        : { kind: 'project' };
      const input = structuredClone({ context, session, request });
      const result = execute(context, session, request);
      assert.deepEqual({ context, session, request }, input);
      traces.push([input, result]);
      if (reject) {
        assert.equal(result.ok, false);
        assert.equal(result.error.code, 'invalid-input');
        return;
      }
      assert.ok(result.ok, JSON.stringify(result.error));
      const scene = result.value;
      const links = scene.entities.filter(
        (e) => e.target.kind === 'relationship',
      );
      assert.deepEqual(
        scene.multiplicities.map((m) => m.relationship),
        links.map((e) => e.target),
      );
      return scene;
    }
    return { snapshot, companion, context, project };
  }
  function check(scene, id, source, target) {
    const records = scene.multiplicities.filter(
      (m) => m.relationship.id === id,
    );
    assert.equal(records.length, 1);
    assert.deepEqual(records[0].source, source);
    assert.deepEqual(records[0].target, target);
  }

  const er = example('er');
  const declared = er.project();
  check(
    declared,
    'r1',
    bounds('declared', 1, 1),
    bounds('declared', 0, 'unbounded'),
  );
  const presentation = structuredClone(er.companion.presentation);
  presentation.types.find((t) => t.target.kind === 'relationship').label =
    '0..1';
  assert.deepEqual(
    er.project({ presentation }).multiplicities,
    declared.multiplicities,
  );
  er.snapshot.model.relationships[0].properties['er:sourceCardinality'].value =
    '0..1';
  check(
    er.project(),
    'r1',
    bounds('declared', 0, 1),
    bounds('declared', 0, 'unbounded'),
  );
  const [rule] = er.context.multiplicityRules;
  er.context.multiplicityRules = [rule, rule];
  er.project({ reject: true });
  er.context.multiplicityRules = [{ ...rule, sourceProperty: 'missing' }];
  er.project({ reject: true });
  er.context.multiplicityRules = [{ ...rule, version: 2 }];
  er.project({ reject: true });
  delete er.context.multiplicityRules;
  check(er.project({ presentation }), 'r1', unspecified, unspecified);

  const rel = example('relational');
  const many = bounds('derived', 0, 'unbounded');
  const one = bounds('derived', 1, 1);
  const optional = bounds('derived', 0, 1);
  const original = rel.project();
  check(original, 'order-store', many, optional);
  check(original, 'line-order', many, one);
  const link = original.entities.find((e) => e.target.id === 'line-order');
  assert.deepEqual(
    link.ports.map((p) => p.role.group.members.length),
    [2, 2],
  );
  const keys = rel.snapshot.constraints.find((b) => b.subject.id === 'line')
    .instance.roles;
  const primary = keys.find((r) => r.role === 'rel:primary').group.members;
  // The original three-column key only overlaps the two-column reference.
  // Adding a complete key in reverse order makes the referencing tuple unique.
  keys.find((r) => r.role === 'rel:alternate').group.members = primary
    .slice(0, 2)
    .reverse();
  check(rel.project(), 'line-order', optional, one);
  rel.context.multiplicityRules[0].uniqueRoles.push('absent');
  rel.project({ reject: true });

  const dim = example('dimensional');
  const star = dim.project({ presentation: dim.companion.presentation });
  for (const id of ['ref-ordered', 'ref-promised']) {
    const edge = star.entities.find((e) => e.target.id === id);
    assert.equal(edge.links.source.id, 'sales');
    assert.equal(edge.links.target.id, 'date');
    assert.deepEqual(
      edge.ports.map((p) => p.role.group.members.length),
      [1, 1],
    );
    check(star, id, unspecified, unspecified);
  }

  for (const [method, id] of [
    ['er', 'r1'],
    ['relational', 'line-order'],
  ]) {
    const old = example(method, true);
    check(old.project(), id, unspecified, unspecified);
    old.context.multiplicityRules = old.companion.multiplicityRules;
    old.project({ reject: true });
  }
  return traces;
}
