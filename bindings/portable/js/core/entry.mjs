import { loadBackend } from './loader.mjs';

const backend = loadBackend('modeling-core');
export const {
  createModelId,
  createElementId,
  createRelationshipId,
  createMemberId,
  createModelRevision,
  createViewId,
  createElementOccurrenceId,
  createConnectorOccurrenceId,
} = backend;

export function createModel(id, name, profile) {
  const { formatVersion, revision } = backend.emptyModel(
    id,
    name,
    profile.id,
    profile.version,
  );
  return {
    formatVersion,
    id,
    revision,
    name,
    profile: { ...profile },
    elements: [],
    relationships: [],
    members: [],
  };
}

const plain = (v) =>
  typeof v === 'object' &&
  v !== null &&
  (Object.getPrototypeOf(v) === null ||
    Object.getPrototypeOf(v) === Object.prototype);

function scope(model) {
  const keys = new Map();
  function key(s) {
    if (!keys.has(s)) keys.set(s, keys.size);
    return keys.get(s);
  }
  const document = {
    model: key(model.id),
    elements: model.elements.map((e) => key(e.id)),
    members: model.members.map((e) => key(e.id)),
    relationships: model.relationships.map((e) => key(e.id)),
  };
  function reference(r) {
    return plain(r)
      ? {
          kind: typeof r.kind === 'string' ? r.kind : null,
          id: typeof r.id === 'string' && r.id.trim() ? key(r.id) : null,
          model: key(r.modelId),
        }
      : {};
  }
  return { document, reference, key };
}
export function validateModelReference(
  model,
  ref,
  location,
  allowed = ['model', 'element', 'member', 'relationship'],
) {
  const input = scope(model);
  const issue = backend.inspectReference(
    input.document,
    input.reference(ref),
    allowed,
  );
  return issue ? [{ ...issue, severity: 'error', location }] : [];
}
export function validateModelValue(model, value, location) {
  return inspectValue(scope(model), value, location);
}
function inspectValue(input, value, location) {
  const nodes = [],
    paths = [],
    active = new Set();
  function visit(v, path) {
    paths.push(path);
    if (!plain(v)) {
      nodes.push({ shape: 'non-record' });
      return;
    }
    if (active.has(v)) {
      nodes.push({ shape: 'cycle' });
      return;
    }
    active.add(v);
    const node = {
      keys: Object.keys(v),
      kind: typeof v.kind === 'string' ? v.kind : null,
    };
    nodes.push(node);
    switch (v.kind) {
      case 'scalar':
        node.scalar =
          v.value === null ||
          ['string', 'boolean'].includes(typeof v.value) ||
          Number.isFinite(v.value);
        break;
      case 'reference':
        node.reference = input.reference(v.value);
        break;
      case 'list':
        node.array = Array.isArray(v.items);
        if (node.array)
          for (let i = 0; i < v.items.length; i++)
            visit(v.items[i], [...path, 'items', i]);
        break;
      case 'record':
        node.plain = plain(v.fields);
        if (node.plain)
          for (const [k, item] of Object.entries(v.fields))
            visit(item, [...path, 'fields', k]);
        break;
    }
    active.delete(v);
  }
  visit(value, location.path);
  return backend
    .inspectValues(input.document, nodes)
    .map(({ node, reference, code, message }) => ({
      code,
      message,
      severity: 'error',
      location: {
        ...location,
        path: reference ? [...paths[node], 'value'] : paths[node],
      },
    }));
}
export function validateViews(model, views) {
  const numeric = (v) =>
    typeof v === 'number' && Number.isFinite(v) ? v : null;
  const point = (p) => ({ x: numeric(p.x), y: numeric(p.y) });
  const clean = views.map((v) => ({
    ...v,
    elements: v.elements.map((e) => ({
      ...e,
      bounds: {
        ...point(e.bounds),
        width: numeric(e.bounds.width),
        height: numeric(e.bounds.height),
      },
    })),
    connectors: v.connectors.map((e) => ({
      ...e,
      waypoints: e.waypoints.map(point),
    })),
  }));
  return backend.validateViews(model, clean);
}
export function validateModelStructure(model) {
  const input = scope(model);
  const text = (v) => (typeof v === 'string' ? v : '');
  const token = (v) => (text(v).trim() ? ':' : '!') + input.key(v);
  function reference(r) {
    if (!plain(r)) return {};
    return {
      kind: typeof r.kind === 'string' ? r.kind : null,
      id: text(r.id).trim() ? token(r.id) : '',
      modelId: token(r.modelId),
    };
  }
  const skeleton = {
    id: token(model.id),
    revision: token(model.revision),
    name: text(model.name),
    formatVersion: model.formatVersion === 2 ? 2 : 0,
    profile: {
      id: text(model.profile.id),
      version: text(model.profile.version),
    },
  };
  const collections = [
    ['elements', 'element', ['container']],
    ['members', 'member', ['owner']],
    ['relationships', 'relationship', ['source', 'target']],
  ];
  for (const [key, , refs] of collections)
    skeleton[key] = model[key].map((e) => ({
      id: token(e.id),
      type: text(e.type),
      name: '',
      properties: {},
      ...Object.fromEntries(refs.map((k) => [k, reference(e[k])])),
    }));
  const { diagnostics: structural } = backend.validateModelStructure(skeleton);
  const diagnostics = [],
    entities = new Map(),
    cycles = [];
  for (const issue of structural) {
    const [, key, i] = issue.location.path;
    issue.location.modelId = model.id;
    if (!issue.location.entity) {
      diagnostics.push(issue);
      continue;
    }
    issue.location.entity.id = model[key][i].id;
    issue.location.entity.modelId = model.id;
    if (issue.code === 'model.containment-cycle') cycles.push(issue);
    else {
      const row = key + ':' + i;
      if (!entities.has(row)) entities.set(row, []);
      entities.get(row).push(issue);
    }
  }
  for (const [key, kind] of collections)
    for (const [i, e] of model[key].entries()) {
      diagnostics.push(...(entities.get(key + ':' + i) ?? []));
      const at = {
        modelId: model.id,
        entity: { kind, modelId: model.id, id: e.id },
        path: ['model', key, i, 'properties'],
      };
      for (const issue of inspectValue(
        input,
        { kind: 'record', fields: e.properties },
        at,
      )) {
        if (issue.location.path[4] === 'fields')
          issue.location.path.splice(4, 1);
        diagnostics.push(issue);
      }
    }
  diagnostics.push(...cycles);
  return { valid: diagnostics.length === 0, diagnostics };
}
