import assert from 'node:assert/strict';
import contract from './order-lines.odcs.json' with { type: 'json' };

const element = (s, id) => s.model.elements.find((e) => e.id === id);
const member = (s, id) => s.model.members.find((m) => m.id === id);
const value = (item, key) => item.properties['odcs:' + key].value;
const field = (s) => member(s, 'sku').properties;
const rule = (s) => element(s, 'sku-present').properties;
const sla = (s) => member(s, 'delivery-delay').properties;

// Project just the fixture's single table, team, property check and SLA.
// A lost field or changed attachment must break the interchange comparison.
function project(s) {
  const root = element(s, contract.id);
  const table = element(s, 'lines');
  const team = element(s, 'dispatch');
  const check = element(s, 'sku-present');
  const objective = member(s, 'delivery-delay');
  const owned = (parent) =>
    s.model.members.filter((m) => m.owner.id === parent.id);
  assert.equal(value(table, 'contract').id, root.id);
  assert.equal(value(team, 'contract').id, root.id);
  assert.equal(objective.owner.id, root.id);
  return {
    apiVersion: value(root, 'api-version'),
    kind: 'DataContract',
    id: root.id,
    name: root.name,
    version: value(root, 'version'),
    schema: [
      {
        id: table.id,
        name: table.name,
        physicalType: value(table, 'physical-type'),
        properties: owned(table).map((p) => {
          const property = {
            id: p.id,
            name: p.name,
            logicalType: value(p, 'logical-type'),
            physicalType: value(p, 'physical-type'),
            required: value(p, 'required'),
          };
          if (value(check, 'property').id === p.id) {
            property.quality = [
              {
                id: check.id,
                name: check.name,
                type: value(check, 'type'),
                metric: value(check, 'metric'),
                mustBe: value(check, 'must-be'),
              },
            ];
          }
          return property;
        }),
      },
    ],
    slaProperties: [
      {
        id: objective.id,
        property: value(objective, 'property'),
        value: value(objective, 'value'),
        unit: value(objective, 'unit'),
      },
    ],
    team: {
      id: team.id,
      name: team.name,
      members: owned(team).map((m) => ({
        id: m.id,
        name: m.name,
        username: value(m, 'username'),
        role: value(m, 'role'),
      })),
    },
  };
}

// A disposable semantic version extends the vocabulary without new binaries.
export function change(pack) {
  pack.types
    .find((t) => t.id === 'odcs:property')
    .properties.find((p) => p.id === 'odcs:logical-type')
    .value.permittedValues.push('date');
  return '1.2.0-fixture.1';
}

