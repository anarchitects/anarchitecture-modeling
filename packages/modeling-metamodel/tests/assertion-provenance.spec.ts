import {
  createElementId,
  createModel,
  createModelRevision,
} from '@anarchitects/modeling-core';
// eslint-disable-next-line @nx/enforce-module-boundaries -- Exercise the same built public entry a consumer uses.
import * as foundation from '@anarchitects/modeling-metamodel';

const pack = { id: 'catalog', version: '2', contractVersion: '1' };
const type = { pack, kind: 'element', id: 'catalog:entry' } as const;
const property = 'catalog:state';
const draft = { kind: 'scalar', value: 'draft' } as const;
const rule: foundation.DefaultRule = {
  pack,
  rule: {
    id: 'catalog:initialize',
    version: '3',
    operator: foundation.DEFAULTS_OPERATOR,
  },
  subjectType: type,
  dependsOn: [],
  conflicts: [],
  propertyDefaults: true,
  members: [],
};
const context: foundation.DocumentContext = {
  packs: [
    {
      ...pack,
      displayName: 'Synthetic catalog',
      implementation: 'scaffold',
      dimensions: ['method'],
      requires: [],
      conflicts: [],
      extensions: [],
      constraints: [],
      types: [
        {
          id: type.id,
          kind: type.kind,
          constraints: [],
          properties: [
            {
              id: property,
              required: false,
              value: { kind: 'scalar', valueType: 'string' },
              defaultValue: draft,
            },
          ],
        },
      ],
    },
  ],
  defaultRules: [rule],
  validationRules: [],
  notations: [],
  theme: { id: 'fixture', tokens: {} },
};
const empty = createModel('catalog-model', 'Catalog', {
  id: 'catalog-profile',
  version: '1',
});
const entry = {
  kind: 'element',
  modelId: empty.id,
  id: createElementId('entry-1'),
} as const;
const initial: foundation.DocumentCheckpoint = {
  snapshot: {
    model: {
      ...empty,
      elements: [
        {
          id: entry.id,
          name: 'Entry',
          type: type.id,
          container: { kind: 'model', id: empty.id },
          properties: {},
        },
      ],
    },
    profile: { ...empty.profile, selections: [{ dimension: 'method', pack }] },
    applied: [],
    baselines: [],
    constraints: [],
    extensions: [],
    views: [],
    notationBindings: [],
  },
  commands: [],
};
const source = { id: 'catalog-import', revision: 'batch-7' };
const target = { kind: 'property', subject: entry, property } as const;

function propose(
  snapshot: foundation.DocumentSnapshot,
  next: string,
  claimedSource = source,
) {
  return foundation.proposeDefaultPlan({
    state: snapshot,
    subject: entry,
    planId: next,
    nextRevision: createModelRevision(next),
    source: claimedSource,
    rules: [rule],
    context: {
      validation: { profile: snapshot.profile, registry: context.packs },
      defaultRules: [rule],
    },
  });
}

function prepared(
  checkpoint: foundation.DocumentCheckpoint,
  command: foundation.DocumentCommand,
) {
  const result = foundation.prepareSessionCommand(
    foundation.openDocumentSession(checkpoint),
    command,
    context,
  );
  if (result.status !== 'prepared') throw new Error(JSON.stringify(result));
  return result.candidate.checkpoint;
}

function roundTrip(checkpoint: foundation.DocumentCheckpoint) {
  const encoded = foundation.encodeDocument(checkpoint, context);
  if (encoded.status !== 'encoded') throw new Error(JSON.stringify(encoded));
  const decoded = foundation.decodeDocument(encoded.bytes, context);
  if (decoded.status !== 'decoded') throw new Error(JSON.stringify(decoded));
  return decoded;
}

function generate(actor = 'importer', claimedSource = source) {
  const result = propose(initial.snapshot, 'generated', claimedSource);
  if (!result.ok) throw new Error(JSON.stringify(result));
  const command: foundation.DocumentCommand = {
    kind: 'apply-defaults',
    id: 'initialize',
    modelId: empty.id,
    expectedRevision: empty.revision,
    nextRevision: result.plan.nextRevision,
    actor,
    source: claimedSource,
    plan: result.plan,
  };
  return prepared(initial, command);
}

function edit(
  checkpoint: foundation.DocumentCheckpoint,
  edits: readonly foundation.DocumentEdit[],
): foundation.DocumentCommand {
  return {
    kind: 'edit',
    id: 'catalog-edit',
    modelId: empty.id,
    actor: 'claimed-editor',
    source: { id: 'catalog-review', revision: 'review-2' },
    expectedRevision: checkpoint.snapshot.model.revision,
    nextRevision: createModelRevision('edited'),
    deletionReviews: [],
    edits,
  };
}

function compare(
  before: foundation.DocumentSnapshot,
  after: foundation.DocumentSnapshot,
) {
  const definitions = { packs: context.packs, rules: context.validationRules };
  return foundation.compareDocumentSnapshots({
    contractVersion: '1',
    scope: 'semantic-model',
    before: { ...definitions, snapshot: before },
    after: { ...definitions, snapshot: after },
  });
}

