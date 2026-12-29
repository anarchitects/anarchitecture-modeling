import assert from 'node:assert/strict';

const member = (s, id) => s.model.members.find((m) => m.id === id);
const group = (s, subject, role) =>
  s.constraints
    .find((b) => b.subject.id === subject)
    .instance.roles.find((r) => r.role === role).group.members;

// The runtime checks role membership. These expected dimensions and lookup
// choices belong to this particular sales example.
function checkSalesExample(s) {
  const targets = {
    buyer: 'customer',
    item: 'product',
    ordered: 'date',
    shipped: 'date',
  };
  const roles = group(s, 'sale', 'dim:roles');
  assert.deepEqual(roles.map((r) => r.id).sort(), Object.keys(targets).sort());
  for (const role of roles) {
    const via = member(s, role.id).properties['dim:via'].value;
    const link = s.model.relationships.find((r) => r.id === via.id);
    assert.equal(link.source.id, 'sale');
    assert.equal(link.target.id, targets[role.id]);
    assert.deepEqual(
      group(s, via.id, 'foundation:target'),
      group(s, link.target.id, 'dim:lookup-key'),
    );
  }
}

// The installed proof calls this only on a temporary copy, then repins it.
export function change(pack, examples) {
  const measure = pack.types.find((t) => t.id === 'dim:measure');
  measure.properties
    .find((p) => p.id === 'dim:unit')
    .value.permittedValues.push('USD');
  member(examples['order-line'], 'net').properties['dim:unit'].value = 'USD';
  return '1.1.0';
}

