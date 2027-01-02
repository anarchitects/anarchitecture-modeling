import assert from 'node:assert/strict';
// This change is applied only to a temporary copy in the installed consumer proof.
export function change(pack, examples) {
  pack.types
    .find((t) => t.id === 'er:attribute')
    .properties.find((p) => p.id === 'er:domain')
    .value.permittedValues.push('boolean');
  const attribute = examples['customer-order'].model.members.find(
    (m) => m.id === 'm4',
  );
  attribute.name = 'Gift wrapped';
  attribute.properties['er:domain'].value = 'boolean';
  return '1.2.0';
}

export function cases({ pack, examples, policy }, previous, corpus) {
  const snapshot = examples['customer-order'];
  const pin = snapshot.profile.selections[0].pack;
  assert.deepEqual(pin, policy.pack);
  const rules = policy.rules.map((rule) => ({ pack: pin, rule }));
  const context = {
    packs: [pack],
    validationRules: rules,
    defaultRules: [],
    notations: [],
    theme: { id: 'plain', tokens: {} },
  };
  const checkpoint = { snapshot, commands: [] };
  const cases = [];
  const add = (id, op, args, expect) => cases.push({ id, op, args, expect });
  const result = (path) => ({ $ref: '/results/' + path });
  const compose = (id, registry, code, profile = snapshot.profile) =>
    add(
      id,
      'composeModelingProfile',
      [profile, registry],
      code
        ? { '/ok': false, '/diagnostics/0/code': code }
        : { '/ok': true, '/value/packs': registry },
    );
  compose('registered', [pack]);
  for (const { kind, id } of pack.types) {
    add(
      'resolve-' + id,
      'resolveTypeDefinition',
      [result('registered/value'), { kind, id, pack: pin }],
      { '/ok': true, '/value/id': id, '/value/kind': kind },
    );
  }
  compose('absent', [], 'missing-pack');
  compose(
    'wrong-version',
    previous ? [previous] : [{ ...pack, version: '0' }],
    'missing-pack',
  );
  compose('duplicate', [pack, pack], 'duplicate-pack');
  const future = { ...pin, contractVersion: '99' };
  compose(
    'future-contract',
    [{ ...pack, ...future }],
    'incompatible-contract',
    {
      ...snapshot.profile,
      selections: [{ dimension: 'method', pack: future }],
    },
  );
  compose(
    'collision',
    [{ ...pack, types: [...pack.types, pack.types[0]] }],
    'duplicate-definition',
  );
  compose(
    'unknown-owner',
    [{ ...pack, types: pack.types.slice(1) }],
    'missing-definition',
  );
  const malformed = structuredClone(pack);
  malformed.constraints[0].roles[0].cardinality = { min: 2, max: 1 };
  compose('inverted-bounds', [malformed], 'invalid-definition');

  // A second, unrelated method from the shared v1 corpus uses the same operations.
  compose('corpus', [corpus.pack], null, corpus.profile);
  add('corpus-model', 'assessDocument', [corpus.checkpoint, corpus.context], {
    '/status': 'valid',
    '/semantics/semantics': 'complete',
  });
  const companion = { ...corpus.pack, dimensions: ['provenance'] };
  const combined = {
    ...snapshot.profile,
    selections: [
      ...snapshot.profile.selections,
      { dimension: 'provenance', pack: corpus.pin },
    ],
  };
  const dependent = { ...pack, requires: [corpus.pin] };
  compose('requires-selection', [dependent, companion], 'incompatible-profile');
  compose('dependency-selected', [dependent, companion], null, combined);
  compose(
    'conflict',
    [{ ...pack, conflicts: [corpus.pin] }, companion],
    'incompatible-profile',
    combined,
  );

  const valid = {
    '/status': 'valid',
    '/semantics/semantics': 'complete',
    '/semantics/diagnostics': [],
  };
  add('sales', 'assessDocument', [checkpoint, context], valid);
  function invalid(id, mutate, code) {
    const copy = structuredClone(checkpoint);
    mutate(copy.snapshot);
    add(id, 'assessDocument', [copy, context], {
      '/status': 'invalid',
      '/semantics/diagnostics/0/code': code,
    });
  }
  const parts = (s) => s.constraints[0].instance.roles[0].group.members;
  invalid(
    'missing-key',
    (s) => s.constraints.shift(),
    'validation.missing-constraint',
  );
  invalid(
    'empty-key',
    (s) => parts(s).splice(0),
    'validation.role-cardinality',
  );
  invalid(
    'missing-member',
    (s) => (parts(s)[0].id = 'absent'),
    'model.missing-reference',
  );
  invalid(
    'duplicate-member',
    (s) => (parts(s)[0].id = 'm2'),
    'validation.duplicate-member',
  );
  invalid(
    'foreign-member',
    (s) => (parts(s)[0].id = 'm3'),
    'validation.member-owner',
  );
  invalid(
    'missing-role',
    (s) => delete s.model.relationships[0].properties['er:targetRole'],
    'validation.required-property',
  );
  invalid(
    'invalid-maximum',
    (s) =>
      (s.model.relationships[0].properties['er:targetCardinality'].value =
        '2..1'),
    'validation.scalar-value',
  );
  invalid(
    'dangling-end',
    (s) => (s.model.relationships[0].target.id = 'absent'),
    'model.missing-reference',
  );
  const operand = (s) => positive(s).instance.roles[0].group.members;
  for (const [id, code] of [
    ['absent', 'model.missing-reference'],
    ['shipment-line-id', 'validation.member-type'],
    ['ordered', 'validation.member-owner'],
  ]) {
    invalid('positive-' + id, (s) => (operand(s)[0].id = id), code);
  }
  invalid(
    'positive-empty',
    (s) => operand(s).pop(),
    'validation.role-cardinality',
  );
  invalid(
    'positive-many',
    (s) => operand(s).push({ ...operand(s)[0] }),
    'validation.role-cardinality',
  );
  invalid(
    'quantity-date',
    (s) => {
      s.model.members.find((m) => m.id === 'shipped').properties[
        'er:domain'
      ].value = 'date';
    },
    'validation.scalar-value',
  );
  const optional = structuredClone(checkpoint);
  optional.snapshot.constraints = optional.snapshot.constraints.filter(
    (b) => b.instance.definition.id !== 'er:positive',
  );
  add(
    'quantity-without-positive',
    'assessDocument',
    [optional, context],
    valid,
  );
  if (!previous)
    invalid(
      'future-domain',
      (s) => (s.model.members[3].properties['er:domain'].value = 'boolean'),
      'validation.scalar-value',
    );
  const unsupported = {
    '/status': 'unsupported',
    '/semantics/semantics': 'partial',
    '/semantics/diagnostics/0/code': 'validation.unsupported-rule',
  };
  add(
    'unregistered',
    'assessDocument',
    [checkpoint, { ...context, validationRules: [] }],
    unsupported,
  );
  add(
    'missing-positive-rule',
    'assessDocument',
    [
      checkpoint,
      {
        ...context,
        validationRules: rules.filter(
          ({ rule }) => rule.id !== 'er:positive-shape',
        ),
      },
    ],
    unsupported,
  );
  const unknown = structuredClone(pack);
  const unknownRule = unknown.constraints[0].rule;
  unknownRule.operator.id = 'unknown:operator';
  add(
    'unsupported-operator',
    'assessDocument',
    [
      checkpoint,
      {
        ...context,
        packs: [unknown],
        validationRules: [{ pack: pin, rule: unknownRule }],
      },
    ],
    unsupported,
  );

  const before = { snapshot, packs: [pack], rules };
  const after = structuredClone(before);
  after.snapshot.model.elements[0].name = 'Client';
  const comparison = {
    contractVersion: '1',
    scope: 'semantic-model',
    before,
    after,
  };
  add('rename', 'compareDocumentSnapshots', [structuredClone(comparison)], {
    '/status': 'different',
    '/coverage/status': 'complete',
    '/differences': [
      {
        kind: 'changed',
        location: {
          modelId: 'sales',
          section: 'model',
          path: ['elements', 'e1', 'name'],
        },
        before: 'Customer',
        after: 'Client',
      },
    ],
  });
  after.snapshot.model.elements.reverse();
  add('reordered', 'compareDocumentSnapshots', [comparison], {
    '': result('rename'),
  });
  add('encode', 'encodeDocument', [checkpoint, context], {
    '/status': 'encoded',
  });
  add('decode', 'decodeDocument', [result('encode/bytes'), context], {
    '/status': 'decoded',
    '/classification': 'valid',
    '/checkpoint': checkpoint,
  });
  return cases;
}

