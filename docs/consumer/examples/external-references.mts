// A catalog module can store a local owner and an independently governed asset.
import {
  createElementId,
  createModel,
  createModelRevision,
  type ModelValue,
} from '@anarchitects/modeling-core';
import {
  assessDocument,
  compareDocumentSnapshots,
  decodeDocument,
  encodeDocument,
  externalReferenceProperty,
  prepareAuthoringImport,
  prepareSemanticCommand,
  validateModel,
  type AuthoringContext,
  type DocumentCheckpoint,
  type DocumentCommand,
  type DocumentContext,
  type ExternalEvidenceContext,
  type ModelingPackDefinition,
  type PropertyDefinition,
} from '@anarchitects/modeling-metamodel';

function check(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}
const pin = { id: 'catalog:module', version: '2.0.0', contractVersion: '1.2' };
const profile = {
  id: 'catalog:profile',
  version: '2',
  selections: [{ dimension: 'method', pack: pin }],
} as const;
const entry = { kind: 'element', id: 'catalog:item', pack: pin } as const;
const asset = externalReferenceProperty('catalog:asset', true);
const localOwner: PropertyDefinition = {
  id: 'catalog:owner',
  required: true,
  value: { kind: 'reference', target: { kind: 'model' } },
};
const description: PropertyDefinition = {
  id: 'catalog:description',
  required: true,
  value: { kind: 'scalar', valueType: 'string' },
};
const pack: ModelingPackDefinition = {
  ...pin,
  displayName: 'Catalog',
  implementation: 'complete',
  dimensions: ['method'],
  requires: [],
  conflicts: [],
  types: [
    {
      kind: 'element',
      id: entry.id,
      properties: [localOwner, asset, description],
      constraints: [],
    },
  ],
  extensions: [{ id: 'catalog:import', version: '1' }],
  constraints: [],
};
const base = createModel('catalog', 'Catalog', {
  id: profile.id,
  version: profile.version,
});
const scalar = (value: string) => ({ kind: 'scalar', value }) as const;
const external = {
  kind: 'record',
  fields: {
    'ref:encoding': scalar('foundation:external-reference/1'),
    'ref:authority': scalar('catalog:inventory'),
    'ref:id': scalar('A-17'),
    'ref:kind': scalar('inventory:asset'),
    'ref:type': scalar('inventory:pump'),
    'ref:revision': scalar('rev-7'),
    'ref:source': scalar('import:inventory'),
  },
} as const;
const owner = {
  kind: 'reference',
  value: { kind: 'model', id: base.id },
} as const;
const item = {
  id: createElementId('item'),
  name: 'Item',
  type: entry.id,
  container: owner.value,
  properties: {
    'catalog:owner': owner,
    'catalog:asset': external,
    'catalog:description': scalar('Pump'),
  },
};
const checkpoint: DocumentCheckpoint = {
  snapshot: {
    model: { ...base, elements: [item] },
    profile,
    views: [],
    constraints: [],
    extensions: [],
    notationBindings: [],
    applied: [],
    baselines: [],
  },
  commands: [],
};

// The host authenticates the issuer, authorizes the read and chooses the evaluation time.
const evidence: ExternalEvidenceContext = {
  version: '1',
  asOf: 100,
  policies: [
    { authority: 'catalog:inventory', issuer: 'inventory-reader', maxAge: 10 },
  ],
  observations: [
    {
      authority: 'catalog:inventory',
      id: 'A-17',
      issuer: 'inventory-reader',
      observedAt: 90,
      outcome: 'found',
      target: {
        authority: 'catalog:inventory',
        id: 'A-17',
        kind: 'inventory:asset',
        type: 'inventory:pump',
        revision: 'rev-7',
      },
    },
  ],
};
const offline: DocumentContext = {
  packs: [pack],
  validationRules: [],
  defaultRules: [],
  notations: [],
  theme: { id: 'plain', tokens: {} },
};
const online = { ...offline, externalEvidence: evidence };
const assessment = assessDocument(checkpoint, online);
const result = assessment.semantics.externalReferences?.[0];
check(
  assessment.status === 'valid' &&
    result?.status === 'verified' &&
    result.pack.id === pack.id &&
    result.location.entity?.id === item.id &&
    result.location.path.at(-1) === asset.id &&
    result.observation.target.revision === 'rev-7',
  'Expected a verified result for this property under the supplied policy',
);

const encoded = encodeDocument(checkpoint, online);
check(
  encoded.status === 'encoded' && encoded.classification === 'valid',
  'Encode verified checkpoint',
);
const reopened = decodeDocument(encoded.bytes, online);
check(
  reopened.status === 'decoded' && reopened.classification === 'valid',
  'Reopen with supplied evidence',
);
const recovered = decodeDocument(encoded.bytes, offline);
check(
  recovered.status === 'decoded' &&
    recovered.source === encoded.bytes &&
    recovered.classification === 'unsupported' &&
    recovered.assessment.semantics.structure === 'valid' &&
    recovered.assessment.semantics.semantics === 'partial',
  'Reopen offline without inheriting the earlier verification',
);
const reencoded = encodeDocument(recovered.checkpoint, offline);
check(
  reencoded.status === 'encoded' &&
    reencoded.classification === 'unsupported' &&
    reencoded.bytes.length === encoded.bytes.length &&
    reencoded.bytes.every((v, i) => v === encoded.bytes[i]),
  'Offline preservation of the complete checkpoint',
);

