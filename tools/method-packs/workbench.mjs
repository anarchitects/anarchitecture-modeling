import assert from 'node:assert/strict';
import { basename } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { renderOverview } from './render-overview.mjs';

// Exercise the selected Workbench against the same verified bytes as the
// semantic checks. The host chooses the runtime, rule policy and theme.
export function checkProjection(
  execute,
  original,
  meta,
  checkView,
  runtime = {
    contract: 1,
    workbench: '0.0.2',
    core: '0.0.2',
    metamodel: '0.1.4',
  },
) {
  const { workbench, examples } = original;
  const files =
    workbench.formatVersion === 1 ? [workbench.example] : workbench.examples;
  for (const file of files) {
    const name = basename(file, '.json');
    checkExample(execute, original, examples[name], meta, checkView, runtime);
  }
}

function checkExample(
  execute,
  { pack, policy, workbench },
  snapshot,
  meta,
  checkView,
  runtime,
) {
  const context = {
    runtime,
    modelId: snapshot.model.id,
    profile: snapshot.profile,
    capabilities: { semantic: true, views: true },
    packs: [pack],
    multiplicityRules: workbench.multiplicityRules ?? [],
    validationRules: policy.rules.map((rule) => ({ pack: policy.pack, rule })),
    defaultRules: [],
  };
  const [theme, ...alternatives] = policy.themes ?? [
    { id: 'sample', tokens: { paper: 'white', ink: 'black' } },
  ];
  function project(descriptor, hostTheme = theme, document = snapshot) {
    const input = descriptor?.views
      ? {
          ...document,
          views: descriptor.views,
          notationBindings: descriptor.notationBindings,
        }
      : document;
    return execute(
      { ...context, theme: hostTheme, notations: descriptor?.notations ?? [] },
      {
        checkpoint: { snapshot: input, commands: [] },
        history: { undo: [], redo: [] },
      },
      descriptor
        ? { kind: 'project', presentation: descriptor.presentation }
        : { kind: 'project' },
    );
  }

  const plain = project();
  assert.ok(plain.ok, JSON.stringify(plain.error));
  assert.deepEqual(plain.value.views, []);
  assert.deepEqual(plain.value.appearances, []);
  for (const entry of plain.value.palette) {
    assert.equal(entry.label, entry.target.id);
    assert.equal(entry.meaning, null);
  }

  const result = project(workbench);
  assert.ok(result.ok, JSON.stringify(result.error));
  // Host colors can vary without changing the model, views or projected tokens.
  for (const alternate of alternatives) {
    assert.deepEqual(project(workbench, alternate), result);
  }
  const scene = result.value;
  assert.deepEqual(scene.indicators, []);
  if (workbench.multiplicityRules) {
    // Presentation choices cannot change semantic endpoint bounds.
    assert.deepEqual(scene.multiplicities, plain.value.multiplicities);
    assert.deepEqual(
      scene.multiplicities.map((m) => m.relationship),
      scene.entities
        .filter((e) => e.target.kind === 'relationship')
        .map((e) => e.target),
    );
  }
  const { types } = workbench.presentation;
  for (const { target, label, meaning, labelProperty } of types) {
    const entry = scene.palette.find((p) =>
      isDeepStrictEqual(p.target, target),
    );
    assert.ok(entry, target.id);
    assert.equal(entry.label, label);
    assert.equal(entry.meaning, meaning);
    if (labelProperty) {
      for (const link of snapshot.model.relationships.filter(
        (r) => r.type === target.id,
      )) {
        const entity = scene.entities.find(
          (e) => e.target.kind === 'relationship' && e.target.id === link.id,
        );
        assert.equal(entity.label, link.properties[labelProperty].value);
      }
    }
  }

  const wrong = structuredClone(workbench);
  wrong.presentation.profile.selections[0].pack.version += '-other';
  assert.equal(project(wrong).error.code, 'profile-mismatch');
  const future = structuredClone(workbench);
  future.presentation.contractVersion++;
  assert.equal(project(future).error.code, 'unsupported-version');

  assert.deepEqual(project(), plain);
  if (workbench.formatVersion === 2) {
    assert.deepEqual(scene.entities, plain.value.entities);
    assert.deepEqual(scene.views, []);
    assert.deepEqual(scene.appearances, []);
    checkDetails(
      execute,
      meta,
      { ...context, theme, notations: [] },
      snapshot,
      workbench,
      scene,
      checkView,
    );
    return;
  }
  assert.deepEqual(scene.views, workbench.views);
  assert.ok(scene.appearances.length > 0);
  assert.equal(scene.appearances.length, workbench.notationBindings.length);
  for (const binding of workbench.notationBindings) {
    const appearance = scene.appearances.find((a) =>
      isDeepStrictEqual(a.binding, binding),
    );
    assert.deepEqual(appearance.notation, binding.notation);
    const definition = workbench.notations.find((n) =>
      isDeepStrictEqual(n.reference, binding.notation),
    );
    assert.deepEqual(appearance.appearance, definition.defaults);
  }
  if (workbench.displayHints) {
    const before = structuredClone(scene);
    const legacy = { ...workbench };
    delete legacy.displayHints;
    assert.deepEqual(project(legacy), result);
    checkView({
      guarded: {
        execute,
        meta,
        context: { ...context, theme, notations: workbench.notations },
        presentation: workbench.presentation,
        session: meta.openDocumentSession({
          snapshot: {
            ...snapshot,
            views: workbench.views,
            notationBindings: workbench.notationBindings,
          },
          commands: [],
        }),
      },
      authored: renderOverview(scene, pack, workbench),
      legacy: renderOverview(scene, pack, legacy),
      snapshot: structuredClone(snapshot),
      fallback(document) {
        const projected = project(
          { presentation: workbench.presentation },
          theme,
          document,
        );
        assert.ok(projected.ok, JSON.stringify(projected.error));
        return renderOverview(projected.value, pack, workbench);
      },
    });
    assert.deepEqual(scene, before);
  }
  const unsupported = structuredClone(workbench);
  unsupported.notationBindings[0].notation.version += '-other';
  const refusal = project(unsupported).error;
  assert.equal(refusal.code, 'checkpoint');
  assert.equal(refusal.assessment.semantics.status, 'valid');
  assert.equal(
    refusal.assessment.notation[0].result.diagnostics[0].code,
    'notation.missing-definition',
  );
}

