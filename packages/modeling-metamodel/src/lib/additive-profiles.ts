import type {
  MetamodelDiagnostic,
  ModelingPackDefinition,
  PackReference,
  PropertyDefinition,
  ValueDefinition,
  TypeDefinition,
} from './contracts.js';
import { samePack } from './definition-checks.js';
import { compareText } from './semantic-comparison-data.js';

function byId(a: { id: string }, b: { id: string }): number {
  return compareText(a.id, b.id);
}

export function comparePackPins(a: PackReference, b: PackReference): number {
  return (
    byId(a, b) ||
    compareText(a.version, b.version) ||
    compareText(a.contractVersion, b.contractVersion)
  );
}

// Run only after schema validation has excluded recursive inline declarations.
// Ordered instance values (including defaults) are left intact.
function canonicalValue(value: ValueDefinition): ValueDefinition {
  if (value.kind === 'record')
    return { ...value, fields: canonicalProperties(value.fields) };
  if (value.kind === 'list')
    return { ...value, items: canonicalValue(value.items) };
  return value;
}

function canonicalProperties(
  properties: readonly PropertyDefinition[],
): PropertyDefinition[] {
  return [...properties]
    .sort(byId)
    .map((p) => ({ ...p, value: canonicalValue(p.value) }));
}

export function canonicalBoundPack(
  pack: ModelingPackDefinition,
): ModelingPackDefinition {
  const addition = pack.additiveProfile;
  return {
    ...pack,
    requires: [...pack.requires].sort(comparePackPins),
    conflicts: [...pack.conflicts].sort(comparePackPins),
    types: [...pack.types]
      .sort((a, b) => compareText(a.kind, b.kind) || byId(a, b))
      .map((type) => ({
        ...type,
        properties: canonicalProperties(type.properties),
        constraints: [...type.constraints].sort(byId),
      })),
    constraints: [...pack.constraints].sort(byId),
    ...(addition && {
      additiveProfile: {
        ...addition,
        targets: [...addition.targets].sort(
          (a, b) =>
            comparePackPins(a.pack, b.pack) ||
            compareText(a.kind, b.kind) ||
            byId(a, b),
        ),
        properties: canonicalProperties(addition.properties),
      },
    }),
  };
}

/** Build an effective type without turning either input manifest into a new registry entry. */
export function effectiveType(
  packs: readonly ModelingPackDefinition[],
  owner: PackReference,
  type: TypeDefinition,
  propertySources?: Map<string, PackReference>,
): TypeDefinition {
  let bound: TypeDefinition | undefined;
  for (const pack of packs) {
    const addition = pack.additiveProfile;
    if (
      !addition?.targets.some(
        (target) =>
          samePack(target.pack, owner) &&
          target.kind === type.kind &&
          target.id === type.id,
      )
    )
      continue;
    const current: TypeDefinition = bound ?? type;
    const pin = {
      id: pack.id,
      version: pack.version,
      contractVersion: pack.contractVersion,
    };
    for (const property of addition.properties)
      propertySources?.set(property.id, pin);
    bound = {
      ...current,
      properties: [...current.properties, ...addition.properties],
      constraints: [
        ...current.constraints,
        ...pack.constraints.map((c) => ({ pack: pin, id: c.id })),
      ],
    };
  }
  return bound ?? type;
}

/** Run after ordinary declaration and exact dependency checks. Base-only cycles retain their original semantics. */
export function inspectAttachments(
  packs: readonly ModelingPackDefinition[],
): MetamodelDiagnostic[] {
  const profiles = packs.filter((p) => p.additiveProfile);
  if (!profiles.length) return [];
  const diagnostics: MetamodelDiagnostic[] = [];
  const byId = new Map(packs.map((p) => [p.id, p]));
  for (const profile of profiles) {
    const seen = new Set<string>();
    function reachesProfile(ref: PackReference): boolean {
      if (ref.id === profile.id) return true;
      if (seen.has(ref.id)) return false;
      seen.add(ref.id);
      return byId.get(ref.id)?.requires.some(reachesProfile) ?? false;
    }
    if (profile.requires.some(reachesProfile))
      diagnostics.push({
        code: 'incompatible-profile',
        path: 'packs.' + profile.id + '.requires',
        message: 'A dependency cycle reaches this additive profile.',
      });
  }
  for (const pack of packs) {
    for (const type of pack.types) {
      const bound = effectiveType(profiles, pack, type);
      if (bound === type) continue;
      for (const group of ['properties', 'constraints'] as const) {
        const ids = new Set<string>();
        for (const declaration of bound[group]) {
          if (ids.has(declaration.id))
            diagnostics.push({
              code: 'duplicate-definition',
              path: `types.${type.kind}.${type.id}.${group}.${declaration.id}`,
              message:
                'A binding cannot replace or repeat an existing declaration.',
            });
          ids.add(declaration.id);
        }
      }
    }
  }
  return diagnostics;
}