export function cases({ pack, examples, policy }, previous) {
  const snapshot = examples['order-line'];
  const pin = policy.pack;
  assert.deepEqual(snapshot.profile.selections, [
    { dimension: 'method', pack: pin },
  ]);
  assert.deepEqual(pack.requires, []);
  checkSalesExample(snapshot);
  const rules = policy.rules.map((rule) => ({ pack: pin, rule }));
  const context = {
    packs: [pack],
    validationRules: rules,
    defaultRules: [],
    notations: [],
    theme: { id: 'plain', tokens: {} },
  };
  const tests = [];
  const add = (id, op, args, expect) => tests.push({ id, op, args, expect });
  const result = (path) => ({ $ref: '/results/' + path });
  add('compose', 'composeModelingProfile', [snapshot.profile, [pack]], {
    '/ok': true,
  });
  for (const { kind, id } of pack.types) {
    add(
      'resolve-' + id,
      'resolveTypeDefinition',
      [result('compose/value'), { kind, id, pack: pin }],
      { '/ok': true, '/value/id': id, '/value/kind': kind },
    );
  }
  add(
    'wrong-pin',
    'composeModelingProfile',
    [snapshot.profile, [previous ?? { ...pack, version: '0.0.0' }]],
    { '/ok': false, '/diagnostics/0/code': 'missing-pack' },
  );
  const valid = {
    '/status': 'valid',
    '/semantics/semantics': 'complete',
    '/semantics/diagnostics': [],
  };
  const checkpoint = { snapshot, commands: [] };
  add('order-line', 'assessDocument', [checkpoint, context], valid);
  const invalid = (id, mutate, code) => {
    const copy = structuredClone(checkpoint);
    mutate(copy.snapshot);
    add(id, 'assessDocument', [copy, context], {
      '/status': 'invalid',
      '/semantics/diagnostics/0/code': code,
    });
  };
  const grain = (s) => group(s, 'sale', 'dim:grain-members');
  invalid(
    'missing-grain',
    (s) =>
      delete s.model.elements.find((e) => e.id === 'sale').properties[
        'dim:grain'
      ],
    'validation.required-property',
  );
  invalid(
    'empty-grain',
    (s) => grain(s).splice(0),
    'validation.role-cardinality',
  );
  invalid(
    'duplicate-grain',
    (s) => (grain(s)[1].id = 'order'),
    'validation.duplicate-member',
  );
  invalid(
    'missing-measures',
    (s) => group(s, 'sale', 'dim:measures').splice(0),
    'validation.role-cardinality',
  );
  invalid(
    'unsupported-aggregation',
    (s) => (member(s, 'net').properties['dim:aggregation'].value = 'median'),
    'validation.scalar-value',
  );
  if (!previous)
    invalid(
      'future-unit',
      (s) => (member(s, 'net').properties['dim:unit'].value = 'USD'),
      'validation.scalar-value',
    );
  invalid(
    'missing-role',
    (s) => delete member(s, 'buyer').properties['dim:via'],
    'validation.required-property',
  );
  invalid(
    'wrong-role-type',
    (s) =>
      (member(s, 'buyer').properties['dim:via'].value = member(
        s,
        'buyer',
      ).owner),
    'validation.reference-target',
  );
  invalid(
    'missing-reference',
    (s) =>
      (s.model.relationships = s.model.relationships.filter(
        (r) => r.id !== 'ref-item',
      )),
    'model.missing-reference',
  );
  invalid(
    'fact-as-dimension',
    (s) =>
      (s.model.relationships.find((r) => r.id === 'ref-item').target.id =
        'sale'),
    'validation.endpoint-pair',
  );
  invalid(
    'missing-dimension-key',
    (s) =>
      (s.constraints = s.constraints.filter(
        (b) => b.subject.id !== 'customer',
      )),
    'validation.missing-constraint',
  );
  invalid(
    'empty-business-id',
    (s) => group(s, 'product', 'dim:business-id').splice(0),
    'validation.role-cardinality',
  );
  const target = (s) => group(s, 'ref-shipped', 'foundation:target');
  invalid(
    'wrong-owner',
    (s) => (target(s)[0].id = 'product-key'),
    'validation.member-owner',
  );
  invalid(
    'attribute-as-key',
    (s) => (target(s)[0].id = 'date-id'),
    'validation.member-type',
  );
  invalid(
    'dangling-key',
    (s) => (target(s)[0].id = 'missing'),
    'model.missing-reference',
  );
  add(
    'unregistered',
    'assessDocument',
    [checkpoint, { ...context, validationRules: [] }],
    {
      '/status': 'unsupported',
      '/semantics/semantics': 'partial',
      '/semantics/diagnostics/0/code': 'validation.unsupported-rule',
    },
  );

  // Both relationships run from Sale to Date. A valid target type is insufficient.
  const crossed = structuredClone(snapshot);
  member(crossed, 'shipped').properties['dim:via'].value.id = 'ref-ordered';
  add(
    'crossed-date-reference',
    'assessDocument',
    [{ snapshot: crossed, commands: [] }, context],
    {
      '/status': 'invalid',
      '/semantics/semantics': 'complete',
      '/semantics/diagnostics/0/code': 'validation.member-reference-role',
      '/semantics/diagnostics/0/location/entity/id': 'shipped',
      '/semantics/diagnostics/0/provenance/rule/id':
        'dim:reference-membership-shape',
    },
  );
  invalid(
    'wrong-source-member',
    (s) => (group(s, 'ref-shipped', 'foundation:source')[0].id = 'ordered'),
    'validation.member-reference-role',
  );
  invalid(
    'missing-member-binding',
    (s) =>
      (s.constraints = s.constraints.filter((b) => b.subject.id !== 'shipped')),
    'validation.missing-constraint',
  );
  add(
    'membership-unregistered',
    'assessDocument',
    [
      checkpoint,
      {
        ...context,
        validationRules: rules.filter(
          (r) => r.rule.id !== 'dim:reference-membership-shape',
        ),
      },
    ],
    {
      '/status': 'unsupported',
      '/semantics/semantics': 'partial',
      '/semantics/diagnostics/0/code': 'validation.unsupported-rule',
    },
  );

  const before = { snapshot, packs: [pack], rules };
  const compare = (id, changed, expected) =>
    add(
      id,
      'compareDocumentSnapshots',
      [
        {
          contractVersion: '1',
          scope: 'semantic-model',
          before,
          after: { ...before, snapshot: changed },
        },
      ],
      expected,
    );
  const different = { '/status': 'different', '/coverage/status': 'complete' };
  const renamed = structuredClone(snapshot);
  renamed.model.elements.find((e) => e.id === 'customer').name = 'Client';
  compare('rename', renamed, {
    ...different,
    '/differences': [
      {
        kind: 'changed',
        location: {
          modelId: 'sales',
          section: 'model',
          path: ['elements', 'customer', 'name'],
        },
        before: 'Customer',
        after: 'Client',
      },
    ],
  });
  const perOrder = structuredClone(snapshot);
  perOrder.model.elements.find((e) => e.id === 'sale').properties[
    'dim:grain'
  ].value = 'One row per sales order';
  grain(perOrder).pop();
  perOrder.model.members = perOrder.model.members.filter(
    (m) => m.id !== 'line',
  );
  add(
    'order-grain',
    'assessDocument',
    [{ snapshot: perOrder, commands: [] }, context],
    valid,
  );
  compare('changed-grain', perOrder, different);
  const changed = structuredClone(snapshot);
  grain(changed).reverse();
  compare('grain-order', changed, {
    ...different,
    '/differences/0/location/path': [
      'element',
      'sale',
      pin.id,
      pin.version,
      pin.contractVersion,
      'dim:fact-structure',
    ],
  });
  const reordered = structuredClone(changed);
  reordered.model.elements.reverse();
  reordered.constraints.reverse();
  compare('stable-diff', reordered, { '': result('grain-order') });
  add('encode', 'encodeDocument', [checkpoint, context], {
    '/status': 'encoded',
  });
  add('reopen', 'decodeDocument', [result('encode/bytes'), context], {
    '/status': 'decoded',
    '/classification': 'valid',
    '/checkpoint': checkpoint,
  });
  return tests;
}