// Consumer proof for format 2. Join sections and links to the public
// projection. No values or entity IDs are stored in the descriptor.
function details(scene, view) {
  const resolve = (ref) => {
    const entry = scene.entities.find((e) => isDeepStrictEqual(e.target, ref));
    assert.ok(entry, JSON.stringify(ref));
    return entry;
  };
  const sections = view.sections.map((section) => {
    const type = scene.palette.find((p) => p.target.id === section.type);
    const rows = scene.entities.filter((e) =>
      isDeepStrictEqual(e.type, type.target),
    );
    return { ...section, rows };
  });
  assert.equal(sections.flatMap((s) => s.rows).length, scene.entities.length);
  const links = [];
  for (const { fields, rows } of sections) {
    for (const row of rows) {
      if (row.links.owner) resolve(row.links.owner);
      for (const field of fields.filter((f) => f.link)) {
        const value = row.properties[field.property];
        if (!value) continue;
        const references = value.kind === 'list' ? value.items : [value];
        for (const [index, ref] of references.entries()) {
          assert.equal(ref.kind, 'reference');
          links.push({ field, from: row, to: resolve(ref.value), index });
        }
      }
    }
  }
  // The input stores its provider. Flow is the reverse of that lookup.
  const connections = links
    .filter(({ field }) => field.link === 'source')
    .map(({ from, to }) => ({ output: to, input: from }));
  return { kind: view.kind, sections, links, connections, resolve };
}

