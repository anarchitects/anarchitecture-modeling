// Original host-owned data. Nothing here is an installed method or a renderer.
export function fixture(method) {
  const logical = method === 'logical';
  const id = logical ? 'sample:entity' : 'sample:concept';
  const identity = { id: method, version: '1' };
  const pack = { ...identity, contractVersion: '1' };
  const profile = { ...identity, selections: [{ dimension: 'method', pack }] };
  const target = { pack, kind: 'element', id };
  const label = logical ? 'Entity' : 'Concept';
  const presentation = {
    contractVersion: 1,
    profile,
    types: [{ target, label, meaning: 'A named ' + label.toLowerCase() }],
  };
  const modelId = 'notebook';
  const subject = { kind: 'element', modelId, id: 'one' };
  const view = { modelId, id: 'diagram' };
  const occurrence = { kind: 'element-occurrence', id: 'box' };
  const notation = { pack, id: 'sample:card', version: '1' };
  const bounds = { x: 10, y: 15, width: 120, height: 60 };
  const context = {
    runtime: {
      contract: 1,
      workbench: '0.0.0',
      core: '0.0.2',
      metamodel: '0.1.1',
    },
    modelId,
    profile,
    capabilities: { semantic: true, views: true },
    packs: [
      {
        ...pack,
        displayName: label,
        implementation: 'complete',
        dimensions: ['method'],
        requires: [],
        conflicts: [],
        types: [
          {
            kind: 'element',
            id,
            properties: logical
              ? [
                  {
                    id: 'sample:description',
                    required: false,
                    value: { kind: 'scalar', valueType: 'string' },
                  },
                ]
              : [],
            constraints: [],
          },
        ],
        constraints: [],
        extensions: [],
      },
    ],
    validationRules: [],
    defaultRules: [],
    notations: [
      {
        reference: notation,
        type: target,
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
    theme: { id: 'sample', tokens: { ink: 'black', paper: 'white' } },
  };
  const session = {
    checkpoint: {
      snapshot: {
        model: {
          formatVersion: 2,
          id: modelId,
          revision: '0',
          name: 'Notebook',
          profile: identity,
          elements: [
            {
              id: subject.id,
              type: id,
              name: 'First',
              container: { kind: 'model', id: modelId },
              properties: {},
            },
          ],
          members: [],
          relationships: [],
        },
        profile,
        constraints: [],
        extensions: [],
        applied: [],
        baselines: [],
        views: [
          {
            ...view,
            name: 'Overview',
            elements: [
              {
                ...occurrence,
                target: subject,
                bounds,
                overrides: {},
                accessibility: { label: 'First' },
              },
            ],
            connectors: [],
          },
        ],
        notationBindings: [{ view, occurrence, notation }],
      },
      commands: [],
    },
    history: { undo: [], redo: [] },
  };
  if (logical) {
    const model = session.checkpoint.snapshot.model;
    const destination = { ...subject, id: 'destination' };
    model.elements.push({
      ...model.elements[0],
      id: destination.id,
      name: 'Second',
    });
    const edge = { pack, kind: 'relationship', id: 'sample:references' };
    context.packs[0].types.push(
      {
        kind: 'member',
        id: 'sample:column',
        owners: [target],
        properties: [],
        constraints: [],
      },
      {
        kind: edge.kind,
        id: edge.id,
        endpointPairs: [
          {
            source: { role: 'sample:from', types: [target] },
            target: { role: 'sample:to', types: [target] },
          },
        ],
        properties: [
          {
            id: 'sample:caption',
            required: false,
            value: { kind: 'scalar', valueType: 'string' },
          },
        ],
        constraints: [],
      },
    );
    model.members.push({
      id: 'number',
      name: 'Number',
      type: 'sample:column',
      owner: subject,
      properties: {},
    });
    model.relationships.push({
      id: 'link',
      type: edge.id,
      source: subject,
      target: destination,
      properties: {
        'sample:caption': { kind: 'scalar', value: 'References second' },
      },
    });
    presentation.types.push({
      target: edge,
      label: 'Reference',
      meaning: 'A link between entities',
      labelProperty: 'sample:caption',
    });
  }
  return {
    context,
    session,
    presentation,
    subject,
    placement: { ...occurrence, view },
    bounds,
  };
}
