import { readFileSync } from 'node:fs';
// eslint-disable-next-line @nx/enforce-module-boundaries -- Exercise the built public entry.
import * as meta from '@anarchitects/modeling-metamodel';

function fixture() {
  const pack: meta.ModelingPackDefinition = JSON.parse(
    readFileSync(
      new URL(
        '../rust/tests/assessment/member-reference.json',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  const pin = meta.packReference(pack);
  const result = meta.composeModelingProfile(
    {
      id: 'demo',
      version: '1',
      selections: [{ dimension: 'method', pack: pin }],
    },
    [pack],
  );
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  const reference: meta.NotationReference = {
    pack: pin,
    id: 'demo:card',
    version: '2',
  };
  const notation: meta.NotationDefinition = {
    reference,
    type: { pack: pin, kind: 'element', id: 'demo:table' },
    defaults: {
      shape: 'demo:card',
      fillToken: 'surface',
      strokeToken: 'outline',
      textToken: 'text',
    },
    allowedOverrides: { fillToken: ['surface', 'highlight'] },
    accessibility: {
      labelRequired: true,
      nonColorCueRequired: true,
      minimumTextContrast: 4.5,
      minimumGraphicContrast: 3,
    },
  };
  const theme: meta.HostTheme = {
    id: 'test-host',
    tokens: {
      surface: '#ffffff',
      highlight: '#eeeeee',
      outline: '#222222',
      text: '#111111',
    },
  };
  return { composition: result.value, notation, theme };
}

describe('validateNotationRegistry', () => {
  it('checks optional theme coverage for every allowed value before use', () => {
    const { composition, notation, theme } = fixture();
    const registry = [notation];
    expect(meta.validateNotationRegistry({ composition })).toEqual({
      ok: true,
    });
    expect(meta.validateNotationRegistry({ composition, registry })).toEqual({
      ok: true,
    });
    expect(
      meta.validateNotationRegistry({ composition, registry, theme }),
    ).toEqual({
      ok: true,
    });
    const input = {
      composition,
      registry,
      theme: {
        ...theme,
        tokens: { ...theme.tokens, highlight: ' ', outline: '' },
      },
    };
    const original = structuredClone(input);
    const result = meta.validateNotationRegistry(input);
    expect(input).toEqual(original);
    expect(result).toEqual({
      ok: false,
      diagnostics: [
        ['allowedOverrides', 'fillToken', 1],
        ['defaults', 'strokeToken'],
      ].map((path) => ({
        code: 'notation.missing-theme-token',
        severity: 'error',
        notation: notation.reference,
        message: expect.any(String),
        path: ['registry', 0, ...path],
      })),
    });
  });

  it('identifies each invalid field on an unused connector without occurrence diagnostics', () => {
    const { composition, notation } = fixture();
    const connector: meta.NotationDefinition = {
      ...notation,
      reference: { ...notation.reference, id: 'demo:line' },
      type: {
        ...notation.type,
        kind: 'relationship',
        id: 'demo:link',
      },
      defaults: {
        shape: 'line',
        fillToken: 'paper',
        strokeToken: 'ink',
        textToken: 'ink',
      },
      allowedOverrides: { shape: ['line'] },
    };
    const result = meta.validateNotationRegistry({
      composition,
      registry: [notation, connector],
    });
    expect(result).toEqual({
      ok: false,
      diagnostics: [
        ['defaults', 'shape'],
        ['defaults', 'fillToken'],
        ['allowedOverrides', 'shape'],
        ['defaults'],
      ].map((path) => ({
        code: 'notation.invalid-definition',
        severity: 'error',
        notation: connector.reference,
        message: expect.any(String),
        path: ['registry', 1, ...path],
      })),
    });
  });

  it('checks declared contrast thresholds without evaluating host colors', () => {
    const { composition, notation } = fixture();
    const registry = [
      {
        ...notation,
        accessibility: {
          ...notation.accessibility,
          minimumGraphicContrast: 22,
        },
      },
    ];
    const result = meta.validateNotationRegistry({ composition, registry });
    if (result.ok) throw new Error('Expected invalid contrast threshold');
    expect(result.diagnostics[0].path).toEqual([
      'registry',
      0,
      'accessibility',
      'minimumGraphicContrast',
    ]);
  });

  it('requires unique exact pins and types in the owning pack', () => {
    const { composition, notation } = fixture();
    const other = { ...notation.reference.pack, version: '3' };
    const errors = (registry: meta.NotationDefinition[]) => {
      const result = meta.validateNotationRegistry({ composition, registry });
      if (result.ok) throw new Error('Expected registry diagnostics');
      return result.diagnostics.map(({ code, path }) => [code, ...path]);
    };
    expect(errors([notation, notation])).toEqual([
      ['notation.duplicate-definition', 'registry', 1, 'reference'],
    ]);
    expect(
      errors([
        { ...notation, reference: { ...notation.reference, version: '*' } },
      ]),
    ).toEqual([
      ['notation.invalid-definition', 'registry', 0, 'reference', 'version'],
    ]);
    expect(
      errors([
        { ...notation, reference: { ...notation.reference, pack: other } },
      ]),
    ).toEqual([
      ['notation.missing-definition', 'registry', 0, 'reference', 'pack'],
    ]);
    for (const type of [
      { ...notation.type, pack: other },
      { ...notation.type, id: 'demo:missing' as const },
    ]) {
      expect(errors([{ ...notation, type }])).toEqual([
        ['notation.incompatible-type', 'registry', 0, 'type'],
      ]);
    }
  });
});
