import {
  composeModelingProfile,
  resolveTypeDefinition,
  type ModelingPackDefinition,
  type ModelingProfileDefinition,
  type PackReference,
} from '../index.js';

const modulePin = { id: 'demo:base', version: '2', contractVersion: '1' };
const extensionPin = {
  id: 'demo:review',
  version: '4',
  contractVersion: '1.1',
};
const target = { pack: modulePin, kind: 'element', id: 'base:item' } as const;
const second = { ...target, id: 'base:second' } as const;
const scalar = {
  id: 'review:state',
  required: true,
  value: { kind: 'scalar', valueType: 'string' },
} as const;
const note = { ...scalar, id: 'review:note' } as const;
const shared = {
  displayName: 'Synthetic schema',
  implementation: 'scaffold',
  types: [],
  constraints: [],
  extensions: [],
  conflicts: [],
  requires: [],
} as const;
const base: ModelingPackDefinition = {
  ...shared,
  ...modulePin,
  dimensions: ['method'],
  types: [target, second].map((t) => ({
    kind: t.kind,
    id: t.id,
    properties: [{ ...scalar, id: 'base:required' }],
    constraints: [],
  })),
};
const libraryPin = { id: 'demo:library', version: '1', contractVersion: '1' };
const library: ModelingPackDefinition = {
  ...shared,
  ...libraryPin,
  dimensions: ['target'],
  types: [{ kind: 'element', id: 'lib:role', properties: [], constraints: [] }],
};
const declaration = { targets: [second, target], properties: [scalar, note] };
const extension: ModelingPackDefinition = {
  ...shared,
  ...extensionPin,
  dimensions: ['provenance'],
  additiveProfile: declaration,
  requires: [modulePin, libraryPin],
};
const profile: ModelingProfileDefinition = {
  id: 'demo:profile',
  version: '1',
  selections: [
    { dimension: 'method', pack: modulePin },
    { dimension: 'provenance', pack: extensionPin },
    { dimension: 'target', pack: libraryPin },
  ],
};
const compose = (extra: Partial<ModelingPackDefinition> = {}, owner = base) =>
  composeModelingProfile(profile, [owner, library, { ...extension, ...extra }]);

