// Standalone Node 24 consumer. Run in a clean directory as described in the
// Workbench README. The two forms are host choices for these exact examples.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as web from '@anarchitects/modeling-workbench/wasm';
import * as native from '@anarchitects/modeling-workbench/native';
import { openDocumentSession } from '@anarchitects/modeling-metamodel/native';
import er from '@anarchitects/method-pack-er' with { type: 'json' };
import logical from '@anarchitects/method-pack-er/example' with { type: 'json' };
import relational from '@anarchitects/method-pack-relational' with { type: 'json' };
import physical from '@anarchitects/method-pack-relational/example' with { type: 'json' };

// Browsers just await web.init(). In this isolated process supply only the
// installed WASM asset, since Node fetch does not read file URLs.
const asset = new URL(
  'backend_bg.wasm',
  import.meta.resolve('@anarchitects/modeling-workbench/wasm'),
);
const originalFetch = globalThis.fetch;
try {
  globalThis.fetch = async (url) => {
    assert.equal(url.href, asset.href);
    return new Response(await readFile(asset), {
      headers: { 'Content-Type': 'application/wasm' },
    });
  };
  await web.init();
} finally {
  globalThis.fetch = originalFetch;
}

const runtime = {
  contract: 1,
  workbench: '0.0.1',
  core: '0.0.2',
  metamodel: '0.1.1',
};
assert.deepEqual(web.runtime(), runtime);
assert.deepEqual(native.runtime(), runtime);

const scalar = (value) => ({ kind: 'scalar', value });
const physicalName = (name) => ({ 'rel:physical-name': scalar(name) });
const schema = { kind: 'element', modelId: 'sales', id: 'logistics' };

exercise(er, logical, {
  type: 'er:entity',
  properties: {},
  members: [
    {
      id: 'depot-id',
      name: 'Depot ID',
      type: 'er:attribute',
      properties: { 'er:domain': scalar('integer') },
    },
  ],
  groups: { 'er:parts': ['depot-id'] },
});

exercise(relational, physical, {
  // Reserve the schema ID before referring to it from the table.
  prerequisite: {
    id: schema.id,
    name: 'Logistics',
    type: 'rel:schema',
    properties: physicalName('logistics'),
  },
  type: 'rel:table',
  properties: {
    ...physicalName('depots'),
    'rel:schema': { kind: 'reference', value: schema },
  },
  members: ['number', 'region'].map((id) => ({
    id,
    name: id,
    type: 'rel:integer',
    properties: { ...physicalName(id), 'rel:nullable': scalar(false) },
  })),
  // Key order comes from the form, independently of column creation order.
  groups: { 'rel:primary': ['region', 'number'] },
});