export function cases({ pack, examples, policy }, previous) {
  const snapshot = examples['order-lines'];
  const pin = policy.pack;
  assert.deepEqual(snapshot.profile.selections, [
    { dimension: 'method', pack: pin },
  ]);
  assert.deepEqual(policy.rules, []);
  assert.deepEqual(pack.requires, []);
  assert.deepEqual(project(snapshot), contract);
  const context = {
    packs: [pack],
    validationRules: [],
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
  const releasedProfile = structuredClone(snapshot.profile);
  releasedProfile.selections[0].pack.version = '1.0.0';
  add(
    'no-implicit-upgrade',
    'composeModelingProfile',
    [releasedProfile, [pack]],
    {
      '/ok': false,
      '/diagnostics/0/code': 'missing-pack',
    },
  );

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
  assess('order-lines', snapshot);
  const reject = (id, mutate, code = 'validation.scalar-value') => {
    const s = structuredClone(snapshot);
    mutate(s);
    assess(id, s, invalid(code));
  };
  reject(
    'other-standard-version',
    (s) =>
      (element(s, contract.id).properties['odcs:api-version'].value = 'v3.1.0'),
  );
  reject(
    'no-contract-version',
    (s) => delete element(s, contract.id).properties['odcs:version'],
    'validation.required-property',
  );
  reject(
    'wrong-contract',
    (s) => (value(element(s, 'lines'), 'contract').id = 'dispatch'),
    'validation.reference-target',
  );
  reject(
    'wrong-schema',
    (s) => (member(s, 'sku').owner.id = 'dispatch'),
    'validation.owner-type',
  );
  reject(
    'missing-physical-type',
    (s) => delete member(s, 'weight').properties['odcs:physical-type'],
    'validation.required-property',
  );
  reject(
    'missing-requiredness',
    (s) => delete member(s, 'weight').properties['odcs:required'],
    'validation.required-property',
  );
  reject(
    'measurement-as-logical-type',
    (s) => (member(s, 'weight').properties['odcs:logical-type'].value = 1.25),
  );
  reject(
    'physical-as-logical',
    (s) => (field(s)['odcs:logical-type'].value = 'VARCHAR'),
  );
  reject('text-required', (s) => (field(s)['odcs:required'].value = 'true'));
  reject(
    'schema-metric-on-property',
    (s) => (rule(s)['odcs:metric'].value = 'rowCount'),
  );
  reject('nonzero-null-count', (s) => (rule(s)['odcs:must-be'].value = 1));
  reject(
    'quality-on-owner',
    (s) => (value(element(s, 'sku-present'), 'property').id = 'duty-lead'),
    'validation.reference-target',
  );
  // Core integrity fails before the Method Pack can assess target types.
  const broken = structuredClone(snapshot);
  value(element(broken, 'sku-present'), 'property').id = 'unknown';
  assess('broken-property', broken, {
    ...invalid('model.missing-reference'),
    '/semantics/semantics': 'not-run',
  });
  assess('repeat-diagnostic', broken, { '': result('broken-property') });
  reject(
    'missing-value',
    (s) => delete sla(s)['odcs:value'],
    'validation.required-property',
  );
  reject('negative-latency', (s) => (sla(s)['odcs:value'].value = -1));
  reject('wrong-unit', (s) => (sla(s)['odcs:unit'].value = 'min'));
  reject('minutes', (s) => {
    sla(s)['odcs:unit'].value = 'min';
    sla(s)['odcs:value'].value = 120;
  });
  reject(
    'missing-username',
    (s) => delete member(s, 'duty-lead').properties['odcs:username'],
    'validation.required-property',
  );
  reject(
    'non-owner',
    (s) => (member(s, 'duty-lead').properties['odcs:role'].value = 'observer'),
  );
  const date = structuredClone(snapshot);
  field(date)['odcs:logical-type'].value = 'date';
  field(date)['odcs:physical-type'].value = 'DATE';
  assess(
    'date-domain',
    date,
    previous ? valid : invalid('validation.scalar-value'),
  );

  const revised = structuredClone(snapshot);
  element(revised, contract.id).properties['odcs:version'].value = '1.1.0';
  sla(revised)['odcs:value'].value = 1;
  const next = structuredClone(contract);
  next.version = '1.1.0';
  next.slaProperties[0].value = 1;
  assert.deepEqual(project(revised), next);
  assess('tighter-latency', revised);
  const before = { snapshot, packs: [pack], rules: [] };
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
  // Change only the logical declaration. Physical SQL types stay opaque.
  for (const [id, from, to] of [
    ['line-key', 'integer', 'number'],
    ['weight', 'number', 'string'],
  ]) {
    const changed = structuredClone(snapshot);
    member(changed, id).properties['odcs:logical-type'].value = to;
    assess(id + '-as-' + to, changed);
    compare(from + '-to-' + to, changed, {
      '/status': 'different',
      '/coverage/status': 'complete',
      '/differences': [
        {
          kind: 'changed',
          location: {
            modelId: snapshot.model.id,
            section: 'model',
            path: ['members', id, 'properties', 'odcs:logical-type'],
          },
          before: { kind: 'scalar', value: from },
          after: { kind: 'scalar', value: to },
        },
      ],
    });
  }
  compare('contract-revision', revised, {
    '/status': 'different',
    '/coverage/status': 'complete',
    '/differences': [
      {
        kind: 'changed',
        location: {
          modelId: snapshot.model.id,
          section: 'model',
          path: ['elements', contract.id, 'properties', 'odcs:version'],
        },
        before: { kind: 'scalar', value: '1.0.0' },
        after: { kind: 'scalar', value: '1.1.0' },
      },
      {
        kind: 'changed',
        location: {
          modelId: snapshot.model.id,
          section: 'model',
          path: ['members', 'delivery-delay', 'properties', 'odcs:value'],
        },
        before: { kind: 'scalar', value: 2 },
        after: { kind: 'scalar', value: 1 },
      },
    ],
  });
  const reordered = structuredClone(revised);
  reordered.model.members.reverse();
  reordered.model.elements.reverse();
  compare('stable-diff', reordered, { '': result('contract-revision') });
  const renamed = structuredClone(snapshot);
  member(renamed, 'sku').name = 'item_code';
  assess('stable-quality-reference', renamed);
  compare('rename', renamed, {
    '/status': 'different',
    '/coverage/status': 'complete',
    '/differences': [
      {
        kind: 'changed',
        location: {
          modelId: snapshot.model.id,
          section: 'model',
          path: ['members', 'sku', 'name'],
        },
        before: 'product_code',
        after: 'item_code',
      },
    ],
  });
  const checkpoint = { snapshot, commands: [] };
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

// Verify the installed document sections against the original retail feed.
export function checkView({ kind, sections, links, resolve }) {
  assert.equal(kind, 'document');
  const rows = (type, role) => {
    const section = sections.find((s) => s.type === 'odcs:' + type);
    assert.equal(section.role, role);
    return section.rows;
  };
  const [header] = rows('contract', 'summary');
  assert.equal(header.target.id, contract.id);
  assert.equal(value(header, 'version'), contract.version);
  assert.equal(value(header, 'api-version'), contract.apiVersion);
  const [table] = rows('schema', 'detail');
  assert.equal(resolve(value(table, 'contract')), header);
  const fields = rows('property', 'grid');
  assert.deepEqual(
    fields.map((f) => f.target.id),
    ['line-key', 'sku', 'weight'],
  );
  for (const field of fields) assert.equal(resolve(field.links.owner), table);
  const [quality] = rows('quality', 'grid');
  const check = links.find((l) => l.from === quality);
  assert.equal(check.field.link, 'navigate');
  assert.equal(check.to.target.id, 'sku');
  assert.equal(value(quality, 'must-be'), 0);
  const [objective] = rows('sla', 'grid');
  assert.equal(resolve(objective.links.owner), header);
  assert.deepEqual(
    ['property', 'value', 'unit'].map((k) => value(objective, k)),
    ['latency', 2, 'h'],
  );
  const [team] = rows('team', 'detail');
  assert.equal(resolve(value(team, 'contract')), header);
  const [owner] = rows('owner', 'grid');
  assert.equal(resolve(owner.links.owner), team);
  assert.equal(value(owner, 'username'), 'dispatch-lead');
  return [
    { kind: 'rename', target: check.to.target, value: 'item_code' },
    {
      kind: 'property',
      target: objective.target,
      property: 'odcs:value',
      value: { present: true, value: { kind: 'scalar', value: 1 } },
    },
  ];
}
