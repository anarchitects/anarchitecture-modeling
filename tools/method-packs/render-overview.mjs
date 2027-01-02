import { isDeepStrictEqual as equal } from 'node:util';
import { validateDisplayHints } from './display-hints.mjs';

// A plain-text host for one projected view, or the document if it has no
// views. Always join on references. Labels and qualified names can collide.
export function renderOverview(scene, pack, overview, view = scene.views[0]) {
  validateDisplayHints(overview, pack, scene.profile);
  const {
    namespaces = [],
    memberBadges = [],
    cardinalities = [],
  } = overview.displayHints ?? {};
  const entities = scene.entities;
  function resolve(ref) {
    const entity = entities.find((e) => equal(e.target, ref));
    if (!entity)
      throw new Error('Unresolved display target ' + JSON.stringify(ref));
    return entity;
  }
  const badges = new Map();
  for (const owner of entities) {
    for (const hint of memberBadges.filter((h) => h.type === owner.type.id)) {
      for (const group of owner.groups) {
        if (group.definition.id !== hint.constraint) continue;
        const role = group.roles.find((r) => r.role === hint.role);
        role?.group.members.forEach((ref, i) => {
          const member = resolve(ref);
          if (!badges.has(member)) badges.set(member, []);
          badges.get(member).push(hint.badge + (i + 1));
        });
      }
    }
  }

  function qualify(entity) {
    for (const ns of namespaces) {
      const field = ns.members.find((m) => m.type === entity.type.id);
      if (!field) continue;
      const scope = resolve(entity.properties[field.referenceProperty].value);
      if (scope.type.id !== ns.type)
        throw new Error('Incompatible namespace ' + scope.type.id);
      return {
        scope,
        label:
          scope.properties[ns.nameProperty].value +
          '.' +
          entity.properties[field.nameProperty].value,
      };
    }
    return { scope: null, label: entity.label };
  }

  // Authored occurrences, including repeated targets, take precedence.
  const cards = view
    ? view.elements.map((o) => resolve(o.target))
    : entities.filter(
        (e) =>
          e.target.kind === 'element' &&
          !namespaces.some((n) => n.type === e.type.id),
      );
  const links = view
    ? view.connectors.map((o) => resolve(o.target))
    : entities.filter((e) => e.target.kind === 'relationship');
  const sections = new Map();
  for (const card of cards) {
    const { scope, label } = qualify(card);
    if (!sections.has(scope))
      sections.set(scope, scope ? ['[' + scope.label + ']'] : []);
    const lines = sections.get(scope);
    lines.push(label);
    for (const member of entities.filter((e) =>
      equal(e.links.owner, card.target),
    )) {
      lines.push(
        '  ' + [member.label, ...(badges.get(member) ?? [])].join(' '),
      );
    }
  }
  const lines = [...sections.values()].flat();
  for (const edge of links) {
    const hint = cardinalities.find((c) => c.type === edge.type.id);
    const from = qualify(resolve(edge.links.source)).label;
    const to = qualify(resolve(edge.links.target)).label;
    lines.push(
      [
        from,
        ...(hint ? [edge.properties[hint.sourceProperty].value] : []),
        '—',
        edge.label,
        '→',
        ...(hint ? [edge.properties[hint.targetProperty].value] : []),
        to,
      ].join(' '),
    );
  }
  return lines.join('\n');
}
