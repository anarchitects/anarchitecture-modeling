// A catalog and an inventory share review metadata through one exact, independently owned pack.
import {
  createModel,
  createElementId,
  createRelationshipId,
  createModelRevision,
  createMemberId,
  type ModelProperties,
} from '@anarchitects/modeling-core';
import {
  composeModelingProfile,
  resolveTypeDefinition,
  validateModel,
  compareDocumentSnapshots,
  applyChangePlan,
  proposeDefaultPlan,
  prepareSessionCommand,
  prepareAuthoringImport,
  openDocumentSession,
  encodeDocument,
  decodeDocument,
  DEFAULTS_OPERATOR,
  MEMBER_GROUP_OPERATOR,
  type ModelingPackDefinition,
  type ModelingProfileDefinition,
  type DocumentCheckpoint,
  type DocumentContext,
  type ConstraintBinding,
  type DefaultRule,
  type NamespacedId,
  type PackReference,
} from '@anarchitects/modeling-metamodel';

function check(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}

const catalog = { id: 'method:catalog', version: '3', contractVersion: '1' };
const inventory = {
  id: 'module:inventory',
  version: '2',
  contractVersion: '1',
};
const review = {
  id: 'review:classification',
  version: '4',
  contractVersion: '1.1',
};
const entry = { pack: catalog, kind: 'element', id: 'catalog:entry' } as const;
const role = { pack: catalog, kind: 'element', id: 'catalog:role' } as const;
const asset = {
  pack: inventory,
  kind: 'element',
  id: 'inventory:asset',
} as const;
const reviewer = {
  pack: catalog,
  kind: 'member',
  id: 'catalog:reviewer',
} as const;
const rule = {
  id: 'review:group-rule',
  version: '2',
  operator: MEMBER_GROUP_OPERATOR,
} as const;
const baseRule = { ...rule, id: 'catalog:group-rule' } as const;
const baseConstraint = { pack: catalog, id: 'catalog:required-group' } as const;
const extraConstraint = { pack: review, id: 'review:required-group' } as const;
const common = {
  implementation: 'scaffold',
  requires: [],
  conflicts: [],
  extensions: [],
} as const;
const modules: ModelingPackDefinition[] = [
  {
    ...catalog,
    ...common,
    displayName: 'Catalog',
    requires: [inventory],
    dimensions: ['method'],
    constraints: [
      { id: baseConstraint.id, mandatory: true, roles: [], rule: baseRule },
    ],
    types: [
      {
        kind: 'element',
        id: entry.id,
        properties: [],
        constraints: [baseConstraint],
      },
      { kind: 'element', id: role.id, properties: [], constraints: [] },
      {
        kind: 'member',
        id: reviewer.id,
        owners: [entry, asset],
        properties: [],
        constraints: [],
      },
      {
        kind: 'relationship',
        id: 'catalog:assignment',
        properties: [],
        constraints: [],
        endpointPairs: [
          {
            source: { role: 'catalog:item', types: [entry] },
            target: { role: 'catalog:assignee', types: [role] },
          },
        ],
      },
    ],
  },
  {
    ...inventory,
    ...common,
    displayName: 'Inventory',
    dimensions: ['abstraction'],
    constraints: [],
    types: [{ kind: 'element', id: asset.id, properties: [], constraints: [] }],
  },
];
const classification = 'review:class';
const extension: ModelingPackDefinition = {
  ...common,
  ...review,
  displayName: 'Review classification',
  dimensions: ['provenance'],
  types: [],
  requires: [catalog, inventory],
  constraints: [
    {
      id: extraConstraint.id,
      mandatory: true,
      roles: [
        {
          id: 'review:reviewer',
          memberTypes: [reviewer],
          cardinality: { min: 1, max: 1 },
          distinct: true,
          ordered: false,
        },
      ],
      rule,
    },
  ],
  extensions: [{ id: 'review:annotation', version: '1' }],
  additiveProfile: {
    targets: [entry, asset],
    properties: [
      {
        id: classification,
        required: true,
        value: {
          kind: 'scalar',
          valueType: 'string',
          permittedValues: ['public', 'internal'],
        },
        defaultValue: { kind: 'scalar', value: 'internal' },
      },
      {
        id: 'review:owner',
        required: false,
        value: {
          kind: 'reference',
          target: { kind: 'element', types: [role] },
        },
      },
    ],
  },
};
const packs = [...modules, extension];
const profile: ModelingProfileDefinition = {
  id: 'catalog:reviewed',
  version: '1',
  selections: [
    { dimension: 'method', pack: catalog },
    { dimension: 'abstraction', pack: inventory },
    { dimension: 'provenance', pack: review },
  ],
};
const composed = composeModelingProfile(profile, packs);
check(composed.ok, 'Expected all three exact pins to compose');
for (const target of [entry, asset, role]) {
  const resolved = resolveTypeDefinition(composed.value, target);
  check(
    resolved.ok &&
      resolved.value.properties.some((p) => p.id === classification) ===
        (target !== role),
    'Only explicitly bound types receive the classification',
  );
}

