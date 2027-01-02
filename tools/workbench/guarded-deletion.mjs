// Run from the clean Node 24 consumer in the Workbench README.
import assert from 'node:assert/strict';
import { execute, runtime } from '@anarchitects/modeling-workbench/native';
import {
  inspectDocumentDeletion,
  inspectDocumentReversal,
  openDocumentSession,
  reviewDeletion,
} from '@anarchitects/modeling-metamodel';
import er from '@anarchitects/method-pack-er' with { type: 'json' };
import sales from '@anarchitects/method-pack-er/example' with { type: 'json' };

// Trusted fixture and host-supplied notation. The published ER 0.0.1
// example has no diagram, so add one Customer card on a copy.
const pack = { id: 'foundation-er', version: '1.0.0', contractVersion: '1' };
assert.deepEqual(sales.profile.selections, [{ dimension: 'method', pack }]);
const view = { modelId: 'sales', id: 'overview' };
const customer = { kind: 'element', modelId: 'sales', id: 'e1' };
const occurrence = { kind: 'element-occurrence', id: 'customer-card' };
const notation = { pack, id: 'er:card', version: '1' };
const card = {
  ...occurrence,
  target: customer,
  bounds: { x: 24, y: 32, width: 168, height: 96 },
  overrides: {},
  accessibility: { label: 'Customer' },
};
const snapshot = {
  ...sales,
  views: [{ ...view, name: 'Sales', elements: [card], connectors: [] }],
  notationBindings: [{ view, occurrence, notation }],
};
const context = {
  runtime: {
    contract: 1,
    workbench: '0.0.1',
    core: '0.0.2',
    metamodel: process.argv.includes('--workspace') ? '0.1.3' : '0.1.1',
  },
  modelId: 'sales',
  profile: sales.profile,
  packs: [er],
  validationRules: [{ pack, rule: er.constraints[0].rule }],
  defaultRules: [],
  capabilities: { semantic: true, views: true },
  theme: { id: 'demo', tokens: { paper: 'white', ink: 'black' } },
  notations: [
    {
      reference: notation,
      type: { pack, kind: 'element', id: 'er:entity' },
      defaults: {
        shape: 'box',
        fillToken: 'paper',
        strokeToken: 'ink',
        textToken: 'ink',
      },
      allowedOverrides: {},
      accessibility: {
        labelRequired: true,
        nonColorCueRequired: true,
        minimumTextContrast: 4.5,
        minimumGraphicContrast: 3,
      },
    },
  ],
};
assert.deepEqual(runtime(), context.runtime);
const initial = openDocumentSession({ snapshot, commands: [] });
function call(session, request) {
  const result = execute(context, session, request);
  assert.ok(result.ok, JSON.stringify(result.error));
  return result.value;
}
function prepare(session, id, intent) {
  const command = call(session, {
    kind: 'command',
    id,
    nextRevision: 'r-' + id,
    actor: 'demo',
    source: { id: 'consumer', revision: '1' },
    intent,
  });
  return call(session, { kind: 'prepare', command });
}
const edit = (edits, deletionReviews = []) => ({
  kind: 'edit',
  edits,
  deletionReviews,
});
const remove = {
  kind: 'remove-element',
  expected: sales.model.elements.find((e) => e.id === customer.id),
};
const first = call(initial, { kind: 'inspect', intent: edit([remove]) });
assert.ok(first.available);
assert.equal(inspectDocumentDeletion(sales, remove).dependents.length, 4);
assert.equal(first.deletions[0].dependents.length, 5);

// The host chose to remove exactly these dependents and keep Order and the view.
const edits = [
  {
    kind: 'remove-occurrence',
    view,
    expected: card,
    expectedNotation: notation,
  },
  { kind: 'remove-relationship', expected: sales.model.relationships[0] },
  { kind: 'remove-constraint', expected: sales.constraints[0] },
  { kind: 'remove-member', expected: sales.model.members[1] },
  { kind: 'remove-member', expected: sales.model.members[0] },
  remove,
];
const final = call(initial, { kind: 'inspect', intent: edit(edits) });
assert.ok(final.available);
assert.deepEqual(final.required, { semantic: true, views: true });
assert.equal(final.deletions.at(-1).operationIndex, 5);

