import { readFileSync } from 'node:fs';
import { isDeepStrictEqual as equal } from 'node:util';

// Shared by archive admission and the public projection example. Short IDs
// are scoped to one exact method selection, never resolved across packs.
export function validateDisplayHints(overview, pack, profile) {
  const hints = overview.displayHints;
  if (hints === undefined) return;
  function ensure(ok, path) {
    if (!ok) throw new Error('Invalid displayHints.' + path);
  }
  function fields(row, path, keys) {
    ensure(row && equal(Object.keys(row).sort(), keys.toSorted()), path);
  }
  function rows(list, path, keys, visit) {
    ensure(Array.isArray(list), path);
    const seen = new Set();
    for (const [i, row] of list.entries()) {
      const at = path + '[' + i + ']';
      fields(row, at, keys);
      const key = visit(row, at);
      ensure(!seen.has(key), at + ' duplicate selector');
      seen.add(key);
    }
  }

  const { id, version, contractVersion } = pack;
  const pin = { id, version, contractVersion };
  ensure(
    overview.formatVersion === 1 && overview.presentation.contractVersion === 1,
    'contract',
  );
  ensure(
    equal(overview.presentation.profile, profile) &&
      equal(profile.selections, [{ dimension: 'method', pack: pin }]),
    'profile',
  );
  fields(hints, 'fields', [
    'version',
    'namespaces',
    'memberBadges',
    'cardinalities',
  ]);
  ensure(hints.version === 1, 'version');

  function type(row, at, kinds) {
    const matches = pack.types.filter((t) => t.id === row.type);
    ensure(
      matches.length === 1 && kinds.includes(matches[0].kind),
      at + '.type ' + row.type,
    );
    return matches[0];
  }
  function property(owner, row, key, at, target) {
    const field = owner.properties.find((p) => p.id === row[key]);
    const value = field?.value;
    const valid = target
      ? value?.kind === 'reference' &&
        equal(value.target, {
          kind: 'element',
          types: [{ kind: 'element', id: target, pack: pin }],
        })
      : value?.kind === 'scalar' && value.valueType === 'string';
    ensure(field?.required && valid, at + '.' + key + ' ' + row[key]);
  }

  const grouped = new Set();
  rows(
    hints.namespaces,
    'namespaces',
    ['type', 'nameProperty', 'members'],
    (ns, at) => {
      const owner = type(ns, at, ['element']);
      property(owner, ns, 'nameProperty', at);
      rows(
        ns.members,
        at + '.members',
        ['type', 'referenceProperty', 'nameProperty'],
        (member, path) => {
          const child = type(member, path, ['element']);
          ensure(
            !grouped.has(child.id) &&
              !hints.namespaces.some((n) => n?.type === child.id),
            path + '.type',
          );
          grouped.add(child.id);
          property(child, member, 'referenceProperty', path, owner.id);
          property(child, member, 'nameProperty', path);
          return child.id;
        },
      );
      ensure(ns.members.length, at + '.members');
      return owner.id;
    },
  );
  rows(
    hints.memberBadges,
    'memberBadges',
    ['type', 'constraint', 'role', 'badge'],
    (row, at) => {
      const owner = type(row, at, ['element', 'relationship']);
      const definition = pack.constraints.find((c) => c.id === row.constraint);
      ensure(
        definition &&
          owner.constraints.some((c) =>
            equal(c, { id: definition.id, pack: pin }),
          ),
        at + '.constraint ' + row.constraint,
      );
      const role = definition.roles.find((r) => r.id === row.role);
      ensure(role?.ordered === true, at + '.role ' + row.role);
      ensure(typeof row.badge === 'string' && row.badge.trim(), at + '.badge');
      return JSON.stringify([owner.kind, owner.id, definition.id, role.id]);
    },
  );
  rows(
    hints.cardinalities,
    'cardinalities',
    ['type', 'sourceProperty', 'targetProperty'],
    (row, at) => {
      const edge = type(row, at, ['relationship']);
      property(edge, row, 'sourceProperty', at);
      property(edge, row, 'targetProperty', at);
      ensure(row.sourceProperty !== row.targetProperty, at + '.targetProperty');
      return edge.id;
    },
  );
}

if (import.meta.main) {
  const { overview, pack, profile } = JSON.parse(readFileSync(0, 'utf8'));
  validateDisplayHints(overview, pack, profile);
}