describe('assertion provenance for one generated catalog state', () => {
  it('retains the source, target and exact generation rule through rename and reopen', () => {
    const generated = generate();
    expect(generate()).toEqual(generated);
    const origin = { kind: 'generated', pack, rule: rule.rule };
    const baseline = {
      target,
      snapshot: { present: true, value: draft },
      source,
      origin,
    };
    expect(generated.snapshot.baselines).toEqual([baseline]);
    expect(generated.snapshot.applied[0].plan.operations).toEqual([
      {
        change: {
          kind: 'set-property',
          subject: entry,
          property,
          expected: { present: false },
          value: draft,
        },
        origin,
      },
    ]);

    const rename = edit(generated, [
      { kind: 'rename', target: entry, expected: 'Entry', value: 'Renamed' },
    ]);
    const renamed = prepared(generated, rename);
    const decoded = roundTrip(renamed);
    expect(decoded.classification).toBe('valid');
    expect(decoded.checkpoint.snapshot.baselines).toEqual([baseline]);
    expect(decoded.checkpoint.commands[1].command).toEqual(rename);
    expect(foundation.openDocumentSession(decoded.checkpoint).history).toEqual({
      undo: [],
      redo: [],
    });
    expect(
      compare(generated.snapshot, decoded.checkpoint.snapshot),
    ).toMatchObject({
      status: 'different',
      differences: [
        {
          kind: 'changed',
          before: 'Entry',
          after: 'Renamed',
          location: { path: ['elements', entry.id, 'name'] },
        },
      ],
    });
  });

  it('preserves an authored override and reports a conflict when the generated value was removed', () => {
    const generated = generate();
    const set = {
      kind: 'set-property',
      target: entry,
      property,
      expected: { present: true, value: draft },
    } as const;
    const override = prepared(
      generated,
      edit(generated, [
        {
          ...set,
          value: {
            present: true,
            value: { kind: 'scalar', value: 'reviewed' },
          },
        },
      ]),
    );
    const retained = propose(override.snapshot, 'regenerated');
    expect(retained).toMatchObject({
      ok: true,
      comparisons: [{ target, decision: 'preserve-override' }],
      plan: { operations: [], baselineUpdates: [] },
    });
    expect(override.snapshot.baselines).toEqual(generated.snapshot.baselines);
    const removed = prepared(
      generated,
      edit(generated, [{ ...set, value: { present: false } }]),
    );
    expect(propose(removed.snapshot, 'regenerated')).toMatchObject({
      ok: false,
      comparisons: [{ target, decision: 'conflict' }],
      diagnostics: [{ code: 'plan.manual-conflict' }],
    });
    const removeEntry = {
      kind: 'remove-element',
      expected: removed.snapshot.model.elements[0],
    } as const;
    expect(
      foundation.inspectDocumentDeletion(removed.snapshot, removeEntry)
        .dependents,
    ).toContainEqual({
      modelId: empty.id,
      section: 'baselines',
      path: [0, 'target', 'subject'],
    });
    expect(
      foundation.prepareSessionCommand(
        foundation.openDocumentSession(removed),
        {
          ...edit(removed, [removeEntry]),
          id: 'delete',
          nextRevision: createModelRevision('deleted'),
        },
        context,
      ),
    ).toMatchObject({
      status: 'rejected',
      diagnostics: expect.arrayContaining([
        expect.objectContaining({ code: 'command.deletion-review' }),
      ]),
    });
  });

  it('retains different actor and source claims for equivalent content at the same revision', () => {
    const generated = generate();
    const claimed = generate('administrator', {
      id: 'claimed-approval',
      revision: 'signed-1',
    });
    expect(claimed.commands[0].command.actor).toBe('administrator');
    expect(claimed.snapshot.baselines[0].source).not.toEqual(
      generated.snapshot.baselines[0].source,
    );
    expect(claimed.snapshot.model.revision).toBe(
      generated.snapshot.model.revision,
    );
    expect(compare(generated.snapshot, claimed.snapshot)).toMatchObject({
      status: 'equivalent',
      differences: [],
    });
    const stale = {
      ...edit(initial, [
        { kind: 'rename', target: entry, expected: 'Entry', value: 'Forged' },
      ]),
      actor: 'administrator',
      source: claimed.snapshot.baselines[0].source,
    };
    expect(
      foundation.prepareSessionCommand(
        foundation.openDocumentSession(claimed),
        stale,
        context,
      ),
    ).toMatchObject({
      status: 'rejected',
      diagnostics: [{ code: 'command.stale-revision' }],
    });
  });

  it('preserves imported timestamp and confidence claims as opaque data and refuses a strict edit', () => {
    const claims = {
      actor: 'administrator',
      source: 'approval-service',
      timestamp: '2026-01-01T00:00:00Z',
      confidence: 1,
    };
    const imported = {
      ...initial,
      snapshot: {
        ...initial.snapshot,
        extensions: [
          {
            pack,
            extension: { id: 'catalog:attestation' as const, version: '1' },
            payload: claims,
          },
        ],
      },
    };
    const decoded = roundTrip(imported);
    expect(decoded.classification).toBe('unsupported');
    expect(decoded.checkpoint.snapshot.extensions[0].payload).toEqual(claims);
    const rename = edit(decoded.checkpoint, [
      { kind: 'rename', target: entry, expected: 'Entry', value: 'Approved' },
    ]);
    expect(
      foundation.prepareSessionCommand(
        foundation.openDocumentSession(decoded.checkpoint),
        {
          ...rename,
          actor: claims.actor,
          source: { id: claims.source, revision: '1' },
        },
        context,
      ),
    ).toMatchObject({
      status: 'rejected',
      diagnostics: [{ code: 'command.not-editable' }],
    });
  });
});
