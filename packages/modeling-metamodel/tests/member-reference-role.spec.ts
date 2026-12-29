import { readFileSync } from 'node:fs';
import { parse, stringify } from 'yaml';
// eslint-disable-next-line @nx/enforce-module-boundaries -- Exercise the built public entry.
import * as meta from '@anarchitects/modeling-metamodel';

const fixtures = new URL('../rust/tests/assessment/', import.meta.url);
const bytes = readFileSync(new URL('member-reference-document.json', fixtures));
const pack: meta.ModelingPackDefinition = JSON.parse(
  readFileSync(new URL('member-reference.json', fixtures), 'utf8'),
);
const pin = meta.packReference(pack);
const [pairs, membership] = pack.constraints;
const { memberReference, ...bare } = membership;
if (!memberReference) throw new Error('Missing test declaration');

function context(definition = pack): meta.DocumentContext {
  return {
    packs: [definition],
    validationRules: definition.constraints.map(({ rule }) => ({
      pack: pin,
      rule,
    })),
    defaultRules: [],
    theme: { id: 'demo', tokens: {} },
    notations: [],
  };
}

function fixture() {
  const decoded = meta.decodeDocument(bytes, context());
  if (decoded.status !== 'decoded')
    throw new Error(JSON.stringify(decoded.diagnostics));
  return decoded.checkpoint;
}

describe('member-reference-role v1', () => {
  it('composes JSON and YAML declarations and preserves the exact configuration through the public bindings', () => {
    const { snapshot } = fixture();
    for (const definition of [pack, parse(stringify(pack))]) {
      const result = meta.composeModelingProfile(snapshot.profile, [
        definition,
      ]);
      if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
      expect(result.value.packs).toEqual([pack]);
      const ctx = context(result.value.packs[0]);
      const decoded = meta.decodeDocument(bytes, ctx);
      expect(decoded).toMatchObject({
        status: 'decoded',
        classification: 'valid',
      });
      expect(meta.encodeDocument(fixture(), ctx)).toMatchObject({
        status: 'encoded',
        classification: 'valid',
      });
    }
  });

  it('rejects a link with the same endpoints containing the member only in the opposite role', () => {
    const { snapshot } = fixture();
    const [ordered, shipped] = snapshot.model.members;
    const crossed = { ...shipped, properties: ordered.properties };
    const checkpoint = {
      snapshot: {
        ...snapshot,
        model: { ...snapshot.model, members: [ordered, crossed] },
      },
      commands: [],
    };
    const result = meta.assessDocument(checkpoint, context());
    expect(result).toMatchObject({
      status: 'invalid',
      semantics: {
        structure: 'valid',
        semantics: 'complete',
        diagnostics: [
          {
            code: 'validation.member-reference-role',
            location: {
              entity: { kind: 'member', id: 'shipped' },
              path: ['model', 'members', 1, 'properties', 'demo:via'],
            },
            provenance: {
              constraint: { id: membership.id, pack: pin },
              rule: membership.rule,
            },
          },
        ],
      },
    });
    const ctx = context();
    expect(
      meta.assessDocument(checkpoint, {
        ...ctx,
        validationRules: ctx.validationRules.slice(0, 1),
      }),
    ).toMatchObject({
      status: 'unsupported',
      semantics: { semantics: 'partial' },
    });
  });

  it('diagnoses absent and ambiguous bindings and leaves dangling links to structural validation', () => {
    const { snapshot } = fixture();
    const [first, second, ...checks] = snapshot.constraints;
    const assess = (constraints: meta.ConstraintBinding[]) =>
      meta
        .assessDocument(
          { snapshot: { ...snapshot, constraints }, commands: [] },
          context(),
        )
        .semantics.diagnostics.map((d) => d.code);
    expect(assess([first, ...checks])).toContain(
      'validation.missing-reference-binding',
    );
    const other = { ...first, subject: second.subject };
    expect(assess([first, second, other, ...checks])).toContain(
      'validation.ambiguous-reference-binding',
    );
    const incomplete = {
      ...second,
      instance: {
        ...second.instance,
        roles: second.instance.roles.slice(0, 1),
      },
    };
    expect(assess([first, incomplete, ...checks])).toContain(
      'validation.missing-role',
    );
    const model = {
      ...snapshot.model,
      relationships: snapshot.model.relationships.slice(0, 1),
    };
    const dangling = meta.assessDocument(
      {
        snapshot: { ...snapshot, model, constraints: [first, ...checks] },
        commands: [],
      },
      context(),
    );
    expect(dangling.semantics.structure).toBe('invalid');
    expect(dangling.semantics.diagnostics.map((d) => d.code)).toContain(
      'model.missing-reference',
    );
  });

  it('never reports complete success for a registered future operator version', () => {
    const { rule } = membership;
    const future = {
      ...membership,
      rule: { ...rule, operator: { ...rule.operator, version: '2' } },
    };
    const result = meta.assessDocument(
      fixture(),
      context({ ...pack, constraints: [pairs, future] }),
    );
    expect(result).toMatchObject({
      status: 'unsupported',
      semantics: { semantics: 'partial' },
    });
  });

  it('keeps the property, binding and role under pack control', () => {
    const { snapshot } = fixture();
    const wrongPin = { ...pin, version: '1' };
    const binding = { ...memberReference.binding, pack: wrongPin };
    for (const invalid of [
      bare,
      { ...membership, memberReference: { ...memberReference, binding } },
      { ...membership, roles: pairs.roles },
    ]) {
      expect(
        meta.composeModelingProfile(snapshot.profile, [
          { ...pack, constraints: [pairs, invalid] },
        ]).ok,
      ).toBe(false);
    }

    const checks = snapshot.constraints.slice(0, -1);
    const missing = meta.assessDocument(
      { snapshot: { ...snapshot, constraints: checks }, commands: [] },
      context(),
    );
    expect(missing.semantics.diagnostics.map((d) => d.code)).toEqual([
      'validation.missing-constraint',
    ]);
    const last = snapshot.constraints[3];
    checks.push({
      ...last,
      instance: {
        ...last.instance,
        parameters: {
          'demo:role': { kind: 'scalar', value: 'foundation:target' },
        },
      },
    });
    const extra = meta.assessDocument(
      { snapshot: { ...snapshot, constraints: checks }, commands: [] },
      context(),
    );
    expect(extra).toMatchObject({
      status: 'unsupported',
      semantics: {
        semantics: 'partial',
        diagnostics: [{ code: 'validation.unsupported-parameters' }],
      },
    });
  });

  it('detects changed role semantics under an unchanged pack pin', () => {
    const { snapshot } = fixture();
    const ctx = context();
    const before = { snapshot, packs: ctx.packs, rules: ctx.validationRules };
    const changed: meta.ConstraintDefinition = {
      ...membership,
      memberReference: {
        ...memberReference,
        role: 'foundation:target',
      },
    };
    const after = {
      ...before,
      packs: [{ ...pack, constraints: [pairs, changed] }],
    };
    expect(
      meta.compareDocumentSnapshots({
        contractVersion: '1',
        scope: 'semantic-model',
        before,
        after,
      }),
    ).toMatchObject({
      status: 'incompatible',
      diagnostics: [
        { code: 'comparison.definitions', side: 'both' },
        {
          code: 'validation.member-reference-role',
          side: 'after',
          location: { path: ['members', 'ordered', 'properties', 'demo:via'] },
        },
        {
          code: 'validation.member-reference-role',
          side: 'after',
          location: { path: ['members', 'shipped', 'properties', 'demo:via'] },
        },
      ],
    });
  });
});