function positive(snapshot) {
  return snapshot.constraints.find(
    (b) => b.instance.definition.id === 'er:positive',
  );
}

export function checkView({ authored, legacy, snapshot, fallback, guarded }) {
  checkShipment(guarded);
  assert.match(
    fallback(snapshot),
    /^Order Line 1\.\.1 — allocations → 0\.\.\* Shipment Line$/m,
  );
  assert.match(legacy, /^Customer — orders → Order$/m);
  assert.match(authored, /^Customer 1\.\.1 — orders → 0\.\.\* Order$/m);
  snapshot.model.relationships[0].properties['er:sourceCardinality'].value =
    '0..1';
  assert.match(
    fallback(snapshot),
    /^Customer 0\.\.1 — orders → 0\.\.\* Order$/m,
  );
}

function checkShipment({ execute, meta, context, presentation, session }) {
  const initial = structuredClone(session);
  function run(request, state = session) {
    const result = execute(context, state, request);
    assert.ok(result.ok, JSON.stringify(result.error));
    return result.value;
  }
  const project = { kind: 'project', presentation };
  const scene = run(project);
  const entity = (view, id) => view.entities.find((e) => e.target.id === id);
  // Both paths describe Order as a type. No record-level equality follows.
  for (const [id, source, target] of [
    ['order-lines', 'e2', 'order-line'],
    ['shipments', 'e2', 'shipment'],
    ['allocations', 'order-line', 'shipment-line'],
    ['shipment-lines', 'shipment', 'shipment-line'],
  ]) {
    assert.deepEqual(entity(scene, id).links, {
      source: entity(scene, source).target,
      target: entity(scene, target).target,
    });
  }
  const quantity = entity(scene, 'shipped');
  assert.equal(quantity.type.id, 'er:quantity');
  for (const [id, domain] of [
    ['m1', 'text'],
    ['m2', 'integer'],
    ['promised-date', 'date'],
    ['line-amount', 'decimal'],
    ['shipped', 'integer'],
  ]) {
    assert.equal(entity(scene, id).properties['er:domain'].value, domain);
  }
  const expected = positive(session.checkpoint.snapshot);
  function checkBinding(view) {
    const owner = entity(view, 'shipment-line');
    assert.deepEqual(owner.target, expected.subject);
    const group = owner.groups.find((g) => g.definition.id === 'er:positive');
    assert.deepEqual(group, expected.instance);
    assert.deepEqual(group.roles, [
      { role: 'er:operand', group: { members: [quantity.target] } },
    ]);
  }
  checkBinding(scene);
  const domain = (value) =>
    run({
      kind: 'property',
      target: quantity.target,
      property: 'er:domain',
      value: { present: true, value: { kind: 'scalar', value } },
    });
  const prepare = (...edits) =>
    run({
      kind: 'prepare',
      command: run({
        kind: 'command',
        id: 'allocation',
        actor: 'editor',
        nextRevision: '1',
        source: { id: 'sales', revision: '1' },
        intent: { kind: 'edit', edits, deletionReviews: [] },
      }),
    });
  const value = structuredClone(expected);
  value.instance.roles[0].group.members = [
    entity(scene, 'shipment-line-id').target,
  ];
  for (const [edit, code] of [
    [domain('text'), 'validation.scalar-value'],
    [{ kind: 'replace-constraint', expected, value }, 'validation.member-type'],
  ]) {
    const refused = prepare(edit);
    assert.equal(refused.status, 'rejected');
    assert.ok(
      refused.assessment.semantics.diagnostics.some((d) => d.code === code),
    );
    assert.deepEqual(session, initial);
  }
  const prepared = prepare(
    run({
      kind: 'rename',
      target: quantity.target,
      value: 'Dispatched quantity',
    }),
    domain('decimal'),
  );
  assert.equal(prepared.status, 'prepared');
  assert.deepEqual(session, initial);
  const saved = meta.encodeDocument(prepared.candidate.checkpoint, context);
  assert.equal(saved.status, 'encoded');
  const reopened = meta.decodeDocument(saved.bytes, context);
  assert.equal(reopened.classification, 'valid');
  assert.deepEqual(
    structuredClone(reopened.checkpoint),
    prepared.candidate.checkpoint,
  );
  const restored = run(project, meta.openDocumentSession(reopened.checkpoint));
  const renamed = entity(restored, 'shipped');
  assert.equal(renamed.label, 'Dispatched quantity');
  assert.equal(renamed.properties['er:domain'].value, 'decimal');
  checkBinding(restored);
  assert.deepEqual(restored.views, scene.views);
  assert.deepEqual(restored.appearances, scene.appearances);
}