const empty = createModel('example', 'Reviewed catalog', {
  id: profile.id,
  version: profile.version,
});
function element(id: string) {
  return {
    kind: 'element',
    modelId: empty.id,
    id: createElementId(id),
  } as const;
}
const item = element('item'),
  owner = element('owner'),
  device = element('device');
const labeled: ModelProperties = {
  [classification]: { kind: 'scalar', value: 'public' },
  'review:owner': { kind: 'reference', value: owner },
};
function binding(
  subject: ReturnType<typeof element>,
  definition: { pack: PackReference; id: NamespacedId },
  roles: ConstraintBinding['instance']['roles'] = [],
): ConstraintBinding {
  return { subject, instance: { definition, parameters: {}, roles } };
}
const reviewers = [item, device].map((owner) => ({
  id: createMemberId(owner.id + '-reviewer'),
  type: reviewer.id,
  owner,
  name: 'Reviewer',
  properties: {},
}));
function reviewBinding(member: (typeof reviewers)[number]) {
  return binding(member.owner, extraConstraint, [
    {
      role: 'review:reviewer',
      group: {
        members: [{ kind: 'member', id: member.id, modelId: empty.id }],
      },
    },
  ]);
}
const constraints = [
  binding(item, baseConstraint),
  ...reviewers.map(reviewBinding),
];
const rules = [
  { pack: catalog, rule: baseRule },
  { pack: review, rule },
];
const defaultRule: DefaultRule = {
  pack: catalog,
  rule: { id: 'catalog:initialize', version: '1', operator: DEFAULTS_OPERATOR },
  subjectType: entry,
  dependsOn: [],
  conflicts: [],
  members: [],
  propertyDefaults: true,
};
const context: DocumentContext = {
  packs,
  validationRules: rules,
  defaultRules: [defaultRule],
  notations: [],
  theme: { id: 'plain', tokens: {} },
};

const checkpoint: DocumentCheckpoint = {
  snapshot: {
    model: {
      ...empty,
      elements: [
        {
          id: item.id,
          type: entry.id,
          name: 'Item',
          properties: labeled,
          container: { kind: 'model', id: empty.id },
        },
        {
          id: owner.id,
          type: role.id,
          name: 'Owner',
          properties: {},
          container: { kind: 'model', id: empty.id },
        },
        {
          id: device.id,
          type: asset.id,
          name: 'Device',
          properties: labeled,
          container: { kind: 'model', id: empty.id },
        },
      ],
      members: reviewers,
      relationships: [
        {
          id: createRelationshipId('assignment'),
          type: 'catalog:assignment',
          source: item,
          target: owner,
          properties: {},
        },
      ],
    },
    profile,
    constraints,
    views: [],
    notationBindings: [],
    extensions: [],
    applied: [],
    baselines: [],
  },
  commands: [],
};

const validation = { profile, registry: packs, constraints, rules };
const model = checkpoint.snapshot.model;
check(
  validateModel({ ...validation, model }).status === 'valid',
  'Expected populated model to validate',
);
function withItemProperties(properties: ModelProperties) {
  return {
    ...model,
    elements: model.elements.map((e) =>
      e.id === item.id ? { ...e, properties } : e,
    ),
  };
}
for (const [properties, code] of [
  [{}, 'validation.required-property'],
  [
    { ...labeled, [classification]: { kind: 'scalar', value: 'secret' } },
    'validation.scalar-value',
  ],
  [
    { ...labeled, 'review:owner': { kind: 'reference', value: device } },
    'validation.reference-target',
  ],
  [
    {
      ...labeled,
      'review:owner': {
        kind: 'reference',
        value: { kind: 'model', id: model.id },
      },
    },
    'validation.reference-target',
  ],
] as const) {
  const result = validateModel({
    ...validation,
    model: withItemProperties(properties),
  });
  check(
    result.structure === 'valid' &&
      result.diagnostics.some(
        (d) => d.code === code && d.provenance?.pack.id === review.id,
      ),
    code,
  );
}
check(
  validateModel({
    ...validation,
    model: withItemProperties({
      ...labeled,
      'review:owner': { kind: 'reference', value: element('absent') },
    }),
  }).structure === 'invalid',
  'Dangling local reference',
);
const swapped = [
  constraints[0],
  { ...constraints[1], subject: device },
  { ...constraints[2], subject: item },
];
check(
  validateModel({
    ...validation,
    model,
    constraints: swapped,
  }).diagnostics.some(
    (d) =>
      d.code === 'validation.member-owner' &&
      d.provenance?.rule?.id === rule.id,
  ),
  'The selected additive rule checks member ownership',
);
for (const required of [baseConstraint, extraConstraint]) {
  const missing = validateModel({
    ...validation,
    model,
    constraints: constraints.filter(
      (b) => b.instance.definition.id !== required.id,
    ),
  });
  check(
    missing.diagnostics.some(
      (d) =>
        d.code === 'validation.missing-constraint' &&
        d.provenance?.constraint?.id === required.id,
    ),
    'Required constraint lost',
  );
}
check(
  validateModel({
    ...validation,
    model: {
      ...model,
      relationships: [
        { ...model.relationships[0], source: owner, target: item },
      ],
    },
  }).diagnostics.some((d) => d.code === 'validation.endpoint-pair'),
  'Base direction retained',
);
check(
  validateModel({ ...validation, model, rules: [rules[0]] }).status ===
    'unsupported',
  'Unregistered additive rule',
);
check(
  validateModel({
    ...validation,
    model,
    extensions: [
      {
        pack: review,
        extension: { id: 'review:annotation', version: '1' },
        payload: { approved: true },
      },
    ],
  }).status === 'unsupported',
  'Opaque payload coverage',
);

