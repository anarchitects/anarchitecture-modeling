import assert from 'node:assert/strict';
import { basename } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

// Exercise the published Workbench against the same verified bytes as the
// semantic checks. The host chooses the runtime, rule policy and theme.
export function checkProjection(
  execute,
  { pack, policy, examples, workbench },
) {
  const snapshot = examples[basename(workbench.example, '.json')];
  const context = {
    runtime: {
      contract: 1,
      workbench: '0.0.1',
      core: '0.0.2',
      metamodel: '0.1.1',
    },
    modelId: snapshot.model.id,
    profile: snapshot.profile,
    capabilities: { semantic: true, views: true },
    packs: [pack],
    validationRules: policy.rules.map((rule) => ({ pack: policy.pack, rule })),
    defaultRules: [],
  };
  const [theme, ...alternatives] = policy.themes ?? [
    { id: 'sample', tokens: { paper: 'white', ink: 'black' } },
  ];
  function project(descriptor, hostTheme = theme) {
    const input = descriptor
      ? {
          ...snapshot,
          views: descriptor.views,
          notationBindings: descriptor.notationBindings,
        }
      : snapshot;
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
  assert.deepEqual(scene.views, workbench.views);
  assert.deepEqual(scene.indicators, []);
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

  const unsupported = structuredClone(workbench);
  unsupported.notationBindings[0].notation.version += '-other';
  const refusal = project(unsupported).error;
  assert.equal(refusal.code, 'checkpoint');
  assert.equal(refusal.assessment.semantics.status, 'valid');
  assert.equal(
    refusal.assessment.notation[0].result.diagnostics[0].code,
    'notation.missing-definition',
  );
  assert.deepEqual(project(), plain);
}