// Foundation finds the candidates. This host has already approved the six
// removals above and accepts only one unambiguous match per location.
function reviewsFor(before, operations, deletions) {
  const batch = inspectDocumentDeletion(before, operations);
  assert.deepEqual(
    batch.map(({ operationIndex, coverage, dependents }) => ({
      operationIndex,
      coverage,
      dependents: dependents.map((d) => d.location),
    })),
    deletions,
  );
  return batch.map(({ operationIndex, coverage, dependents }) => {
    if (coverage !== 'complete')
      throw new Error('Incomplete deletion coverage');
    return {
      operationIndex,
      dependents: dependents.map(({ location, candidateIndexes }) => {
        if (candidateIndexes.length !== 1)
          throw new Error('Review unresolved dependent');
        return { location, resolvedBy: candidateIndexes };
      }),
    };
  });
}
assert.throws(
  () => reviewsFor(snapshot, [remove], first.deletions),
  /unresolved dependent/,
);
// Probe opaque data with the low-level inspector only. Do not admit this
// extension to the trusted session or silently drop it.
const opaque = {
  ...snapshot,
  extensions: [
    { pack, extension: { id: 'demo:annotation', version: '1' }, payload: {} },
  ],
};
const partial = inspectDocumentDeletion(opaque, remove);
assert.equal(partial.coverage, 'partial');
assert.throws(
  () => reviewsFor(opaque, [remove], [{ operationIndex: 0, ...partial }]),
  /Incomplete deletion coverage/,
);

// Retargeting the association and removing it would both touch the same
// dependent. Leave that choice to the host before submitting a command.
const association = sales.model.relationships[0];
const alternatives = [
  ...edits,
  {
    kind: 'replace-relationship',
    expected: association,
    value: { ...association, source: association.target },
  },
];
assert.throws(
  () => reviewsFor(snapshot, alternatives, final.deletions),
  /unresolved dependent/,
);

const reviews = reviewsFor(snapshot, edits, final.deletions);
assert.deepEqual(
  reviews[5].dependents.map((d) => d.resolvedBy),
  [[4], [3], [1], [2], [0]],
);
assert.equal(reviews.length, edits.length);
assert.deepEqual(reviewDeletion(snapshot, edits, reviews), []);
// The occurrence removal also takes its own notation binding. An empty
// resolver list or the index of the relationship removal fails both checks.
assert.deepEqual(reviews[0].dependents[0].resolvedBy, [0]);
for (const resolvedBy of [[], [1]]) {
  const wrong = structuredClone(reviews);
  wrong[0].dependents[0].resolvedBy = resolvedBy;
  assert.ok(reviewDeletion(snapshot, edits, wrong).length);
  const refused = prepare(
    initial,
    'invalid-' + resolvedBy.length,
    edit(edits, wrong),
  );
  assert.equal(refused.status, 'rejected');
  assert.ok(
    refused.diagnostics.some((d) => d.code === 'command.deletion-review'),
  );
}
assert.deepEqual(initial.history, { undo: [], redo: [] });
assert.deepEqual(initial.checkpoint.snapshot, snapshot);
const deleted = prepare(initial, 'delete', edit(edits, reviews));
assert.equal(deleted.status, 'prepared', JSON.stringify(deleted.diagnostics));
const after = deleted.candidate;
const result = after.checkpoint.snapshot;
assert.deepEqual(result.model.elements, sales.model.elements.slice(1));
assert.deepEqual(result.model.members, sales.model.members.slice(2));
assert.deepEqual(result.constraints, sales.constraints.slice(1));
assert.deepEqual(result.model.relationships, []);
assert.deepEqual(result.views[0].elements, []);
assert.deepEqual(result.notationBindings, []);

function reverse(session, kind) {
  const intent = { kind, transactionId: 'delete' };
  const impact = call(session, { kind: 'inspect', intent });
  assert.ok(impact.available);
  const preview = inspectDocumentReversal(session, kind, intent.transactionId);
  assert.equal(preview.status, 'ready');
  assert.deepEqual(preview.deletions, impact.deletions);
  const deletionReviews = reviewsFor(
    session.checkpoint.snapshot,
    preview.execution.edits,
    impact.deletions,
  );
  const prepared = prepare(session, kind, { ...intent, deletionReviews });
  assert.equal(
    prepared.status,
    'prepared',
    JSON.stringify(prepared.diagnostics),
  );
  return prepared.candidate;
}
const restored = reverse(after, 'undo');
const recovered = restored.checkpoint.snapshot;
assert.deepEqual(recovered.views, snapshot.views);
assert.deepEqual(recovered.notationBindings, snapshot.notationBindings);
// Undo appends restored records. The same IDs now have different locations.
for (const collection of ['elements', 'members', 'relationships']) {
  const byId = (rows) => rows.toSorted((a, b) => a.id.localeCompare(b.id));
  assert.deepEqual(
    byId(recovered.model[collection]),
    byId(sales.model[collection]),
  );
}
assert.deepEqual(recovered.constraints, [...sales.constraints].reverse());
const stale = prepare(restored, 'stale', {
  kind: 'redo',
  transactionId: 'delete',
  deletionReviews: reviews,
});
assert.equal(stale.status, 'rejected');
assert.ok(stale.diagnostics.some((d) => d.code === 'command.deletion-review'));
const redone = reverse(restored, 'redo');
assert.deepEqual(redone.checkpoint.snapshot, {
  ...result,
  model: { ...result.model, revision: 'r-redo' },
});
assert.deepEqual(redone.history, { undo: ['delete'], redo: [] });
console.log(
  'ER Customer deletion passed with a bound card, guarded undo and freshly reviewed redo',
);
