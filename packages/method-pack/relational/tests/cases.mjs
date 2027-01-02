import assert from 'node:assert/strict';

const member = (s, id) => s.model.members.find((m) => m.id === id);
const element = (s, id) => s.model.elements.find((e) => e.id === id);
const binding = (s, id) =>
  s.constraints.find((b) => b.subject.id === id).instance;
const group = (s, id, role) =>
  binding(s, id).roles.find((r) => r.role === role).group.members;
const primary = (s) => group(s, 'order', 'rel:primary');
const source = (s) => group(s, 'line-order', 'foundation:source');
const target = (s) => group(s, 'line-order', 'foundation:target');
const inputs = (s) => element(s, 'summary').properties['rel:inputs'].items;

// The harness compiles this disposable YAML variant with the same binaries.
export function change(pack, examples) {
  pack.types
    .find((t) => t.id === 'rel:text')
    .properties.find((p) => p.id === 'rel:length')
    .value.permittedValues.push(512);
  member(examples['customer-orders'], 'c-email').properties[
    'rel:length'
  ].value = 512;
  return '1.2.0';
}

export function cases({ pack, examples, policy }, previous) {
  const snapshot = examples['customer-orders'];
  const pin = policy.pack;
  const rules = policy.rules.map((rule) => ({ pack: pin, rule }));
  assert.deepEqual(pack.requires, []);
  assert.deepEqual(snapshot.profile.selections, [
    { dimension: 'method', pack: pin },
  ]);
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
  for (const [id, packs] of [
    ['missing', []],
    ['wrong-pin', [previous ?? { ...pack, version: '0.0.0' }]],
  ]) {
    add(id, 'composeModelingProfile', [snapshot.profile, packs], {
      '/ok': false,
      '/diagnostics/0/code': 'missing-pack',
    });
  }

  const checkpoint = { snapshot, commands: [] };
  const valid = {
    '/status': 'valid',
    '/semantics/semantics': 'complete',
    '/semantics/diagnostics': [],
  };
  const assess = (id, s, expected = valid) =>
    add(
      id,
      'assessDocument',
      [{ snapshot: s, commands: [] }, context],
      expected,
    );
  assess('customer-orders', snapshot);
  const invalid = (id, mutate, code) => {
    const s = structuredClone(snapshot);
    mutate(s);
    assess(id, s, {
      '/status': 'invalid',
      '/semantics/diagnostics/0/code': code,
    });
  };
  invalid(
    'missing-physical-name',
    (s) => delete member(s, 'o-id').properties['rel:physical-name'],
    'validation.required-property',
  );
  invalid(
    'missing-schema',
    (s) => delete element(s, 'order').properties['rel:schema'],
    'validation.required-property',
  );
  invalid(
    'wrong-schema',
    (s) => (element(s, 'order').properties['rel:schema'].value.id = 'customer'),
    'validation.reference-target',
  );
  invalid(
    'nullable-key',
    (s) => (member(s, 'o-id').properties['rel:nullable'].value = true),
    'validation.scalar-value',
  );
  invalid(
    'nullable-primary-type',
    (s) => (primary(s)[1].id = 'o-pickup'),
    'validation.member-type',
  );
  invalid(
    'nullable-target',
    (s) => (member(s, 's-id').properties['rel:nullable'].value = true),
    'validation.scalar-value',
  );
  invalid(
    'required-optional-source',
    (s) => (member(s, 'o-pickup').properties['rel:nullable'].value = false),
    'validation.scalar-value',
  );
  invalid(
    'date-source',
    (s) => (group(s, 'order-store', 'foundation:source')[0].id = 'o-promised'),
    'validation.member-type',
  );
  invalid(
    'nullable-on-required-reference',
    (s) => (group(s, 'order-customer', 'foundation:source')[0].id = 'o-pickup'),
    'validation.member-type',
  );

  // Extend the single pickup reference into two ordered integer pairs.
  const pickup = structuredClone(snapshot);
  const extend = (id, name) => {
    const column = structuredClone(member(pickup, id));
    column.id = name;
    column.name = 'Pickup region';
    column.properties['rel:physical-name'].value = 'pickup_region_id';
    pickup.model.members.push(column);
    return { kind: 'member', modelId: pickup.model.id, id: name };
  };
  const region = extend('s-id', 's-region');
  const pickupRegion = extend('o-pickup', 'o-pickup-region');
  group(pickup, 'store', 'rel:primary').unshift(region);
  group(pickup, 'order-store', 'foundation:target').unshift(region);
  group(pickup, 'order-store', 'foundation:source').unshift(pickupRegion);
  assess('optional-composite', pickup);
  for (const [id, mutate, code] of [
    [
      'optional-partial',
      (s) => group(s, 'order-store', 'foundation:source').pop(),
      'validation.endpoint-group-length',
    ],
    [
      'optional-reversed',
      (s) => group(s, 'order-store', 'foundation:target').reverse(),
      'validation.target-group',
    ],
    [
      'optional-mixed',
      (s) => (group(s, 'order-store', 'foundation:source')[0].id = 'o-region'),
      'validation.member-type',
    ],
    [
      'optional-missing-key',
      (s) =>
        (binding(s, 'order-store').parameters['foundation:targetRole'].value =
          'rel:alternate'),
      'validation.target-selection',
    ],
  ]) {
    const changed = structuredClone(pickup);
    mutate(changed);
    assess(id, changed, {
      '/status': 'invalid',
      '/semantics/diagnostics/0/code': code,
    });
  }
  add(
    'unregistered-optional-pair',
    'assessDocument',
    [
      checkpoint,
      {
        ...context,
        validationRules: rules.filter(
          (r) => r.rule.id !== 'rel:optional-pairs-shape',
        ),
      },
    ],
    {
      '/status': 'unsupported',
      '/semantics/semantics': 'partial',
      '/semantics/diagnostics/0/code': 'validation.unsupported-rule',
    },
  );
  invalid(
    'missing-nullability',
    (s) => delete member(s, 'c-email').properties['rel:nullable'],
    'validation.required-property',
  );
  invalid(
    'unsupported-scale',
    (s) => (member(s, 'l-total').properties['rel:scale'].value = 8),
    'validation.scalar-value',
  );
  if (!previous)
    invalid(
      'future-length',
      (s) => (member(s, 'c-email').properties['rel:length'].value = 512),
      'validation.scalar-value',
    );
  invalid(
    'missing-keys',
    (s) =>
      (s.constraints = s.constraints.filter((b) => b.subject.id !== 'line')),
    'validation.missing-constraint',
  );
  invalid(
    'empty-primary',
    (s) => primary(s).splice(0),
    'validation.role-cardinality',
  );
  invalid(
    'duplicate-column',
    (s) => (primary(s)[1].id = 'o-region'),
    'validation.duplicate-member',
  );
  invalid(
    'dangling-column',
    (s) => (primary(s)[0].id = 'absent'),
    'model.missing-reference',
  );
  invalid(
    'wrong-owner',
    (s) => (primary(s)[1].id = 'c-id'),
    'validation.member-owner',
  );
  invalid(
    'unsupported-key-type',
    (s) => (group(s, 'customer', 'rel:primary')[1].id = 'c-email'),
    'validation.member-type',
  );
  invalid(
    'missing-table',
    (s) =>
      (s.model.relationships.find((r) => r.id === 'line-order').target.id =
        'absent'),
    'model.missing-reference',
  );
  invalid(
    'view-target',
    (s) =>
      (s.model.relationships.find((r) => r.id === 'line-order').target.id =
        'summary'),
    'validation.endpoint-pair',
  );
  invalid(
    'wrong-target-owner',
    (s) => (target(s)[1].id = 'c-id'),
    'validation.member-owner',
  );
  invalid(
    'wrong-source-owner',
    (s) => (source(s)[1].id = 'o-id'),
    'validation.member-owner',
  );
  invalid(
    'unequal-arity',
    (s) => target(s).pop(),
    'validation.endpoint-group-length',
  );
  invalid(
    'missing-role',
    (s) => delete binding(s, 'line-order').parameters['foundation:targetRole'],
    'validation.target-selection',
  );
  invalid(
    'ambiguous-target-keys',
    (s) => {
      const keys = s.constraints.find((b) => b.subject.id === 'order');
      s.constraints.push(structuredClone(keys));
    },
    'validation.target-selection',
  );
  invalid(
    'wrong-key-definition',
    (s) =>
      (binding(s, 'line-order').parameters[
        'foundation:targetConstraint'
      ].value = 'rel:projection'),
    'validation.target-selection',
  );
  invalid(
    'absent-key',
    (s) =>
      (binding(s, 'order-customer').parameters['foundation:targetRole'].value =
        'rel:alternate'),
    'validation.target-selection',
  );
  invalid(
    'wrong-key',
    (s) =>
      (binding(s, 'line-order').parameters['foundation:targetRole'].value =
        'rel:business'),
    'validation.target-group',
  );
  invalid(
    'reversed-target',
    (s) => target(s).reverse(),
    'validation.target-group',
  );
  invalid(
    'same-table-nonmatching-key',
    (s) => (target(s)[1].id = 'o-external'),
    'validation.target-group',
  );
  invalid(
    'incomplete-key',
    (s) => {
      source(s).pop();
      target(s).pop();
    },
    'validation.target-group',
  );
  invalid(
    'incompatible-types',
    (s) => (group(s, 'order-customer', 'foundation:source')[1].id = 'o-id'),
    'validation.paired-member-type',
  );
  invalid(
    'missing-view-projection',
    (s) =>
      (s.constraints = s.constraints.filter((b) => b.subject.id !== 'summary')),
    'validation.missing-constraint',
  );
  invalid(
    'empty-view',
    (s) => group(s, 'summary', 'rel:outputs').splice(0),
    'validation.role-cardinality',
  );
  invalid(
    'foreign-output',
    (s) => (group(s, 'summary', 'rel:outputs')[1].id = 'l-total'),
    'validation.member-owner',
  );
  invalid('empty-inputs', (s) => inputs(s).splice(0), 'validation.cardinality');
  invalid(
    'recursive-view',
    (s) => (inputs(s)[0].value.id = 'summary'),
    'validation.reference-target',
  );
  invalid(
    'dangling-input',
    (s) => (inputs(s)[0].value.id = 'absent'),
    'model.missing-reference',
  );
  add(
    'unregistered-pair',
    'assessDocument',
    [
      checkpoint,
      {
        ...context,
        validationRules: rules.filter((r) => r.rule.id !== 'rel:pairs-shape'),
      },
    ],
    {
      '/status': 'unsupported',
      '/semantics/semantics': 'partial',
      '/semantics/diagnostics/0/code': 'validation.unsupported-rule',
    },
  );

  // An exact registration alone cannot confer support for an unknown version.
  const future = structuredClone(context);
  const pairs = future.packs[0].constraints.find((d) => d.id === 'rel:pairs');
  pairs.rule.operator.version = '99';
  future.validationRules.find((r) => r.rule.id === pairs.rule.id).rule =
    pairs.rule;
  add('unknown-operator-version', 'assessDocument', [checkpoint, future], {
    '/status': 'unsupported',
    '/semantics/semantics': 'partial',
    '/semantics/diagnostics/0/code': 'validation.unsupported-rule',
  });

  const before = { snapshot, packs: [pack], rules };
  const different = { '/status': 'different', '/coverage/status': 'complete' };
  const compare = (id, changed, expected = different) =>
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
  const renamed = structuredClone(snapshot);
  member(renamed, 'o-id').name = 'Order identifier';
  assess('renamed-column', renamed);
  compare('rename', renamed, {
    ...different,
    '/differences': [
      {
        kind: 'changed',
        location: {
          modelId: 'sales',
          section: 'model',
          path: ['members', 'o-id', 'name'],
        },
        before: 'Order ID',
        after: 'Order identifier',
      },
    ],
  });
  const reordered = structuredClone(snapshot);
  primary(reordered).reverse();
  source(reordered).reverse();
  target(reordered).reverse();
  assess('consistent-reordering', reordered);
  const pairingPath = [
    'relationship',
    'line-order',
    pin.id,
    pin.version,
    pin.contractVersion,
    'rel:pairs',
  ];
  compare('key-order', reordered, {
    ...different,
    '/differences/0/location/path': [
      'element',
      'order',
      pin.id,
      pin.version,
      pin.contractVersion,
      'rel:keys',
    ],
    '/differences/1/location/path': pairingPath,
  });
  reordered.constraints.reverse();
  reordered.model.members.reverse();
  compare('repeatable-order', reordered, { '': result('key-order') });
  const alternate = structuredClone(snapshot);
  binding(alternate, 'line-order').parameters['foundation:targetRole'].value =
    'rel:alternate';
  source(alternate).shift();
  target(alternate).shift();
  target(alternate)[0].id = 'o-external';
  assess('alternate-key', alternate);
  compare('changed-reference', alternate, {
    ...different,
    '/differences/0/location/path': pairingPath,
  });
  // A candidate key can be composite even when it is not the primary key.
  const composite = structuredClone(snapshot);
  const alternateKey = group(composite, 'order', 'rel:alternate');
  alternateKey.unshift({ ...primary(composite)[0] });
  binding(composite, 'line-order').parameters['foundation:targetRole'].value =
    'rel:alternate';
  target(composite)[1].id = 'o-external';
  assess('composite-alternate-key', composite);
  const reversed = structuredClone(composite);
  target(reversed).reverse();
  assess('reversed-alternate-key', reversed, {
    '/status': 'invalid',
    '/semantics/diagnostics/0/code': 'validation.target-group',
  });
  const changed = structuredClone(snapshot);
  member(changed, 'c-email').properties['rel:nullable'].value = false;
  compare('column-nullability', changed, {
    ...different,
    '/differences/0/location/path': [
      'members',
      'c-email',
      'properties',
      'rel:nullable',
    ],
  });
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

export function checkView({ authored, legacy, snapshot, fallback, guarded }) {
  assert.match(authored, /^sales\.orders — order_pickup → sales\.stores$/m);
  assert.match(authored, /^ {2}Collection store ID FK1$/m);
  checkPickup(guarded);
  assert.match(legacy, /^Order$/m);
  assert.doesNotMatch(legacy, /sales\.orders|PK1/);
  assert.match(authored, /^sales\.orders$/m);
  assert.doesNotMatch(authored, /sales\.line_amounts|^Sales$/m);
  assert.match(authored, /^ {2}External number AK1$/m);
  assert.match(authored, /^ {2}Region PK1 BK1 FK1$/m);

  // Column storage order is independent of the order in each key role.
  snapshot.model.members.reverse();
  const reversed = fallback(snapshot);
  assert.match(reversed, /^ {2}Order ID PK2 FK2$/m);
  assert.match(reversed, /^ {2}Region PK1 FK1$/m);
  snapshot.model.members.reverse();

  // The same logical and physical table names on opposite sides of the
  // existing two-column reference. No new relationship or occurrence.
  const archive = structuredClone(element(snapshot, 'shop'));
  archive.id = 'archive';
  archive.name = 'Archive';
  archive.properties['rel:physical-name'].value = 'archive';
  snapshot.model.elements.push(archive);
  const line = element(snapshot, 'line');
  line.name = 'Order';
  line.properties['rel:physical-name'].value = 'orders';
  line.properties['rel:schema'].value.id = archive.id;
  const text = fallback(snapshot);
  assert.match(text, /^\[Sales\]$/m);
  assert.match(text, /^sales\.line_amounts$/m);
  assert.match(
    text,
    /^\[Archive\]\narchive\.orders\n {2}Region PK1 FK1\n {2}Order ID PK2 FK2$/m,
  );
  assert.match(text, /^archive\.orders — line_order → sales\.orders$/m);
  assert.doesNotMatch(text, /^Sales$|^Archive$/m);
}

function checkPickup({ execute, context, session, presentation, meta }) {
  const initial = structuredClone(session);
  const run = (request, state = session) => {
    const result = execute(context, state, request);
    assert.ok(result.ok, JSON.stringify(result.error));
    return result.value;
  };
  const project = { kind: 'project', presentation };
  const scene = run(project);
  const entity = (view, id) => view.entities.find((e) => e.target.id === id);
  const date = entity(scene, 'o-promised');
  const column = entity(scene, 'o-pickup');
  assert.equal(date.type.id, 'rel:date');
  assert.equal(column.properties['rel:nullable'].value, true);
  assert.equal(
    entity(scene, 'o-account').properties['rel:nullable'].value,
    false,
  );
  const optional = entity(scene, 'order-store');
  assert.deepEqual(
    optional.ports.map((p) => p.role.group.members[0].id),
    ['o-pickup', 's-id'],
  );
  const property = (target, value) =>
    run({
      kind: 'property',
      target,
      property: 'rel:nullable',
      value: { present: true, value: { kind: 'scalar', value } },
    });
  const command = (edits) =>
    run({
      kind: 'command',
      id: 'pickup',
      actor: 'editor',
      nextRevision: '1',
      source: { id: 'sales', revision: '1' },
      intent: { kind: 'edit', edits, deletionReviews: [] },
    });
  const expected = session.checkpoint.snapshot.constraints.find(
    (b) => b.subject.id === 'order-store',
  );
  const value = structuredClone(expected);
  value.instance.roles.find(
    (r) => r.role === 'foundation:source',
  ).group.members[0].id = date.target.id;
  for (const [edit, code] of [
    [property(entity(scene, 's-id').target, true), 'validation.scalar-value'],
    [{ kind: 'replace-constraint', expected, value }, 'validation.member-type'],
  ]) {
    const refused = run({ kind: 'prepare', command: command([edit]) });
    assert.equal(refused.status, 'rejected');
    assert.ok(
      refused.assessment.semantics.diagnostics.some((d) => d.code === code),
    );
    assert.deepEqual(session, initial);
  }
  const change = command([
    run({ kind: 'rename', target: column.target, value: 'Pickup store ID' }),
    property(date.target, true),
  ]);
  const prepared = run({ kind: 'prepare', command: change });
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
  assert.equal(entity(restored, 'o-pickup').label, 'Pickup store ID');
  assert.equal(
    entity(restored, 'o-promised').properties['rel:nullable'].value,
    true,
  );
  assert.deepEqual(entity(restored, 'order-store'), optional);
  assert.deepEqual(restored.views, scene.views);
  assert.deepEqual(restored.appearances, scene.appearances);
}