const command: DocumentCommand = {
  kind: 'edit',
  id: 'inspect',
  modelId: base.id,
  actor: 'catalog-editor',
  expectedRevision: base.revision,
  nextRevision: createModelRevision('next'),
  source: { id: 'editor', revision: 'r1' },
  deletionReviews: [],
  edits: [],
};
const rename: DocumentCommand = {
  ...command,
  edits: [
    {
      kind: 'rename',
      target: { kind: 'element', modelId: base.id, id: item.id },
      expected: 'Item',
      value: 'Updated',
    },
  ],
};
check(
  prepareSemanticCommand(checkpoint, rename, online).status === 'prepared',
  'Strict edit with complete coverage',
);
const changeAsset: DocumentCommand = {
  ...command,
  edits: [
    {
      kind: 'set-property',
      target: { kind: 'element', modelId: base.id, id: item.id },
      property: asset.id,
      expected: { present: true, value: external },
      value: {
        present: true,
        value: {
          ...external,
          fields: { ...external.fields, 'ref:revision': scalar('rev-8') },
        },
      },
    },
  ],
};
const mismatch = prepareSemanticCommand(checkpoint, changeAsset, online);
check(
  mismatch.status === 'rejected' &&
    mismatch.assessment?.semantics.externalReferences?.[0].status ===
      'mismatched',
  'Every proposed write rechecks the candidate target revision',
);
const denied = prepareSemanticCommand(recovered.checkpoint, rename, offline);
check(
  denied.status === 'rejected' &&
    denied.diagnostics.some((d) => d.code === 'command.not-editable'),
  'Offline strict edit refused',
);
const policy: AuthoringContext['policy'] = {
  id: 'catalog:draft',
  version: '1',
  contractVersion: '1',
  profile: base.profile,
  allowMissing: [{ type: entry, property: description.id }],
};
const draft = {
  ...checkpoint,
  snapshot: {
    ...checkpoint.snapshot,
    model: {
      ...base,
      elements: [
        {
          ...item,
          properties: { 'catalog:owner': owner, 'catalog:asset': external },
        },
      ],
    },
  },
};
const admitted = prepareAuthoringImport(draft, command, {
  document: online,
  policy,
});
check(
  admitted.status === 'authoring-prepared' &&
    admitted.assessment.admission === 'incomplete',
  'Draft may defer the missing scalar',
);
check(
  prepareAuthoringImport(draft, command, { document: offline, policy })
    .status === 'rejected',
  'Draft cannot waive unavailable verification',
);
const side = {
  snapshot: checkpoint.snapshot,
  packs: [pack],
  rules: [],
  externalEvidence: evidence,
};
check(
  compareDocumentSnapshots({
    contractVersion: '1',
    scope: 'semantic-model',
    before: side,
    after: side,
  }).status === 'equivalent',
  'Compare with complete coverage',
);
check(
  compareDocumentSnapshots({
    contractVersion: '1',
    scope: 'semantic-model',
    before: side,
    after: { ...side, externalEvidence: undefined },
  }).status === 'incomplete',
  'Comparison with unavailable coverage',
);

const imported = {
  pack: pin,
  extension: pack.extensions[0],
  payload: { verified: true, externalEvidence: evidence },
};
const withClaim = validateModel({
  model: checkpoint.snapshot.model,
  profile,
  registry: [pack],
  extensions: [imported],
});
check(
  withClaim.extensions[0].status === 'supported' &&
    withClaim.status === 'unsupported' &&
    withClaim.externalReferences?.[0].status === 'unavailable',
  'A registered imported claim supplies no evidence',
);

// The original module version uses the same local owner with no external declaration.
const originalPin = { ...pin, version: '1.0.0', contractVersion: '1' };
const originalPack = {
  ...pack,
  ...originalPin,
  types: [{ ...pack.types[0], properties: [localOwner, description] }],
};
const originalProfile = {
  ...profile,
  version: '1',
  selections: [{ dimension: 'method', pack: originalPin }],
} as const;
const original: DocumentCheckpoint = {
  ...checkpoint,
  snapshot: {
    ...checkpoint.snapshot,
    profile: originalProfile,
    model: {
      ...base,
      profile: { id: profile.id, version: '1' },
      elements: [
        {
          ...item,
          properties: {
            'catalog:owner': owner,
            'catalog:description': scalar('Pump'),
          },
        },
      ],
    },
  },
};
const originalContext = { ...offline, packs: [originalPack] };
const legacy = encodeDocument(original, originalContext);
check(
  legacy.status === 'encoded' && legacy.classification === 'valid',
  'Ordinary contract-1 checkpoint',
);
const legacyRead = decodeDocument(legacy.bytes, originalContext);
check(
  legacyRead.status === 'decoded' && legacyRead.classification === 'valid',
  'Legacy round trip',
);

function withOwner(value: ModelValue) {
  return validateModel({
    profile,
    registry: [pack],
    externalEvidence: evidence,
    model: {
      ...base,
      elements: [
        { ...item, properties: { ...item.properties, 'catalog:owner': value } },
      ],
    },
  });
}
check(
  withOwner({
    kind: 'reference',
    value: { kind: 'element', modelId: base.id, id: createElementId('gone') },
  }).diagnostics.some((d) => d.code === 'model.missing-reference'),
  'Dangling local reference',
);
check(
  withOwner({
    kind: 'reference',
    value: {
      kind: 'model',
      id: createModel('foreign', 'Other', base.profile).id,
    },
  }).diagnostics.some((d) => d.code === 'model.foreign-reference'),
  'Foreign local reference',
);

export const readerFixtures = {
  legacy: {
    bytes: legacy.bytes,
    context: originalContext,
    checkpoint: original,
  },
  external: { bytes: encoded.bytes, context: offline, checkpoint },
  rename,
};
console.log(
  'External references: verified, offline reopen, guarded editing and packed declarations passed.',
);
