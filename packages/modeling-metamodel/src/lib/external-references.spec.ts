import {
  createModel,
  createMemberId,
  createElementId,
  createRelationshipId,
  validateModelStructure,
  type ModelValue,
  type ElementReference,
} from '@anarchitects/modeling-core';
import { composeModelingProfile } from './composition.js';
import { validateModel } from './validation.js';
import type {
  ModelingPackDefinition,
  PropertyDefinition,
} from './contracts.js';
import {
  externalReferenceProperty,
  type ExternalEvidenceContext,
  type ExternalReferenceObservation,
} from './external-references.js';

const packPin = { id: 'test:module', version: '2.0.0', contractVersion: '1.2' };
const profile = {
  id: 'test:profile',
  version: '1',
  selections: [{ dimension: 'method', pack: packPin }],
} as const;
const property = externalReferenceProperty('test:asset', false);
const pack: ModelingPackDefinition = {
  ...packPin,
  displayName: 'Test',
  implementation: 'complete',
  dimensions: ['method'],
  requires: [],
  conflicts: [],
  constraints: [],
  extensions: [],
  types: [
    {
      kind: 'element',
      id: 'test:item',
      properties: [property],
      constraints: [],
    },
  ],
};
const empty = createModel('model', 'Model', {
  id: profile.id,
  version: profile.version,
});
const item = {
  id: createElementId('item'),
  name: 'Item',
  type: 'test:item',
  container: { kind: 'model', id: empty.id } as const,
};
const target = {
  authority: 'inventory:main',
  id: 'Asset-7',
  kind: 'inventory:asset',
  type: 'inventory:pump',
  revision: 'rev-1',
} as const;
const found = {
  authority: target.authority,
  id: target.id,
  issuer: 'trusted',
  observedAt: 90,
  outcome: 'found',
  target,
} as const;
const policy = {
  authority: target.authority,
  issuer: found.issuer,
  maxAge: 10,
};
const evidence: ExternalEvidenceContext = {
  version: '1',
  asOf: 100,
  policies: [policy],
  observations: [found],
};
const scalar = (value: string) => ({ kind: 'scalar', value }) as const;
const fields = {
  'ref:encoding': scalar('foundation:external-reference/1'),
  ...Object.fromEntries(
    Object.entries(target).map(([field, value]) => [
      'ref:' + field,
      scalar(value),
    ]),
  ),
  'ref:source': scalar('source:import'),
};
const external = { kind: 'record', fields } as const;
function validate(
  externalEvidence: ExternalEvidenceContext | undefined,
  value: ModelValue = external,
  definition = property,
) {
  return validateModel({
    profile,
    externalEvidence,
    registry: [
      { ...pack, types: [{ ...pack.types[0], properties: [definition] }] },
    ],
    model: {
      ...empty,
      elements: [{ ...item, properties: { [definition.id]: value } }],
    },
  });
}
function compose(declaration: PropertyDefinition, contractVersion = '1.2') {
  const pin = { ...packPin, contractVersion };
  return composeModelingProfile(
    { ...profile, selections: [{ dimension: 'method', pack: pin }] },
    [
      {
        ...pack,
        ...pin,
        types: [{ ...pack.types[0], properties: [declaration] }],
      },
    ],
  );
}

