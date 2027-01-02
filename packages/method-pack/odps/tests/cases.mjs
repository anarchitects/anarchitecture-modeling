import assert from 'node:assert/strict';
import product from './dispatch.odps.json' with { type: 'json' };

const element = (s, id) => s.model.elements.find((e) => e.id === id);
const member = (s, id) => s.model.members.find((m) => m.id === id);
const value = (item, key) => item.properties['odps:' + key].value;
const inputs = (s) => member(s, 'batches-out').properties['odps:inputs'].items;
const group = (s, role) =>
  s.constraints
    .find((b) => b.subject.id === product.id)
    .instance.roles.find((r) => r.role === 'odps:' + role).group.members;

// Project the downstream product only. The supplier is identified by the
// owner of the source output, not by guessing from a port or contract name.
function project(s) {
  const root = element(s, product.id);
  const owned = (type) =>
    s.model.members.filter(
      (m) => m.owner.id === root.id && m.type === 'odps:' + type,
    );
  const contract = (output) => element(s, value(output, 'contract').id);
  const upstream = (input) => {
    const source = member(s, value(input, 'source').id);
    assert.equal(source.owner.id, 'sales');
    return contract(source);
  };
  const port = (m, c) => ({
    id: m.id,
    name: m.name,
    contractId: c.id,
    version: value(c, 'version'),
  });
  return {
    apiVersion: value(root, 'api-version'),
    kind: 'DataProduct',
    id: root.id,
    name: root.name,
    version: value(root, 'version'),
    status: value(root, 'status'),
    inputPorts: owned('input').map((m) => port(m, upstream(m))),
    outputPorts: owned('output').map((m) => ({
      ...port(m, contract(m)),
      inputContracts: m.properties['odps:inputs'].items.map((ref) => {
        const input = member(s, ref.value.id);
        assert.equal(input.owner.id, root.id);
        const c = upstream(input);
        return { id: c.id, version: value(c, 'version') };
      }),
    })),
    team: {
      name: value(root, 'team'),
      members: owned('owner').map((m) => ({
        id: m.id,
        name: m.name,
        username: value(m, 'username'),
        role: value(m, 'role'),
      })),
    },
  };
}

export function change(pack) {
  pack.types
    .find((t) => t.id === 'odps:product')
    .properties.find((p) => p.id === 'odps:status')
    .value.permittedValues.push('retired');
  return '1.1.0';
}