// As in contract 1, supplying a default never writes a value. Preparing its application checks the revision.
const missing = { ...checkpoint.snapshot, model: withItemProperties({}) };
const imported = prepareAuthoringImport(
  { ...checkpoint, snapshot: missing },
  {
    kind: 'edit',
    id: 'admit-missing',
    actor: 'editor',
    source: { id: 'catalog', revision: 'batch-1' },
    modelId: model.id,
    expectedRevision: model.revision,
    nextRevision: createModelRevision('draft'),
    edits: [],
    deletionReviews: [],
  },
  {
    document: context,
    policy: {
      id: 'draft:catalog',
      version: '1',
      contractVersion: '1',
      profile: empty.profile,
      allowMissing: [{ type: entry, property: classification }],
    },
  },
);
check(
  imported.status === 'authoring-prepared' &&
    imported.assessment.admission === 'incomplete' &&
    imported.assessment.deficiencies.length === 1,
  'Draft policy matches the exact module type and additive property',
);
const proposal = proposeDefaultPlan({
  state: missing,
  context: { validation, defaultRules: [defaultRule] },
  subject: item,
  planId: 'initialize',
  nextRevision: createModelRevision('next'),
  source: { id: 'catalog', revision: 'batch-1' },
  rules: [defaultRule],
});
check(
  proposal.ok &&
    proposal.plan.operations.length === 1 &&
    !(classification in missing.model.elements[0].properties),
  'Guarded proposal',
);
const applied = applyChangePlan(missing, proposal.plan, {
  validation,
  defaultRules: [defaultRule],
});
check(
  applied.ok &&
    applied.state.model.elements[0].properties[classification]?.kind ===
      'scalar',
  'Apply the reviewed default',
);
const apply = {
  kind: 'apply-defaults',
  id: 'apply',
  actor: 'editor',
  modelId: model.id,
  source: proposal.plan.source,
  expectedRevision: model.revision,
  nextRevision: proposal.plan.nextRevision,
  plan: proposal.plan,
} as const;
const stale = prepareSessionCommand(
  openDocumentSession(checkpoint),
  { ...apply, expectedRevision: createModelRevision('other') },
  context,
);
check(
  stale.status === 'rejected' &&
    stale.diagnostics.some((d) => d.code === 'command.stale-revision'),
  'Stale application refused',
);

const encoded = encodeDocument(checkpoint, context);
check(
  encoded.status === 'encoded' && encoded.classification === 'valid',
  'Encode populated checkpoint',
);
const decoded = decodeDocument(encoded.bytes, context);
check(
  decoded.status === 'decoded' && decoded.classification === 'valid',
  'Reopen populated checkpoint',
);
const compare = (other: DocumentCheckpoint) =>
  compareDocumentSnapshots({
    contractVersion: '1',
    scope: 'semantic-model',
    before: { snapshot: checkpoint.snapshot, packs, rules },
    after: { snapshot: other.snapshot, packs, rules },
  });
check(
  compare(decoded.checkpoint).status === 'equivalent',
  'Round-trip semantics',
);
check(
  compare({
    ...checkpoint,
    snapshot: {
      ...checkpoint.snapshot,
      model: withItemProperties({
        ...labeled,
        [classification]: { kind: 'scalar', value: 'internal' },
      }),
    },
  }).status === 'different',
  'Bound scalar differences',
);

const legacyProfile = {
  ...profile,
  version: '0',
  selections: profile.selections.filter((s) => s.pack !== review),
};
const legacy: DocumentCheckpoint = {
  ...checkpoint,
  snapshot: {
    ...checkpoint.snapshot,
    profile: legacyProfile,
    model: {
      ...model,
      profile: { id: legacyProfile.id, version: legacyProfile.version },
      elements: model.elements.map((e) => ({ ...e, properties: {} })),
    },
    constraints: [constraints[0]],
  },
};
const legacyBytes = encodeDocument(legacy, { ...context, packs: modules });
check(
  legacyBytes.status === 'encoded' && legacyBytes.classification === 'valid',
  'Contract-1 checkpoint',
);
const reopened = decodeDocument(legacyBytes.bytes, {
  ...context,
  packs: modules,
});
check(
  reopened.status === 'decoded' && reopened.classification === 'valid',
  'Reopen contract-1 checkpoint',
);
console.log(
  'Additive profile: exact bindings, guarded defaults, constraint coverage, comparison and codec checks passed.',
);