describe('external reference declarations', () => {
  it('requires an exact module contract and canonical closed schema', () => {
    expect(compose(property).ok).toBe(true);
    expect(compose(property, '1').ok).toBe(false);
    expect(compose(property, '1.1').ok).toBe(false);
    expect(
      compose({ ...property, externalReference: { version: '2' } as never }).ok,
    ).toBe(false);
    expect(compose({ ...property, defaultValue: external }).ok).toBe(false);
    expect(
      compose({ ...property, value: { kind: 'record', fields: [] } }).ok,
    ).toBe(false);
    if (property.value.kind !== 'record') throw new Error('schema');
    expect(
      compose({
        ...property,
        value: {
          ...property.value,
          fields: [...property.value.fields].reverse(),
        },
      }).ok,
    ).toBe(true);
    expect(
      compose({
        ...property,
        value: {
          kind: 'record',
          fields: [...property.value.fields.slice(1), property.value.fields[1]],
        },
      }).ok,
    ).toBe(false);
    expect(
      compose({
        ...property,
        value: {
          kind: 'list',
          items: { kind: 'record', fields: [property] },
          cardinality: { min: 0, max: null },
        },
        externalReference: undefined,
      }).ok,
    ).toBe(false);
    const nested: PropertyDefinition = {
      id: 'test:nested',
      required: true,
      value: { kind: 'record', fields: [property] },
    };
    expect(compose(nested).ok).toBe(false);
  });
  it('verifies only present, marked values', () => {
    const plain = { id: property.id, required: false, value: property.value };
    expect(validate(undefined, external, plain)).toMatchObject({
      status: 'valid',
    });
    expect(
      validate(undefined, external, plain).externalReferences,
    ).toBeUndefined();
    const absent = validateModel({
      profile,
      registry: [pack],
      model: { ...empty, elements: [{ ...item, properties: {} }] },
    });
    expect(absent.status).toBe('valid');
    expect(absent.externalReferences).toBeUndefined();
  });
  it('verifies member and relationship properties while checking their local owner and endpoints', () => {
    const element = {
      kind: 'element',
      id: item.id,
      modelId: empty.id,
    } as const;
    const type = { kind: 'element', id: 'test:item', pack: packPin } as const;
    const endpoint = { role: 'test:end', types: [type] } as const;
    const registry: ModelingPackDefinition[] = [
      {
        ...pack,
        types: [
          ...pack.types,
          {
            kind: 'member',
            id: 'test:member',
            owners: [type],
            properties: [property],
            constraints: [],
          },
          {
            kind: 'relationship',
            id: 'test:link',
            endpointPairs: [{ source: endpoint, target: endpoint }],
            properties: [property],
            constraints: [],
          },
        ],
      },
    ];
    const minimal = {
      kind: 'record',
      fields: {
        'ref:encoding': fields['ref:encoding'],
        'ref:authority': scalar(target.authority),
        'ref:id': scalar(target.id),
      },
    } as const;
    const properties = { [property.id]: minimal };
    const result = validateModel({
      profile,
      registry,
      externalEvidence: evidence,
      model: {
        ...empty,
        elements: [{ ...item, properties: {} }],
        members: [
          {
            id: createMemberId('part'),
            name: 'Part',
            owner: element,
            type: 'test:member',
            properties,
          },
        ],
        relationships: [
          {
            id: createRelationshipId('link'),
            source: element,
            target: element,
            type: 'test:link',
            properties,
          },
        ],
      },
    });
    expect(result.status).toBe('valid');
    expect(
      result.externalReferences
        ?.map((r) => [r.location.entity?.kind, r.status])
        .sort(),
    ).toEqual([
      ['member', 'verified'],
      ['relationship', 'verified'],
    ]);
  });
  it('retains the local relationship endpoint rule', () => {
    const valid: ElementReference = {
      kind: 'element',
      id: item.id,
      modelId: empty.id,
    };
    const result = validateModelStructure({
      ...empty,
      elements: [{ ...item, properties: {} }],
      relationships: [
        {
          id: createRelationshipId('rel'),
          type: 'test:link',
          source: valid,
          target: external as unknown as ElementReference,
          properties: {},
        },
      ],
    });
    expect(result.diagnostics.map((d) => d.code)).toContain(
      'model.invalid-reference',
    );
  });
});
describe('external reference envelopes', () => {
  it.each([
    ['ref:authority', 'no-namespace'],
    ['ref:authority', 'inventory:'],
    ['ref:id', ''],
    ['ref:id', ' Asset'],
    ['ref:id', 'A\u0001B'],
    ['ref:id', 'A\u0085B'],
    ['ref:encoding', 'foundation:external-reference/2'],
    ['ref:kind', 'wrong kind'],
    ['ref:type', 'bare'],
    ['ref:revision', 'rev '],
    ['ref:source', 'anonymous'],
    ['verified', 'yes'],
  ])('reports malformed %s (%j) with its declared location', (key, value) => {
    const result = validate(evidence, {
      kind: 'record',
      fields: { ...fields, [key]: scalar(value) },
    });
    expect(result).toMatchObject({
      status: 'invalid',
      structure: 'valid',
      externalReferences: [{ status: 'malformed', field: key, pack: packPin }],
    });
    expect(result.diagnostics[0].location.path.slice(-2)).toEqual([
      'fields',
      key,
    ]);
  });
  it.each(['ref:authority', 'ref:id', 'ref:encoding'])(
    'rejects missing field %s',
    (key) => {
      const incomplete: Record<string, ModelValue> = { ...fields };
      delete incomplete[key];
      expect(
        validate(undefined, { kind: 'record', fields: incomplete })
          .externalReferences?.[0],
      ).toMatchObject({ status: 'malformed', field: key });
    },
  );
  it('rejects wrong value and field tags before checking evidence', () => {
    expect(
      validate(undefined, scalar('Asset-7')).externalReferences?.[0],
    ).toMatchObject({ status: 'malformed' });
    expect(
      validate(undefined, {
        kind: 'record',
        fields: { ...fields, 'ref:id': { kind: 'list', items: [] } },
      }).externalReferences?.[0],
    ).toMatchObject({ status: 'malformed', field: 'ref:id' });
  });
});
describe('external evidence under supplied policy', () => {
  const unavailable: [string, ExternalEvidenceContext | undefined][] = [
    ['missing-context', undefined],
    ['missing-policy', { ...evidence, policies: [] }],
    ['missing-observation', { ...evidence, observations: [] }],
    ['ambiguous-policy', { ...evidence, policies: [policy, policy] }],
    ['ambiguous-observation', { ...evidence, observations: [found, found] }],
    ['stale', { ...evidence, asOf: 101 }],
    ['future', { ...evidence, asOf: 89 }],
    [
      'untrusted-issuer',
      { ...evidence, observations: [{ ...found, issuer: 'imported' }] },
    ],
    [
      'unsupported-version',
      { ...evidence, version: '2' } as unknown as ExternalEvidenceContext,
    ],
    ['malformed-context', { ...evidence, asOf: -1 }],
    [
      'malformed-context',
      { ...evidence, policies: [{ ...policy, maxAge: 0.5 }] },
    ],
    [
      'malformed-context',
      { ...evidence, observations: [{ ...found, observedAt: Infinity }] },
    ],
    [
      'malformed-context',
      {
        ...evidence,
        observations: [{ ...found, outcome: 'offline' }],
      } as unknown as ExternalEvidenceContext,
    ],
    [
      'malformed-context',
      {
        ...evidence,
        observations: [{ ...found, target: { ...target, id: '' } }],
      },
    ],
    ['malformed-context', { ...evidence, observations: new Array(1) }],
    [
      'incomplete-target',
      {
        ...evidence,
        observations: [
          { ...found, target: { authority: target.authority, id: target.id } },
        ],
      },
    ],
  ];
  for (const outcome of ['offline', 'inaccessible', 'not-found'] as const) {
    const observation: ExternalReferenceObservation = {
      authority: found.authority,
      id: found.id,
      issuer: found.issuer,
      observedAt: 90,
      outcome,
    };
    unavailable.push([outcome, { ...evidence, observations: [observation] }]);
  }
  it.each(unavailable)(
    'reports unavailable with reason %s',
    (reason, context) => {
      const result = validate(context);
      expect(result).toMatchObject({
        status: 'unsupported',
        structure: 'valid',
        semantics: 'partial',
        externalReferences: [{ status: 'unavailable', reason }],
      });
    },
  );
  it.each([90, 100])('accepts inclusive freshness boundary at %i', (asOf) => {
    expect(validate({ ...evidence, asOf })).toMatchObject({
      status: 'valid',
      semantics: 'complete',
      externalReferences: [{ status: 'verified', observation: found }],
    });
  });
  it.each([
    ['authority', 'other:authority'],
    ['id', 'asset-7'],
    ['kind', 'other:kind'],
    ['type', 'other:type'],
    ['revision', 'rev-2'],
  ])('reports exact target mismatch in %s', (field, other) => {
    const result = validate({
      ...evidence,
      observations: [{ ...found, target: { ...target, [field]: other } }],
    });
    expect(result).toMatchObject({
      status: 'invalid',
      structure: 'valid',
      externalReferences: [{ status: 'mismatched', field }],
    });
    expect(result.diagnostics[0].location.path.at(-1)).toBe('ref:' + field);
  });
  it('prefers a proved mismatch over a missing expected field', () => {
    expect(
      validate({
        ...evidence,
        observations: [
          {
            ...found,
            target: {
              authority: target.authority,
              id: target.id,
              revision: 'other',
            },
          },
        ],
      }).externalReferences?.[0],
    ).toMatchObject({ status: 'mismatched', field: 'revision' });
  });
  it('matches only requested observations and has no implicit input order or mutation', () => {
    const observations = [
      { ...found, issuer: 'other' },
      found,
      { ...found, id: 'other' },
    ];
    const policies = [
      { ...policy, authority: 'inventory:other' } as const,
      policy,
    ];
    const left = { ...evidence, policies, observations };
    const right = {
      ...evidence,
      policies: [...policies].reverse(),
      observations: [...observations].reverse(),
    };
    const before = JSON.stringify(left);
    expect(validate(left)).toEqual(validate(right));
    expect(validate(left)).toEqual(validate(evidence));
    expect(JSON.stringify(left)).toBe(before);
  });
  it('checks scalar descriptors without invoking an observation accessor', () => {
    const bad = Object.defineProperty({ ...found }, 'issuer', {
      get() {
        throw new Error('unexpected lookup');
      },
    });
    expect(
      validate({ ...evidence, observations: [bad] }).externalReferences?.[0],
    ).toMatchObject({ status: 'unavailable', reason: 'malformed-context' });
  });
});
