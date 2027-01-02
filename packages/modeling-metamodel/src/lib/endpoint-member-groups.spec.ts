import {
  createElementId,
  createMemberId,
  createModel,
  createModelId,
  createModelRevision,
  createRelationshipId,
  type MemberReference,
} from '@anarchitects/modeling-core';
import {
  compareDocumentSnapshots,
  decodeDocument,
  encodeDocument,
  openDocumentSession,
  prepareSessionCommand,
  validateModel,
  type DocumentContext,
  type DocumentSnapshot,
  type ModelingPackDefinition,
  type RuleReference,
} from '../index.js';

function fixture(version = '1') {
  const base = createModel('orders', 'Orders', { id: 'pairs', version: '1' });
  const pack = { id: 'pairs', version: '1', contractVersion: '1' };
  const table = { kind: 'element', id: 'pair:table', pack } as const;
  const field = { kind: 'member', id: 'pair:field', pack } as const;
  const definition = { pack, id: 'pair:columns' } as const;
  const rule: RuleReference = {
    id: 'pair:correspondence',
    version: '1',
    operator: { id: 'foundation:endpoint-member-groups', version },
  };
  const role = (id: 'foundation:source' | 'foundation:target') => ({
    id,
    ordered: true,
    distinct: true,
    cardinality: { min: 1, max: 2 },
    memberTypes: [field],
  });
  const roles = [role('foundation:source'), role('foundation:target')];
  const schema: ModelingPackDefinition = {
    ...pack,
    displayName: 'Paired fields',
    implementation: 'scaffold',
    dimensions: ['method'],
    requires: [],
    conflicts: [],
    extensions: [],
    types: [
      { kind: table.kind, id: table.id, properties: [], constraints: [] },
      ...[field.id, 'pair:other' as const].map((id) => ({
        kind: field.kind,
        id,
        owners: [table],
        properties: [],
        constraints: [],
      })),
      {
        kind: 'relationship',
        id: 'pair:link',
        properties: [],
        constraints: [definition],
        endpointPairs: [
          {
            source: { role: 'pair:detail', types: [table] },
            target: { role: 'pair:order', types: [table] },
          },
        ],
      },
    ],
    constraints: [{ id: definition.id, mandatory: true, roles, rule }],
  };
  const tables = ['OrderDetail', 'Order', 'ArchiveOrder'].map((id) => ({
    kind: 'element' as const,
    modelId: base.id,
    id: createElementId(id),
  }));
  const subject = {
    kind: 'relationship' as const,
    modelId: base.id,
    id: createRelationshipId('link'),
  };
  const model = {
    ...base,
    elements: tables.map(({ id }) => ({
      id,
      name: id,
      type: table.id,
      container: { kind: 'model' as const, id: base.id },
      properties: {},
    })),
    members: tables.flatMap((owner) =>
      ['CompanyId', 'OrderId'].map((name) => ({
        owner,
        name,
        id: createMemberId(owner.id + '-' + name),
        type: field.id as string,
        properties: {},
      })),
    ),
    relationships: [
      {
        id: subject.id,
        type: 'pair:link' as const,
        source: tables[0],
        target: tables[1],
        properties: {},
      },
    ],
  };
  const members = model.members.map(
    ({ id }): MemberReference => ({ kind: 'member', modelId: base.id, id }),
  );
  const source = members.slice(0, 2);
  const target = members.slice(2, 4);
  const binding = {
    subject,
    instance: {
      definition,
      parameters: {},
      // Bind by role identity, in the opposite order to the declarations.
      roles: [
        { role: roles[1].id, group: { members: target } },
        { role: roles[0].id, group: { members: source } },
      ],
    },
  };
  const snapshot: DocumentSnapshot = {
    model,
    profile: { ...base.profile, selections: [{ dimension: 'method', pack }] },
    constraints: [binding],
    views: [],
    extensions: [],
    notationBindings: [],
    applied: [],
    baselines: [],
  };
  const rules = [{ pack, rule }];
  const packs = [schema];
  const context: DocumentContext = {
    packs,
    validationRules: rules,
    defaultRules: [],
    notations: [],
    theme: { id: 'example', tokens: {} },
  };
  const validate = () =>
    validateModel({
      model,
      profile: snapshot.profile,
      registry: packs,
      rules,
      constraints: [binding],
    });
  const compare = (after: DocumentSnapshot) =>
    compareDocumentSnapshots({
      contractVersion: '1',
      scope: 'semantic-model',
      before: { snapshot, packs, rules },
      after: { snapshot: after, packs, rules },
    });
  return {
    snapshot,
    context,
    model,
    binding,
    source,
    target,
    members,
    rule,
    roles,
    rules,
    validate,
    compare,
  };
}