export function cases({ pack, examples, policy }, previous) {
  const snapshot = examples['dispatch'];
  const pin = policy.pack;
  assert.deepEqual(snapshot.profile.selections, [
    { dimension: 'method', pack: pin },
  ]);
  const rules = policy.rules.map((rule) => ({ pack: pin, rule }));
  assert.deepEqual(pack.requires, []);
  assert.deepEqual(project(snapshot), product);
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

  const valid = {
    '/status': 'valid',
    '/semantics/semantics': 'complete',
    '/semantics/diagnostics': [],
  };
  const invalid = (code) => ({
    '/status': 'invalid',
    '/semantics/semantics': 'complete',
    '/semantics/diagnostics/0/code': code,
  });
  const assess = (id, s, expect = valid) =>
    add(id, 'assessDocument', [{ snapshot: s, commands: [] }, context], expect);
  assess('dispatch', snapshot);
  const retail = examples['sales-analytics'];
  assert.deepEqual(retail.profile, snapshot.profile);
  assess('sales-analytics', retail);
  const analytics = { snapshot: retail, commands: [] };
  add('encode-retail', 'encodeDocument', [analytics, context], {
    '/status': 'encoded',
  });
  add(
    'reopen-retail',
    'decodeDocument',
    [result('encode-retail/bytes'), context],
    {
      '/status': 'decoded',
      '/classification': 'valid',
      '/checkpoint': analytics,
    },
  );
  const reject = (id, mutate, code = 'validation.scalar-value') => {
    const s = structuredClone(snapshot);
    mutate(s);
    assess(id, s, invalid(code));
  };
  reject(
    'other-standard',
    (s) =>
      (element(s, 'dispatch').properties['odps:api-version'].value = 'v1.0.0'),
  );
  reject(
    'other-contract-standard',
    (s) =>
      (element(s, 'orders-vendor-feed').properties['odps:api-version'].value =
        'v3.1.0'),
  );
  reject(
    'no-contract-version',
    (s) => delete element(s, 'orders-vendor-feed').properties['odps:version'],
    'validation.required-property',
  );
  reject(
    'no-team',
    (s) => delete element(s, 'dispatch').properties['odps:team'],
    'validation.required-property',
  );
  reject(
    'no-username',
    (s) => delete member(s, 'dispatch-lead').properties['odps:username'],
    'validation.required-property',
  );
  reject(
    'wrong-role',
    (s) =>
      (member(s, 'dispatch-lead').properties['odps:role'].value = 'observer'),
  );
  reject(
    'missing-structure',
    (s) => s.constraints.pop(),
    'validation.missing-constraint',
  );
  reject(
    'no-output',
    (s) => group(s, 'outputs').pop(),
    'validation.role-cardinality',
  );
  reject(
    'no-owner',
    (s) => group(s, 'owners').pop(),
    'validation.role-cardinality',
  );
  reject(
    'borrowed-output',
    (s) => (group(s, 'outputs')[0].id = 'orders-out'),
    'validation.member-owner',
  );
  reject(
    'borrowed-owner',
    (s) => (group(s, 'owners')[0].id = 'sales-lead'),
    'validation.member-owner',
  );
  reject(
    'duplicate-output',
    (s) => group(s, 'outputs').push(group(s, 'outputs')[0]),
    'validation.duplicate-member',
  );
  reject(
    'input-as-output',
    (s) => (group(s, 'outputs')[0].id = 'orders-in'),
    'validation.member-type',
  );
  reject(
    'missing-contract',
    (s) => delete member(s, 'orders-out').properties['odps:contract'],
    'validation.required-property',
  );
  reject(
    'product-as-contract',
    (s) => (value(member(s, 'orders-out'), 'contract').id = 'sales'),
    'validation.reference-target',
  );
  reject(
    'missing-source',
    (s) => delete member(s, 'orders-in').properties['odps:source'],
    'validation.required-property',
  );
  reject(
    'source-is-input',
    (s) => (value(member(s, 'orders-in'), 'source').id = 'orders-in'),
    'validation.reference-target',
  );
  reject(
    'dependency-is-output',
    (s) => (inputs(s)[0].value.id = 'orders-out'),
    'validation.reference-target',
  );
  reject(
    'wrong-port-owner',
    (s) => (member(s, 'orders-in').owner.id = 'orders-vendor-feed'),
    'validation.owner-type',
  );

  for (const [id, ref] of [
    ['contract', (s) => value(member(s, 'orders-out'), 'contract')],
    ['source', (s) => value(member(s, 'orders-in'), 'source')],
    ['dependency', (s) => inputs(s)[0].value],
  ]) {
    const broken = structuredClone(snapshot);
    ref(broken).id = 'absent';
    assess('dangling-' + id, broken, {
      ...invalid('model.missing-reference'),
      '/semantics/semantics': 'not-run',
    });
    assess('repeat-' + id, broken, { '': result('dangling-' + id) });
  }
  const checkpoint = { snapshot, commands: [] };
  add(
    'unregistered-rule',
    'assessDocument',
    [checkpoint, { ...context, validationRules: [] }],
    {
      '/status': 'unsupported',
      '/semantics/semantics': 'partial',
      '/semantics/diagnostics/0/code': 'validation.unsupported-rule',
    },
  );
  const retired = structuredClone(snapshot);
  element(retired, product.id).properties['odps:status'].value = 'retired';
  assess(
    'retired-status',
    retired,
    previous ? valid : invalid('validation.scalar-value'),
  );

  const before = { snapshot, packs: [pack], rules };
  const compare = (id, after, expect) =>
    add(
      id,
      'compareDocumentSnapshots',
      [
        {
          contractVersion: '1',
          scope: 'semantic-model',
          before,
          after: { ...before, snapshot: after },
        },
      ],
      expect,
    );
  const difference = (path, oldValue, newValue) => ({
    '/status': 'different',
    '/coverage/status': 'complete',
    '/differences': [
      {
        kind: 'changed',
        location: { modelId: snapshot.model.id, section: 'model', path },
        before: oldValue,
        after: newValue,
      },
    ],
  });
  const renamed = structuredClone(snapshot);
  member(renamed, 'orders-out').name = 'Accepted lines';
  assess('stable-port', renamed);
  assert.deepEqual(project(renamed), product);
  compare(
    'rename',
    renamed,
    difference(
      ['members', 'orders-out', 'name'],
      'Confirmed lines',
      'Accepted lines',
    ),
  );

  // The host still needs to check whether this external contract exists.
  const revised = structuredClone(snapshot);
  element(revised, 'orders-vendor-feed').properties['odps:version'].value =
    '9.0.0';
  assess('unverified-version', revised);
  const changed = project(revised);
  assert.equal(changed.inputPorts[0].version, '9.0.0');
  assert.equal(changed.outputPorts[0].inputContracts[0].version, '9.0.0');
  compare(
    'contract-version',
    structuredClone(revised),
    difference(
      ['elements', 'orders-vendor-feed', 'properties', 'odps:version'],
      { kind: 'scalar', value: '1.0.0' },
      { kind: 'scalar', value: '9.0.0' },
    ),
  );
  revised.model.members.reverse();
  revised.model.elements.reverse();
  revised.constraints.reverse();
  compare('stable-diff', revised, { '': result('contract-version') });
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

// Only components appear on the topology. A source reference points
// upstream, so its target is the provider, not the consuming input.
export function checkView({ kind, sections, links, connections, resolve }) {
  assert.equal(kind, 'topology');
  const rows = (role) =>
    sections.filter((s) => s.role === role).flatMap((s) => s.rows);
  const components = rows('component');
  const retail = components[0].target.modelId === 'retail-network';
  assert.deepEqual(
    components.map((c) => c.label),
    ['Order capture', retail ? 'Sales Analytics' : 'Dispatch planning'],
  );
  assert.equal(connections.length, 1);
  const [{ output, input }] = connections;
  assert.deepEqual(rows('input'), [input]);
  assert.equal(output.target.id, 'orders-out');
  assert.equal(input.target.id, 'orders-in');
  assert.equal(resolve(output.links.owner), components[0]);
  assert.equal(resolve(input.links.owner), components[1]);
  const [dependency] = links.filter((l) => l.field.link === 'dependencies');
  assert.equal(dependency.to, input);
  assert.equal(resolve(dependency.from.links.owner), components[1]);
  assert.deepEqual(rows('output'), [output, dependency.from]);
  const badges = links.filter((l) => l.field.link === 'local-version');
  assert.deepEqual(
    badges.map(({ from, to, field }) => [
      from.target.id,
      to.target.id,
      to.properties[field.versionProperty].value,
    ]),
    [
      ['orders-out', 'orders-vendor-feed', '1.0.0'],
      retail
        ? ['summary-out', 'sales-summary', '1.0.1']
        : ['batches-out', 'dispatch-batches', '2.1.0'],
    ],
  );
  assert.equal(value(components[1], 'status'), 'active');
  assert.equal(value(components[1], 'version'), retail ? '1.2.0' : '1.0.0');
  assert.ok(
    rows('detail').some(
      (row) =>
        row.type.id === 'odps:owner' &&
        resolve(row.links.owner) === components[1],
    ),
  );
  return [
    { kind: 'rename', target: output.target, value: 'Accepted lines' },
    {
      kind: 'property',
      target: badges[0].to.target,
      property: badges[0].field.versionProperty,
      value: { present: true, value: { kind: 'scalar', value: '9.0.0' } },
    },
  ];
}
