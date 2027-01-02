import assert from 'node:assert/strict';
// This change is applied only to a temporary copy in the installed consumer proof.
export function change(pack, examples) {
  pack.types
    .find((t) => t.id === 'er:attribute')
    .properties.find((p) => p.id === 'er:domain')
    .value.permittedValues.push('date');
  const attribute = examples['customer-order'].model.members.find(
    (m) => m.id === 'm4',
  );
  attribute.name = 'Requested date';
  attribute.properties['er:domain'].value = 'date';
  return '1.1.0';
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
    (s) => s.constraints.pop(),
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
  if (!previous)
    invalid(
      'future-domain',
      (s) => (s.model.members[3].properties['er:domain'].value = 'date'),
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

export function checkView({ authored, legacy, snapshot, fallback }) {
  assert.match(legacy, /^Customer — orders → Order$/m);
  assert.match(authored, /^Customer 1\.\.1 — orders → 0\.\.\* Order$/m);
  snapshot.model.relationships[0].properties['er:sourceCardinality'].value =
    '0..1';
  assert.match(
    fallback(snapshot),
    /^Customer 0\.\.1 — orders → 0\.\.\* Order$/m,
  );
}