describe('ordered endpoint member groups', () => {
  it('preserves positional correspondence through rename and codec reopen', () => {
    const { snapshot, context, target, validate, compare } = fixture();
    expect(validate()).toMatchObject({
      status: 'valid',
      semantics: 'complete',
    });
    const saved = structuredClone(snapshot.constraints);
    const changed = prepareSessionCommand(
      openDocumentSession({ snapshot, commands: [] }),
      {
        kind: 'edit',
        id: 'rename',
        modelId: snapshot.model.id,
        expectedRevision: snapshot.model.revision,
        nextRevision: createModelRevision('next'),
        actor: 'example',
        source: { id: 'test', revision: '1' },
        deletionReviews: [],
        edits: [
          {
            kind: 'rename',
            target: target[1],
            expected: 'OrderId',
            value: 'OrderNumber',
          },
        ],
      },
      context,
    );
    if (changed.status !== 'prepared') throw new Error(JSON.stringify(changed));
    const encoded = encodeDocument(changed.candidate.checkpoint, context);
    if (encoded.status !== 'encoded') throw new Error(JSON.stringify(encoded));
    const decoded = decodeDocument(encoded.bytes, context);
    if (decoded.status !== 'decoded') throw new Error(JSON.stringify(decoded));
    const reopened = decoded.checkpoint.snapshot;
    expect(reopened.model.members[3].name).toBe('OrderNumber');
    expect(reopened.constraints).toEqual(saved);
    const renamed = compare(reopened);
    expect(renamed.diagnostics).toEqual([]);
    expect(renamed.differences.map((d) => d.location.path)).toEqual([
      ['members', target[1].id, 'name'],
    ]);
  });

  it('ignores role order but compares member order within each role', () => {
    const { compare } = fixture();
    const other = fixture();
    other.binding.instance.roles.reverse();
    expect(compare(other.snapshot).status).toBe('equivalent');
    other.target.reverse();
    expect(other.validate().status).toBe('valid');
    expect(compare(other.snapshot)).toMatchObject({
      status: 'different',
      coverage: { status: 'complete' },
      differences: [
        {
          location: {
            section: 'constraints',
            path: ['relationship', 'link', 'pairs', '1', '1', 'pair:columns'],
          },
        },
      ],
    });
  });

  it.each([
    ['same-type owner', 'validation.member-owner', (f: Case) => f.members[5]],
    [
      'missing',
      'model.missing-reference',
      (f: Case) => ({ ...f.target[1], id: createMemberId('absent') }),
    ],
    [
      'foreign',
      'model.foreign-reference',
      (f: Case) => ({ ...f.target[1], modelId: createModelId('foreign') }),
    ],
    ['duplicate', 'validation.duplicate-member', (f: Case) => f.target[0]],
  ] as const)(
    'reports a %s member with position and exact rule',
    (_, code, replace) => {
      const f = fixture();
      f.target[1] = replace(f);
      const result = f.validate();
      expect(result.status).toBe('invalid');
      expect(result.diagnostics[0]).toMatchObject({
        code,
        location: {
          entity: f.binding.subject,
          path: [
            'constraints',
            0,
            'instance',
            'roles',
            0,
            'group',
            'members',
            1,
          ],
        },
        provenance: { constraint: f.binding.instance.definition, rule: f.rule },
      });
    },
  );

  it('checks both owners and allows a relationship back to the same endpoint', () => {
    const { source, target, model, validate } = fixture();
    const link = model.relationships[0];
    [link.source, link.target] = [link.target, link.source];
    const swapped = validate();
    expect(swapped.status).toBe('invalid');
    expect(swapped.diagnostics.map((d) => d.code)).toEqual(
      Array(4).fill('validation.member-owner'),
    );
    link.source = link.target;
    target.splice(0, 2, ...source);
    expect(validate().status).toBe('valid');
  });

  it('checks equal lengths independently of bounds and locates the first unpaired position', () => {
    const { target, validate } = fixture();
    target.pop();
    expect(validate().diagnostics).toMatchObject([
      {
        code: 'validation.endpoint-group-length',
        location: {
          path: [
            'constraints',
            0,
            'instance',
            'roles',
            1,
            'group',
            'members',
            1,
          ],
        },
      },
    ]);
    target.pop();
    expect(validate().diagnostics.map((d) => d.code)).toContain(
      'validation.role-cardinality',
    );
  });

  it('respects declared member types and per-role distinctness', () => {
    const { roles, target, model, validate } = fixture();
    target[1] = target[0];
    roles[1].distinct = false;
    expect(validate().status).toBe('valid');
    model.members[2].type = 'pair:other';
    expect(validate().diagnostics.map((d) => d.code)).toEqual([
      'validation.member-type',
      'validation.member-type',
    ]);
  });

  it('requires both named roles exactly once', () => {
    const { binding, validate } = fixture();
    const roles = binding.instance.roles;
    roles.pop();
    expect(validate().diagnostics.map((d) => d.code)).toEqual([
      'validation.missing-role',
    ]);
    roles.push(roles[0]);
    expect(validate().diagnostics.map((d) => d.code)).toEqual([
      'validation.duplicate-role',
      'validation.missing-role',
    ]);
  });

  it('does not silently accept additional pairing semantics', () => {
    const { binding, validate } = fixture();
    binding.instance.parameters = {
      'pair:extra': { kind: 'scalar', value: true },
    };
    expect(validate()).toMatchObject({
      status: 'unsupported',
      semantics: 'partial',
      diagnostics: [{ code: 'validation.unsupported-parameters' }],
    });
  });

  it('keeps unregistered and unknown operator versions incomplete', () => {
    const absent = fixture();
    absent.rules.length = 0;
    for (const f of [absent, fixture('2')]) {
      expect(f.validate()).toMatchObject({
        status: 'unsupported',
        semantics: 'partial',
        diagnostics: [{ code: 'validation.unsupported-rule' }],
      });
      expect(f.compare(f.snapshot).coverage.status).not.toBe('complete');
    }
  });
});
type Case = ReturnType<typeof fixture>;