describe('opt-in additive profile composition', () => {
  it('uses the same bound definitions in either order and preserves both input manifests', () => {
    const before = structuredClone([base, extension, profile]);
    const result = compose();
    const permuted = composeModelingProfile(
      { ...profile, selections: [...profile.selections].reverse() },
      [
        {
          ...extension,
          requires: [...extension.requires].reverse(),
          additiveProfile: {
            targets: [...declaration.targets].reverse(),
            properties: [...declaration.properties].reverse(),
          },
        },
        library,
        base,
      ],
    );
    expect(permuted).toEqual(result);
    if (!result.ok) throw new Error(JSON.stringify(result));
    for (const binding of [target, second]) {
      const resolved = resolveTypeDefinition(result.value, binding);
      expect(resolved).toMatchObject({
        ok: true,
        value: {
          kind: 'element',
          id: binding.id,
          properties: [
            { id: 'base:required', required: true },
            { id: note.id },
            { id: scalar.id },
          ],
        },
      });
    }
    expect(
      resolveTypeDefinition(result.value, { ...target, pack: extensionPin }).ok,
    ).toBe(false);
    expect([base, extension, profile]).toEqual(before);
    expect(
      composeModelingProfile(result.value.profile, result.value.packs),
    ).toEqual(result);
  });

  it.each([
    [
      'empty binding',
      { additiveProfile: { ...declaration, targets: [] } },
      'invalid-definition',
    ],
    [
      'missing target',
      {
        additiveProfile: {
          ...declaration,
          targets: [{ ...target, id: 'base:absent' }],
        },
      },
      'missing-definition',
    ],
    [
      'wrong kind',
      {
        additiveProfile: {
          ...declaration,
          targets: [{ ...target, kind: 'member' }],
        },
      },
      'missing-definition',
    ],
    [
      'stale target',
      {
        additiveProfile: {
          ...declaration,
          targets: [{ ...target, pack: { ...modulePin, version: '1' } }],
        },
      },
      'missing-definition',
    ],
    [
      'missing registration',
      { requires: [{ ...modulePin, version: '9' }] },
      'incompatible-profile',
    ],
    ['undeclared target', { requires: [libraryPin] }, 'incompatible-profile'],
    [
      'duplicate target',
      { additiveProfile: { ...declaration, targets: [target, target] } },
      'duplicate-definition',
    ],
    [
      'duplicate dependency',
      { requires: [modulePin, modulePin] },
      'duplicate-definition',
    ],
    [
      'duplicate added property',
      { additiveProfile: { ...declaration, properties: [scalar, scalar] } },
      'duplicate-definition',
    ],
    [
      'weaken a required base property',
      {
        additiveProfile: {
          ...declaration,
          properties: [{ ...scalar, id: 'base:required', required: false }],
        },
      },
      'duplicate-definition',
    ],
    [
      'new type in an additive pack',
      {
        types: [
          {
            kind: 'element',
            id: 'review:invented',
            properties: [],
            constraints: [],
          },
        ],
      },
      'invalid-definition',
    ],
    [
      'absent additive declaration',
      { additiveProfile: undefined },
      'incompatible-contract',
    ],
    [
      'target another additive pack',
      {
        requires: [extensionPin],
        additiveProfile: {
          ...declaration,
          targets: [{ ...target, pack: extensionPin }],
        },
      },
      'incompatible-profile',
    ],
  ] satisfies [string, Partial<ModelingPackDefinition>, string][])(
    'rejects %s',
    (_label, patch, code) => {
      const result = compose(patch);
      expect(result).toMatchObject({
        ok: false,
        diagnostics: expect.arrayContaining([
          expect.objectContaining({ code }),
        ]),
      });
    },
  );

  it('canonicalizes nested property declarations while preserving ordered list defaults', () => {
    const field = {
      ...note,
      id: 'review:record',
      value: { kind: 'record', fields: [scalar, note] },
    } as const;
    const values = {
      ...note,
      value: {
        kind: 'list',
        items: { kind: 'scalar', valueType: 'string' },
        cardinality: { min: 0, max: null },
      },
      defaultValue: {
        kind: 'list',
        items: [
          { kind: 'scalar', value: 'z' },
          { kind: 'scalar', value: 'a' },
        ],
      },
    } as const;
    const first = compose({
      additiveProfile: { targets: [target], properties: [field, values] },
    });
    const second = compose({
      additiveProfile: {
        targets: [target],
        properties: [
          values,
          { ...field, value: { ...field.value, fields: [note, scalar] } },
        ],
      },
    });
    expect(first).toEqual(second);
    if (!first.ok) throw new Error(JSON.stringify(first));
    const definition = resolveTypeDefinition(first.value, target);
    expect(definition).toMatchObject({
      ok: true,
      value: { properties: expect.arrayContaining([values]) },
    });
  });

  it('requires explicit dependencies for nested reference properties and constraint roles', () => {
    const external = {
      kind: 'element',
      pack: libraryPin,
      id: 'lib:role',
    } as const;
    const property = {
      ...scalar,
      value: {
        kind: 'record',
        fields: [
          {
            ...note,
            value: {
              kind: 'list',
              cardinality: { min: 0, max: null },
              items: {
                kind: 'reference',
                target: { kind: 'element', types: [external] },
              },
            },
          },
        ],
      },
    } as const;
    const result = compose({
      requires: [modulePin],
      additiveProfile: { targets: [target], properties: [property] },
    });
    expect(result).toMatchObject({
      ok: false,
      diagnostics: [{ code: 'incompatible-profile' }],
    });
    const members: ModelingPackDefinition = {
      ...library,
      types: [
        {
          kind: 'member',
          id: 'lib:field',
          owners: [target],
          constraints: [],
          properties: [],
        },
      ],
    };
    const withRole = {
      ...extension,
      requires: [modulePin],
      constraints: [
        {
          id: 'review:group',
          mandatory: true,
          rule: {
            id: 'review:rule',
            version: '1',
            operator: { id: 'foundation:member-group', version: '1' },
          },
          roles: [
            {
              id: 'review:member',
              memberTypes: [
                { kind: 'member', id: 'lib:field', pack: libraryPin },
              ],
              cardinality: { min: 1, max: 1 },
              ordered: true,
              distinct: true,
            },
          ],
        },
      ],
    } satisfies ModelingPackDefinition;
    expect(
      composeModelingProfile(profile, [base, members, withRole]),
    ).toMatchObject({
      ok: false,
      diagnostics: [{ code: 'incompatible-profile' }],
    });
  });

  it('rejects a cycle through modules while retaining module-only dependency semantics', () => {
    const viaLibrary = { ...base, requires: [libraryPin] };
    expect(
      composeModelingProfile(profile, [
        viaLibrary,
        { ...library, requires: [extensionPin] },
        extension,
      ]),
    ).toMatchObject({
      ok: false,
      diagnostics: [
        { code: 'incompatible-profile', path: 'packs.demo:review.requires' },
      ],
    });
    expect(
      composeModelingProfile(profile, [
        viaLibrary,
        { ...library, requires: [modulePin] },
        extension,
      ]).ok,
    ).toBe(true);
  });

  it('reports the same collisions for two independently registered additive packs in either order', () => {
    const pin: PackReference = { ...extensionPin, id: 'other:review' };
    const other: ModelingPackDefinition = {
      ...extension,
      ...pin,
      dimensions: ['abstraction'],
    };
    const selections = [
      ...profile.selections,
      { dimension: 'abstraction' as const, pack: pin },
    ];
    const packs = [base, library, extension, other];
    const result = composeModelingProfile({ ...profile, selections }, packs);
    expect(result).toMatchObject({
      ok: false,
      diagnostics: expect.arrayContaining([
        expect.objectContaining({ code: 'duplicate-definition' }),
      ]),
    });
    expect(
      composeModelingProfile(
        { ...profile, selections: [...selections].reverse() },
        [...packs].reverse(),
      ),
    ).toEqual(result);
  });

  it('rejects a second declaration of a mandatory base constraint even when its rule is identical', () => {
    const constraint = {
      id: 'base:required-group',
      mandatory: true,
      roles: [],
      rule: {
        id: 'base:group-rule',
        version: '1',
        operator: { id: 'foundation:member-group', version: '1' },
      },
    } as const;
    const module = {
      ...base,
      constraints: [constraint],
      types: base.types.map((type) => ({
        ...type,
        constraints: [{ pack: modulePin, id: constraint.id }],
      })),
    };
    const result = compose(
      { constraints: [{ ...constraint, mandatory: false }] },
      module,
    );
    expect(result).toMatchObject({
      ok: false,
      diagnostics: [{ code: 'duplicate-definition', path: 'constraints' }],
    });
  });

  it('rejects module contract 1 carrying additions and an unqualified additive pack ID', () => {
    for (const pin of [
      { ...extensionPin, contractVersion: '1' },
      { ...extensionPin, id: 'unqualified' },
    ]) {
      const result = composeModelingProfile(
        {
          ...profile,
          selections: profile.selections.map((s) =>
            s.pack === extensionPin ? { ...s, pack: pin } : s,
          ),
        },
        [base, library, { ...extension, ...pin }],
      );
      expect(result.ok).toBe(false);
    }
  });
});
