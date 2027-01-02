import assert from 'node:assert/strict';

const member = (s, id) => s.model.members.find((m) => m.id === id);
const binding = (s, subject) =>
  s.constraints.find((b) => b.subject.id === subject);
// A versioned dimension binds both identity and history.
const group = (s, subject, role) =>
  s.constraints
    .filter((b) => b.subject.id === subject)
    .flatMap((b) => b.instance.roles)
    .find((r) => r.role === role).group.members;

// The runtime checks role membership. The intended dimensions and lookup
// choices belong to each example.
function checkStar(s, fact, components, targets) {
  assert.deepEqual(
    group(s, fact, 'dim:grain-members').map((m) => m.id),
    components,
  );
  const roles = group(s, fact, 'dim:roles');
  assert.deepEqual(roles.map((r) => r.id).sort(), Object.keys(targets).sort());
  for (const role of roles) {
    const via = member(s, role.id).properties['dim:via'].value;
    const link = s.model.relationships.find((r) => r.id === via.id);
    assert.equal(link.source.id, fact);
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
  return '1.3.0';
}

export function cases({ pack, examples, policy, workbench }, previous) {
  const snapshot = examples['order-line'];
  const pin = policy.pack;
  assert.deepEqual(snapshot.profile.selections, [
    { dimension: 'method', pack: pin },
  ]);
  assert.deepEqual(pack.requires, []);
  checkStar(snapshot, 'sale', ['order', 'line'], {
    buyer: 'customer',
    item: 'product',
    ordered: 'date',
    shipped: 'date',
  });
  const retail = examples.retail;
  const productHistory = (b) =>
    b.subject.id === 'product' &&
    b.instance.definition.id === 'dim:type-2-history';
  const history = (s) => s.constraints.find(productHistory);
  // M3 checks role counts within each binding. This example uses one policy.
  assert.equal(retail.constraints.filter(productHistory).length, 1);
  assert.equal(member(retail, 'store-name').type, 'dim:overwrite-attribute');
  assert.equal(member(retail, 'store-name').owner.id, 'store');
  for (const [role, id] of [
    ['business-id', 'product-id'],
    ['lookup-key', 'product-key'],
    ['tracked', 'product-category'],
    ['valid-from', 'product-from'],
    ['valid-until', 'product-until'],
    ['current', 'product-current'],
  ]) {
    assert.deepEqual(
      group(retail, 'product', 'dim:' + role).map((m) => m.id),
      [id],
    );
  }
  if (!previous) checkViews(retail, workbench);
  checkStar(retail, 'sales', ['order', 'line'], {
    sold: 'product',
    accepted: 'store',
    buyer: 'customer',
    ordered: 'date',
    promised: 'date',
  });
  checkStar(retail, 'inventory', ['stocked', 'location', 'as-of'], {
    stocked: 'product',
    location: 'store',
    'as-of': 'date',
  });
  const balance = member(retail, 'on-hand').properties;
  assert.equal(balance['dim:aggregation'].value, 'semi-additive');
  assert.deepEqual(
    balance['dim:additive-over'].items.map((item) => item.value.id),
    ['stocked', 'location'],
  );
  assert.equal(
    member(retail, 'margin').properties['dim:aggregation'].value,
    'non-additive',
  );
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
  const released = structuredClone(snapshot.profile);
  released.version = '1';
  released.selections[0].pack.version = '1.0.0';
  add('no-implicit-upgrade', 'composeModelingProfile', [released, [pack]], {
    '/ok': false,
    '/diagnostics/0/code': 'missing-pack',
  });
  const priorRetail = structuredClone(retail.profile);
  priorRetail.version = '1';
  priorRetail.selections[0].pack.version = '1.1.0';
  add('no-implicit-history', 'composeModelingProfile', [priorRetail, [pack]], {
    '/ok': false,
    '/diagnostics/0/code': 'missing-pack',
  });
  const valid = {
    '/status': 'valid',
    '/semantics/semantics': 'complete',
    '/semantics/diagnostics': [],
  };
  const checkpoint = { snapshot, commands: [] };
  add('order-line', 'assessDocument', [checkpoint, context], valid);
  const invalid = (id, mutate, code, source = snapshot) => {
    const copy = { snapshot: structuredClone(source), commands: [] };
    mutate(copy.snapshot);
    add(id, 'assessDocument', [copy, context], {
      '/status': 'invalid',
      '/semantics/diagnostics/0/code': code,
    });
  };
  const grain = (s) => group(s, 'sale', 'dim:grain-members');
  add(
    'retail',
    'assessDocument',
    [{ snapshot: retail, commands: [] }, context],
    valid,
  );
  invalid(
    'missing-history',
    (s) => (s.constraints = s.constraints.filter((b) => !productHistory(b))),
    'validation.missing-constraint',
    retail,
  );
  for (const role of ['tracked', 'valid-from', 'valid-until', 'current']) {
    invalid(
      'missing-' + role,
      (s) => group(s, 'product', 'dim:' + role).splice(0),
      'validation.role-cardinality',
      retail,
    );
  }
  for (const [id, role, target] of [
    ['version-as-business-id', 'business-id', 'product-key'],
    ['business-id-as-version', 'lookup-key', 'product-id'],
    ['identifier-as-tracked', 'tracked', 'product-id'],
    ['end-as-start', 'valid-from', 'product-until'],
    ['flag-as-end', 'valid-until', 'product-current'],
    ['version-as-flag', 'current', 'product-key'],
  ]) {
    invalid(
      id,
      (s) => (group(s, 'product', 'dim:' + role)[0].id = target),
      'validation.member-type',
      retail,
    );
  }
  invalid(
    'overwrite-as-business-id',
    (s) => (group(s, 'store', 'dim:business-id')[0].id = 'store-name'),
    'validation.member-type',
    retail,
  );
  invalid(
    'overwrite-as-tracked',
    (s) => (member(s, 'product-category').type = 'dim:overwrite-attribute'),
    'validation.member-type',
    retail,
  );
  invalid(
    'foreign-version-key',
    (s) => (group(s, 'product', 'dim:lookup-key')[0].id = 'store-key'),
    'validation.member-owner',
    retail,
  );
  invalid(
    'unversioned-flag',
    (s) => (member(s, 'product-current').owner.id = 'store'),
    'validation.owner-type',
    retail,
  );
  invalid(
    'two-current-flags',
    (s) => {
      s.model.members.push({
        ...member(s, 'product-current'),
        id: 'alternate',
      });
      const flags = group(s, 'product', 'dim:current');
      flags.push({ ...flags[0], id: 'alternate' });
    },
    'validation.role-cardinality',
    retail,
  );
  add(
    'history-unregistered',
    'assessDocument',
    [
      { snapshot: retail, commands: [] },
      {
        ...context,
        validationRules: rules.filter(
          (r) => r.rule.id !== 'dim:type-2-history-shape',
        ),
      },
    ],
    {
      '/status': 'unsupported',
      '/semantics/semantics': 'partial',
      '/semantics/diagnostics/0/code': 'validation.unsupported-rule',
    },
  );
  const stated = structuredClone(retail);
  group(stated, 'inventory', 'dim:grain-members').splice(0);
  add(
    'statement-only',
    'assessDocument',
    [{ snapshot: stated, commands: [] }, context],
    valid,
  );
  for (const [id, target, diagnostic] of [
    ['wrong-fact-role', 'sold', 'validation.member-owner'],
    ['wrong-fact-identifier', 'order', 'validation.member-owner'],
    ['dangling-grain', 'absent', 'model.missing-reference'],
    ['surrogate-as-grain', 'product-key', 'validation.member-type'],
  ]) {
    invalid(
      id,
      (s) => (group(s, 'inventory', 'dim:grain-members')[0].id = target),
      diagnostic,
      retail,
    );
  }
  invalid(
    'invalid-axis',
    (s) =>
      (member(s, 'on-hand').properties['dim:additive-over'].items[0].value.id =
        'on-hand'),
    'validation.reference-target',
    retail,
  );
  invalid(
    'missing-grain',
    (s) =>
      delete s.model.elements.find((e) => e.id === 'sale').properties[
        'dim:grain'
      ],
    'validation.required-property',
  );
  invalid(
    'measure-as-grain',
    (s) => (grain(s)[0].id = 'quantity'),
    'validation.member-type',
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

  const inputs = { packs: [pack], rules };
  const compare = (id, changed, expected, original = snapshot) =>
    add(
      id,
      'compareDocumentSnapshots',
      [
        {
          contractVersion: '1',
          scope: 'semantic-model',
          before: { ...inputs, snapshot: original },
          after: { ...inputs, snapshot: changed },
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

  // In this variant order numbers restart each day. Select one date role,
  // never both just because the references share a target dimension.
  const daily = structuredClone(retail);
  const statement = (s) =>
    s.model.elements.find((e) => e.id === 'sales').properties['dim:grain'];
  statement(daily).value =
    'One line of an order numbered within its order date';
  const selection = group(daily, 'sales', 'dim:grain-members');
  const ordered = group(daily, 'sales', 'dim:roles').find(
    (m) => m.id === 'ordered',
  );
  selection.unshift({ ...ordered });
  const edit = {
    kind: 'edit',
    actor: 'editor',
    source: { id: 'retail-example', revision: '1' },
    modelId: daily.model.id,
    deletionReviews: [],
  };
  add(
    'open-retail',
    'openDocumentSession',
    [{ snapshot: retail, commands: [] }],
    { '/checkpoint/snapshot': retail },
  );
  // The session supports adding a tracked attribute. Converting an existing
  // attribute in place is a separate migration decision.
  const label = {
    ...member(retail, 'product-category'),
    id: 'product-label',
    name: 'Product label',
  };
  const versioned = structuredClone(retail);
  versioned.model.revision = '1';
  versioned.model.members.push(label);
  group(versioned, 'product', 'dim:tracked').push({
    kind: 'member',
    modelId: retail.model.id,
    id: label.id,
  });
  const historyEdit = { ...edit, expectedRevision: '0', nextRevision: '1' };
  const storeName = member(retail, 'store-name');
  add(
    'prevent-conversion',
    'prepareSessionCommand',
    [
      result('open-retail'),
      {
        ...historyEdit,
        id: 'convert-name',
        edits: [
          {
            kind: 'replace-member',
            expected: storeName,
            value: { ...storeName, type: 'dim:attribute' },
          },
        ],
      },
      context,
    ],
    { '/status': 'rejected', '/diagnostics/0/code': 'command.conversion' },
  );
  add(
    'track-label',
    'prepareSessionCommand',
    [
      result('open-retail'),
      {
        ...historyEdit,
        id: 'track-label',
        edits: [
          { kind: 'create-member', value: label },
          {
            kind: 'replace-constraint',
            expected: history(retail),
            value: history(versioned),
          },
        ],
      },
      context,
    ],
    {
      '/status': 'prepared',
      '/assessment/status': 'valid',
      '/candidate/checkpoint/snapshot': versioned,
    },
  );
  const tracked = result('track-label/candidate/checkpoint');
  add('save-history', 'encodeDocument', [tracked, context], {
    '/status': 'encoded',
  });
  add(
    'reopen-history',
    'decodeDocument',
    [result('save-history/bytes'), context],
    {
      '/status': 'decoded',
      '/classification': 'valid',
      '/checkpoint': tracked,
    },
  );
  const updated = result('reopen-history/checkpoint/snapshot');
  compare(
    'history-diff',
    updated,
    {
      ...different,
      '/differences/0/location/path': [
        'element',
        'product',
        pin.id,
        pin.version,
        pin.contractVersion,
        'dim:type-2-history',
      ],
      '/differences/1/kind': 'added',
      '/differences/1/location/path': ['members', label.id],
    },
    retail,
  );
  const shuffled = structuredClone(retail);
  history(shuffled).instance.roles.reverse();
  shuffled.constraints.reverse();
  compare(
    'stable-history-diff',
    updated,
    { '': result('history-diff') },
    shuffled,
  );
  daily.model.revision = '1';
  add(
    'select-order-date',
    'prepareSessionCommand',
    [
      result('open-retail'),
      {
        ...edit,
        id: 'daily-order',
        expectedRevision: '0',
        nextRevision: '1',
        edits: [
          {
            kind: 'set-property',
            target: binding(retail, 'sales').subject,
            property: 'dim:grain',
            expected: { present: true, value: statement(retail) },
            value: { present: true, value: statement(daily) },
          },
          {
            kind: 'replace-constraint',
            expected: binding(retail, 'sales'),
            value: binding(daily, 'sales'),
          },
        ],
      },
      context,
    ],
    {
      '/status': 'prepared',
      '/assessment/status': 'valid',
      '/candidate/checkpoint/snapshot': daily,
    },
  );
  const command = {
    ...edit,
    id: 'rename-date',
    expectedRevision: '1',
    nextRevision: '2',
    edits: [
      {
        kind: 'rename',
        target: ordered,
        expected: 'Order date',
        value: 'Order placed on',
      },
    ],
  };
  const edited = structuredClone(daily);
  edited.model.revision = '2';
  member(edited, 'ordered').name = 'Order placed on';
  add(
    'rename-role',
    'prepareSessionCommand',
    [result('select-order-date/candidate'), command, context],
    {
      '/status': 'prepared',
      '/assessment/status': 'valid',
      '/candidate/checkpoint/snapshot': edited,
    },
  );
  const saved = result('rename-role/candidate/checkpoint');
  add('save-retail', 'encodeDocument', [saved, context], {
    '/status': 'encoded',
  });
  add(
    'reopen-retail',
    'decodeDocument',
    [result('save-retail/bytes'), context],
    {
      '/status': 'decoded',
      '/classification': 'valid',
      '/checkpoint': saved,
    },
  );
  const reopened = result('reopen-retail/checkpoint/snapshot');
  const promised = structuredClone(daily);
  group(promised, 'sales', 'dim:grain-members')[0].id = 'promised';
  compare(
    'different-date-role',
    promised,
    {
      ...different,
      '/differences/0/location/path': [
        'element',
        'sales',
        pin.id,
        pin.version,
        pin.contractVersion,
        'dim:fact-structure',
      ],
    },
    daily,
  );
  compare(
    'role-diff',
    reopened,
    {
      ...different,
      '/differences': [
        {
          kind: 'changed',
          location: {
            modelId: daily.model.id,
            section: 'model',
            path: ['members', 'ordered', 'name'],
          },
          before: 'Order date',
          after: 'Order placed on',
        },
      ],
    },
    daily,
  );
  const permuted = structuredClone(daily);
  permuted.model.members.reverse();
  permuted.constraints.reverse();
  compare('stable-role-diff', reopened, { '': result('role-diff') }, permuted);
  return tests;
}

function checkViews(snapshot, overview) {
  assert.equal(overview.example, 'examples/retail.json');
  assert.deepEqual(overview.presentation.profile, snapshot.profile);
  const expected = {
    'sales-star': ['sales'],
    'inventory-star': ['inventory'],
    constellation: ['sales', 'inventory'],
    details: ['sales', 'inventory'],
  };
  assert.deepEqual(
    overview.views.map((v) => v.id).sort(),
    Object.keys(expected).sort(),
  );
  for (const view of overview.views) {
    const facts = expected[view.id];
    const links = snapshot.model.relationships.filter((r) =>
      facts.includes(r.source.id),
    );
    const nodes = new Set([...facts, ...links.map((r) => r.target.id)]);
    assert.deepEqual(
      view.elements.map((e) => e.target.id).sort(),
      [...nodes].sort(),
    );
    assert.deepEqual(
      view.connectors.map((c) => c.target.id).sort(),
      links.map((r) => r.id).sort(),
    );
    for (const e of view.elements) {
      const fact = facts.includes(e.target.id);
      const bound = overview.notationBindings.find(
        (b) => b.view.id === view.id && b.occurrence.id === e.id,
      );
      const { defaults } = overview.notations.find(
        (n) => n.reference.id === bound.notation.id,
      );
      assert.equal(
        defaults.shape,
        view.id === 'details' ? 'table' : fact ? 'rectangle' : 'ellipse',
      );
      assert.equal(
        defaults.fillToken,
        fact ? 'dim:fact-fill' : 'dim:dimension-fill',
      );
      assert.ok(
        e.accessibility.label.startsWith(fact ? 'Fact, ' : 'Dimension, '),
      );
    }
  }
}