function checkDetails(
  execute,
  meta,
  context,
  snapshot,
  descriptor,
  scene,
  checkView,
) {
  const { presentation, defaultView } = descriptor;
  const session = meta.openDocumentSession({ snapshot, commands: [] });
  const project = { kind: 'project', presentation };
  const run = (request, current = session) => {
    const result = execute(context, current, request);
    assert.ok(result.ok, JSON.stringify(result.error));
    return result.value;
  };
  const initial = details(scene, defaultView);
  const requests = checkView(initial);
  const edits = requests.map((request) => run(request));
  const command = run({
    kind: 'command',
    id: 'change',
    actor: 'editor',
    nextRevision: '1',
    source: { id: 'example', revision: '1' },
    intent: { kind: 'edit', edits, deletionReviews: [] },
  });
  const prepared = run({ kind: 'prepare', command });
  assert.equal(prepared.status, 'prepared');
  assert.equal(prepared.assessment.status, 'valid');
  const stale = run({
    kind: 'prepare',
    command: { ...command, expectedRevision: 'stale' },
  });
  assert.equal(stale.status, 'rejected');
  assert.ok(stale.diagnostics.some((d) => d.code === 'command.stale-revision'));
  const saved = meta.encodeDocument(prepared.candidate.checkpoint, context);
  assert.equal(saved.status, 'encoded');
  const opened = meta.decodeDocument(saved.bytes, context);
  assert.equal(opened.classification, 'valid');
  assert.deepEqual(
    structuredClone(opened.checkpoint),
    prepared.candidate.checkpoint,
  );
  const restored = run(project, meta.openDocumentSession(opened.checkpoint));
  const next = details(restored, defaultView);
  const references = (view) =>
    view.links.map(({ field, from, to, index }) => [
      from.target,
      field.property,
      index,
      to.target,
      to.type,
    ]);
  assert.deepEqual(references(next), references(initial));
  const inputs = { packs: context.packs, rules: context.validationRules };
  const diff = meta.compareDocumentSnapshots({
    contractVersion: '1',
    scope: 'semantic-model',
    before: { snapshot, ...inputs },
    after: { snapshot: opened.checkpoint.snapshot, ...inputs },
  });
  assert.equal(diff.coverage.status, 'complete');
  assert.equal(diff.differences.length, requests.length);
  for (const request of requests) {
    const row = next.resolve(request.target);
    const rename = request.kind === 'rename';
    const path = [
      request.target.kind + 's',
      request.target.id,
      ...(rename ? ['name'] : ['properties', request.property]),
    ];
    const value = rename ? request.value : request.value.value;
    assert.deepEqual(
      rename ? row.label : row.properties[request.property],
      value,
    );
    const change = diff.differences.find((d) =>
      isDeepStrictEqual(d.location.path, path),
    );
    assert.equal(change.kind, 'changed');
    assert.deepEqual(structuredClone(change.after), value);
  }

  // Strict admission returns a located diagnostic instead of a partial
  // scene. A host keeps the original draft and can highlight that field.
  for (const { from, to, field, index } of initial.links) {
    const broken = structuredClone(session);
    const entries = broken.checkpoint.snapshot.model[from.target.kind + 's'];
    const property = entries.find((e) => e.id === from.target.id).properties[
      field.property
    ];
    const ref = property.kind === 'list' ? property.items[index] : property;
    ref.value.id = 'missing';
    const { error } = execute(context, broken, project);
    assert.equal(error.code, 'checkpoint');
    const diagnostic = error.assessment.semantics.diagnostics.find(
      (d) => d.code === 'model.missing-reference',
    );
    assert.deepEqual(diagnostic.location.entity, from.target);
    assert.ok(diagnostic.location.path.includes(field.property));

    // Same entity kind, existing ID, incompatible semantic type.
    const wrong = scene.entities.find(
      (e) => e.target.kind === to.target.kind && e.type.id !== to.type.id,
    );
    if (wrong) {
      ref.value.id = wrong.target.id;
      const refusal = execute(context, broken, project).error;
      assert.equal(refusal.code, 'checkpoint');
      const target = refusal.assessment.semantics.diagnostics.find(
        (d) => d.code === 'validation.reference-target',
      );
      assert.deepEqual(target.location.entity, from.target);
      assert.ok(target.location.path.includes(field.property));
    }
  }
}