function exercise(pack, snapshot, form) {
  // Only the pinned, trusted fixtures supply policy in this demo.
  const { profile } = snapshot;
  const context = {
    runtime,
    profile,
    modelId: 'sales',
    packs: [pack],
    validationRules: pack.constraints.map(({ rule }) => ({
      pack: profile.selections[0].pack,
      rule,
    })),
    defaultRules: [],
    notations: [],
    theme: { id: 'demo', tokens: {} },
    capabilities: { views: true, semantic: true },
  };
  const original = structuredClone(snapshot);
  const initial = openDocumentSession({ snapshot, commands: [] });
  function call(api, session, request) {
    const result = api.execute(context, session, request);
    assert.ok(result.ok, JSON.stringify(result.error));
    return result.value;
  }
  function prepare(session, id, intent) {
    const command = call(web, session, {
      kind: 'command',
      id,
      nextRevision: 'r-' + id,
      actor: 'demo',
      source: { id: 'consumer', revision: '1' },
      intent,
    });
    const preview = call(web, session, { kind: 'prepare', command });
    // Only the JSON command crosses the boundary. The host checks its own
    // canonical session and policy before adopting any candidate.
    const received = JSON.parse(JSON.stringify(command));
    assert.deepEqual(received, command);
    const result = call(native, session, {
      kind: 'prepare',
      command: received,
    });
    assert.deepEqual(result, preview);
    return result;
  }

  const { palette, modelId } = call(web, initial, { kind: 'project' });
  const tool = palette.find((item) => item.target.id === form.type);
  assert.equal(tool.action, 'create-element');
  const { pin, definition } = tool.constraints.find(
    (item) => item.definition.mandatory,
  );
  const subject = { kind: 'element', modelId, id: 'depot' };
  const container = { kind: 'model', id: modelId };
  const elements = [];
  if (form.prerequisite)
    elements.push({
      kind: 'create-element',
      value: { ...form.prerequisite, container },
    });
  elements.push({
    kind: tool.action,
    value: {
      id: subject.id,
      name: 'Depot',
      type: tool.target.id,
      properties: form.properties,
      container,
    },
  });
  const edit = (edits) => ({ kind: 'edit', edits, deletionReviews: [] });
  const incomplete = prepare(initial, 'incomplete', edit(elements));
  assert.equal(incomplete.status, 'rejected');
  assert.ok(
    incomplete.assessment.semantics.diagnostics.some(
      (d) =>
        d.code === 'validation.missing-constraint' &&
        d.location.entity.id === subject.id &&
        d.location.path.at(-1) === pin.id,
    ),
  );
  assert.deepEqual(initial.history.undo, []);

  // Form hints only. Keep an incomplete draft outside the session. Foundation
  // checks ownership, types, values, cardinality and the final references.
  const members = new Map(
    form.members.map(({ id }) => [id, { kind: 'member', modelId, id }]),
  );
  function bind(groups) {
    return definition.roles.map(({ id, cardinality }) => {
      const ids = groups[id] ?? [];
      if (ids.length < cardinality.min)
        throw new Error('Missing members for ' + id);
      return {
        role: id,
        group: {
          members: ids.map((key) => {
            if (!members.has(key))
              throw new Error('Unknown draft member ' + key);
            return members.get(key);
          }),
        },
      };
    });
  }
  const required = definition.roles.find((role) => role.cardinality.min > 0);
  assert.throws(() => bind({}), {
    message: 'Missing members for ' + required.id,
  });
  assert.throws(
    () => bind({ [required.id]: ['unknown'] }),
    /Unknown draft member/,
  );
  const instance = {
    definition: pin,
    roles: bind(form.groups),
    parameters: {},
  };
  const creation = (rows) =>
    edit([
      ...elements,
      ...rows.map((member) => ({
        kind: 'create-member',
        value: { ...member, owner: subject },
      })),
      { kind: 'add-constraint', value: { subject, instance } },
    ]);
  // Let Foundation identify missing properties and map its location back to a row.
  const [first, ...others] = form.members;
  const missing = prepare(
    initial,
    'missing-fields',
    creation([{ ...first, properties: {} }, ...others]),
  );
  assert.equal(missing.status, 'rejected');
  const field = missing.assessment.semantics.diagnostics.find(
    (d) =>
      d.code === 'validation.required-property' &&
      d.location.entity.id === first.id,
  );
  assert.ok(field);
  console.log(first.id, field.location.path.at(-1), field.message);

  const complete = prepare(initial, 'create', creation(form.members));
  assert.equal(
    complete.status,
    'prepared',
    JSON.stringify(complete.diagnostics),
  );
  const current = complete.candidate;
  assert.deepEqual(initial.checkpoint.snapshot, original);
  assert.deepEqual(current.history.undo, ['create']);
  const created = current.checkpoint.snapshot;
  assert.deepEqual(created.constraints.at(-1), { subject, instance });
  assert.deepEqual(created.model.elements.at(-1).properties, form.properties);
  const key = created.constraints
    .at(-1)
    .instance.roles.find((r) => r.role === required.id);
  assert.deepEqual(
    key.group.members.map((m) => m.id),
    form.groups[required.id],
  );

  const reversal = { kind: 'undo', transactionId: current.history.undo.at(-1) };
  const impact = call(web, current, { kind: 'inspect', intent: reversal });
  assert.ok(impact.available);
  const deletionReviews = reviewInverse(current, impact.deletions);
  const undo = prepare(current, 'undo', { ...reversal, deletionReviews });
  assert.equal(undo.status, 'prepared', JSON.stringify(undo.diagnostics));
  assert.deepEqual(undo.candidate.checkpoint.snapshot, {
    ...original,
    model: { ...original.model, revision: 'r-undo' },
  });
  assert.deepEqual(
    undo.candidate.checkpoint.commands.map((receipt) => receipt.command.id),
    ['create', 'undo'],
  );
  assert.deepEqual(undo.candidate.history, { undo: [], redo: ['create'] });
  console.log(
    form.type,
    pin.id,
    'rejected incomplete draft, created and undid one transaction',
  );
}

// Undo removes everything just created. Review only references inside
// this draft, against the actual inverse order in the retained receipt.
function reviewInverse(current, deletions) {
  const created = current.checkpoint.snapshot;
  const inverse = current.checkpoint.commands.at(-1).inverse;
  function resolver({ section, path }) {
    if (section === 'constraints') {
      const index = inverse.findIndex((op) => op.kind === 'remove-constraint');
      assert.ok(index >= 0);
      assert.deepEqual(inverse[index].expected, created.constraints[path[0]]);
      return index;
    }
    const [collection, index] = path;
    assert.equal(section, 'model');
    assert.ok(collection === 'members' || collection === 'elements');
    const owner = created.model[collection][index];
    const kind = collection === 'members' ? 'remove-member' : 'remove-element';
    return inverse.findIndex(
      (op) => op.kind === kind && op.expected.id === owner.id,
    );
  }
  return deletions.map(({ operationIndex, coverage, dependents }) => {
    assert.equal(coverage, 'complete');
    return {
      operationIndex,
      dependents: dependents.map((location) => {
        const index = resolver(location);
        assert.ok(index >= 0 && index < operationIndex);
        return { location, resolvedBy: [index] };
      }),
    };
  });
}