describe('target-member-group v1', () => {
  it.each([
    'foundation:target-member-group',
    'foundation:fixed-target-member-group',
  ] as const)('checks the selected target sequence with %s', (operator) => {
    const { snapshot, binding, target, model, context, roles, rule } =
      fixture();
    const pack = binding.instance.definition.pack;
    const base = context.packs[0];
    const identity = { pack, id: 'pair:identity' } as const;
    const keyRule = {
      id: 'pair:identity-shape',
      version: '1',
      operator: { id: 'foundation:member-group', version: '1' },
    } as const;
    const matchRule = {
      ...rule,
      operator: { id: operator, version: '1' },
    } as const;
    const fixed = operator === 'foundation:fixed-target-member-group';
    const sourceType = {
      ...roles[0].memberTypes[0],
      id: 'pair:other',
    } as const;
    const sourceRole = { ...roles[0], memberTypes: [sourceType] };
    if (fixed) {
      for (const column of model.members.slice(0, 2))
        column.type = sourceType.id;
    }
    const schema: ModelingPackDefinition = {
      ...base,
      types: base.types.map((t) =>
        t.kind === 'element' ? { ...t, constraints: [identity] } : t,
      ),
      constraints: [
        {
          ...base.constraints[0],
          rule: matchRule,
          roles: fixed ? [sourceRole, roles[1]] : roles,
        },
        {
          id: identity.id,
          mandatory: false,
          rule: keyRule,
          roles: [{ ...roles[0], id: 'pair:columns' }],
        },
      ],
    };
    const parameters = {
      'foundation:targetConstraint': { kind: 'scalar', value: identity.id },
      'foundation:targetRole': { kind: 'scalar', value: 'pair:columns' },
    } as const;
    const constraints = [
      { ...binding, instance: { ...binding.instance, parameters } },
      {
        subject: model.relationships[0].target,
        instance: {
          definition: identity,
          parameters: {},
          roles: [{ role: 'pair:columns', group: { members: [...target] } }],
        },
      },
    ] as const;
    const rules = [keyRule, matchRule].map((rule) => ({ pack, rule }));
    const validate = () =>
      validateModel({
        model,
        profile: snapshot.profile,
        registry: [schema],
        rules,
        constraints,
      });
    expect(validate()).toMatchObject({
      status: 'valid',
      semantics: 'complete',
    });
    if (fixed) {
      model.members[1].type = 'pair:field';
      expect(validate()).toMatchObject({
        status: 'invalid',
        diagnostics: [{ code: 'validation.member-type' }],
      });
      model.members[1].type = sourceType.id;
    }
    target.reverse();
    expect(validate()).toMatchObject({
      status: 'invalid',
      diagnostics: [
        {
          code: 'validation.target-group',
          location: {
            entity: binding.subject,
            path: [
              'constraints',
              0,
              'instance',
              'roles',
              0,
              'group',
              'members',
            ],
          },
          provenance: { rule: matchRule },
        },
      ],
    });
  });
});
