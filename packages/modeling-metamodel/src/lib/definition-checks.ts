import {
  METAMODEL_CONTRACT_VERSION,
  PROFILE_DIMENSIONS,
  type Cardinality,
  type MetamodelDiagnostic,
  type ModelingPackDefinition,
  type PackReference,
  type PropertyDefinition,
  type TypeKind,
  type TypeReference,
  type ValueDefinition,
} from './contracts.js';

import {
  namespacedId,
  validExternalDeclaration,
} from './external-references.js';

/** Concrete numeric release tokens, not ranges, wildcards or mutable tags. */
export function isExactVersion(version: string): boolean {
  return /^\d+(?:\.\d+)*(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(
    version,
  );
}

const ADDITIVE_CONTRACT = '1.1';
export function supportsPackContract(version: string): boolean {
  return (
    version === METAMODEL_CONTRACT_VERSION ||
    version === ADDITIVE_CONTRACT ||
    version === '1.2'
  );
}

export function samePack(a: PackReference, b: PackReference): boolean {
  return (
    a.id === b.id &&
    a.version === b.version &&
    a.contractVersion === b.contractVersion
  );
}

/** Manifest integrity checks only; model values and rule semantics belong to #17. */
export function inspectDefinitions(
  packs: readonly ModelingPackDefinition[],
): MetamodelDiagnostic[] {
  const diagnostics: MetamodelDiagnostic[] = [];
  const report = (
    code: MetamodelDiagnostic['code'],
    path: string,
    message: string,
  ) => diagnostics.push({ code, path, message });
  function namespaced(id: string, path: string) {
    if (!namespacedId(id)) {
      report(
        'invalid-definition',
        path,
        'Expected a nonblank namespace:local identifier without whitespace.',
      );
    }
  }
  function version(value: string, path: string) {
    if (!isExactVersion(value))
      report(
        'invalid-definition',
        path,
        'Expected an exact release version, not a range or tag.',
      );
  }
  function pin(reference: PackReference, path: string) {
    if (!reference.id.trim())
      report('invalid-definition', path, 'Pack ID must be nonblank.');
    version(reference.version, `${path}.version`);
    if (!supportsPackContract(reference.contractVersion)) {
      report(
        'incompatible-contract',
        path,
        `Unsupported contract ${reference.contractVersion}.`,
      );
    }
  }
  function unique(ids: readonly string[], path: string) {
    const seen = new Set<string>();
    for (const id of ids) {
      if (seen.has(id))
        report('duplicate-definition', path, `Duplicate definition ${id}.`);
      seen.add(id);
    }
  }
  function cardinality(value: Cardinality, path: string) {
    if (
      !Number.isSafeInteger(value.min) ||
      value.min < 0 ||
      (value.max !== null &&
        (!Number.isSafeInteger(value.max) || value.max < value.min))
    ) {
      report(
        'invalid-definition',
        path,
        'Cardinality requires nonnegative integer bounds, max >= min or null.',
      );
    }
  }
  // Every referenced type in an additive declaration must have an explicit module dependency.
  let requiredModules: readonly PackReference[] | undefined;
  function typeReference(
    reference: TypeReference,
    kind: TypeKind,
    path: string,
  ) {
    pin(reference.pack, path);
    if (
      requiredModules &&
      !requiredModules.some((module) => samePack(module, reference.pack))
    )
      report(
        'incompatible-profile',
        path,
        'Declare the referenced module as an exact dependency.',
      );
    namespaced(reference.id, path);
    const definitions = packs
      .filter((pack) => samePack(pack, reference.pack))
      .flatMap((pack) =>
        pack.types.filter(
          (type) => type.id === reference.id && type.kind === kind,
        ),
      );
    if (reference.kind !== kind || definitions.length !== 1) {
      report(
        'missing-definition',
        path,
        `Expected exactly one ${kind} definition for ${reference.id} in the pinned pack.`,
      );
    }
  }
  function typeReferences(
    references: readonly TypeReference[],
    kind: TypeKind,
    path: string,
  ) {
    if (!references.length)
      report(
        'invalid-definition',
        path,
        'At least one allowed type is required.',
      );
    references.forEach((reference, index) =>
      typeReference(reference, kind, `${path}[${index}]`),
    );
  }
  function properties(
    definitions: readonly PropertyDefinition[],
    path: string,
    ancestors: Set<ValueDefinition>,
    externalAllowed = false,
  ) {
    unique(
      definitions.map((property) => property.id),
      path,
    );
    for (const property of definitions) {
      namespaced(property.id, `${path}.${property.id}`);
      if (
        Object.hasOwn(property, 'externalReference') &&
        (!externalAllowed || !validExternalDeclaration(property))
      )
        report(
          'invalid-definition',
          path + '.' + property.id,
          'Use the exact external reference v1 declaration on a top-level contract-1.2 module property without a default.',
        );
      valueDefinition(property.value, `${path}.${property.id}`, ancestors);
    }
  }
  function valueDefinition(
    value: ValueDefinition,
    path: string,
    ancestors: Set<ValueDefinition>,
  ) {
    if (ancestors.has(value)) {
      report(
        'invalid-definition',
        path,
        'Recursive inline value definitions are not supported.',
      );
      return;
    }
    const nested = new Set(ancestors).add(value);
    switch (value.kind) {
      case 'scalar':
        for (const permitted of value.permittedValues ?? []) {
          if (
            (value.valueType === 'null'
              ? permitted !== null
              : typeof permitted !== value.valueType) ||
            (typeof permitted === 'number' && !Number.isFinite(permitted))
          ) {
            report(
              'invalid-definition',
              path,
              'Permitted values must match the scalar type and numbers must be finite.',
            );
          }
        }
        break;
      case 'reference':
        if (value.target.kind !== 'model')
          typeReferences(
            value.target.types,
            value.target.kind,
            `${path}.target`,
          );
        break;
      case 'list':
        cardinality(value.cardinality, `${path}.cardinality`);
        valueDefinition(value.items, `${path}.items`, nested);
        break;
      case 'record':
        properties(value.fields, `${path}.fields`, nested);
        break;
    }
  }

  // The kernel carries a type ID and kind, so collisions across packs are ambiguous.
  unique(
    packs.flatMap((pack) =>
      pack.types.map((type) => `${type.kind}/${type.id}`),
    ),
    'types',
  );
  unique(
    packs.flatMap((pack) =>
      pack.constraints.map((constraint) => constraint.id),
    ),
    'constraints',
  );
  for (const pack of packs) {
    const path = `packs.${pack.id}@${pack.version}`;
    requiredModules = pack.additiveProfile ? pack.requires : undefined;
    if (
      (pack.contractVersion === ADDITIVE_CONTRACT) !==
      (pack.additiveProfile !== undefined)
    )
      report(
        'incompatible-contract',
        path,
        'Contract 1.1 requires an additive profile; module packs use contract 1 or 1.2.',
      );
    if (pack.additiveProfile) {
      namespaced(pack.id, path);
      for (const key of Object.keys(pack.additiveProfile))
        if (key !== 'targets' && key !== 'properties')
          report(
            'invalid-definition',
            path + '.additiveProfile.' + key,
            'Unknown additive declaration.',
          );
      if (pack.types.length)
        report(
          'invalid-definition',
          path,
          'An additive pack cannot define new types.',
        );
      const { targets, properties: additions } = pack.additiveProfile;
      if (!targets.length || (!additions.length && !pack.constraints.length))
        report(
          'invalid-definition',
          path,
          'Supply at least one target and one property or constraint.',
        );
      unique(
        targets.map((t) =>
          JSON.stringify([
            t.pack.id,
            t.pack.version,
            t.pack.contractVersion,
            t.kind,
            t.id,
          ]),
        ),
        path + '.additiveProfile.targets',
      );
      unique(
        pack.requires.map((r) => r.id),
        path + '.requires',
      );
      if (pack.requires.some((r) => r.contractVersion === ADDITIVE_CONTRACT))
        report(
          'incompatible-profile',
          path + '.requires',
          'An additive pack may require only module packs.',
        );
      for (const target of targets)
        typeReference(
          target,
          target.kind,
          path + '.additiveProfile.targets.' + target.id,
        );
      properties(additions, path + '.additiveProfile.properties', new Set());
    }
    unique(pack.dimensions, `${path}.dimensions`);
    if (
      pack.dimensions.some(
        (dimension) => !PROFILE_DIMENSIONS.includes(dimension),
      )
    ) {
      report(
        'invalid-definition',
        `${path}.dimensions`,
        'Unknown composition dimension.',
      );
    }
    [...pack.requires, ...pack.conflicts].forEach((reference) =>
      pin(reference, path),
    );
    for (const type of pack.types) {
      const typePath = `${path}.types.${type.kind}.${type.id}`;
      namespaced(type.id, typePath);
      properties(
        type.properties,
        `${typePath}.properties`,
        new Set(),
        pack.contractVersion === '1.2',
      );
      for (const reference of type.constraints) {
        pin(reference.pack, typePath);
        if (reference.pack.contractVersion === ADDITIVE_CONTRACT)
          report(
            'incompatible-profile',
            typePath,
            'Only the owning additive profile can bind its constraint to a module type.',
          );
        namespaced(reference.id, typePath);
        const matches = packs
          .filter((candidate) => samePack(candidate, reference.pack))
          .flatMap((candidate) =>
            candidate.constraints.filter(
              (constraint) => constraint.id === reference.id,
            ),
          );
        if (matches.length !== 1)
          report(
            'missing-definition',
            `${typePath}.constraints`,
            `Expected one constraint ${reference.id} in the pinned pack.`,
          );
      }
      if (type.kind === 'member')
        typeReferences(type.owners, 'element', `${typePath}.owners`);
      if (type.kind === 'relationship') {
        if (!type.endpointPairs.length)
          report(
            'invalid-definition',
            typePath,
            'A relationship needs an allowed endpoint pair.',
          );
        type.endpointPairs.forEach((pair, index) => {
          for (const endpoint of ['source', 'target'] as const) {
            const endpointPath = `${typePath}.endpointPairs[${index}].${endpoint}`;
            namespaced(pair[endpoint].role, endpointPath);
            typeReferences(pair[endpoint].types, 'element', endpointPath);
          }
        });
      }
    }
    for (const constraint of pack.constraints) {
      const constraintPath = `${path}.constraints.${constraint.id}`;
      namespaced(constraint.id, constraintPath);
      namespaced(constraint.rule.id, `${constraintPath}.rule`);
      version(constraint.rule.version, `${constraintPath}.rule.version`);
      namespaced(constraint.rule.operator.id, `${constraintPath}.operator`);
      version(
        constraint.rule.operator.version,
        `${constraintPath}.operator.version`,
      );
      unique(
        constraint.roles.map((role) => role.id),
        `${constraintPath}.roles`,
      );
      for (const role of constraint.roles) {
        const rolePath = `${constraintPath}.roles.${role.id}`;
        namespaced(role.id, rolePath);
        cardinality(role.cardinality, rolePath);
        typeReferences(role.memberTypes, 'member', rolePath);
      }
    }
    unique(
      pack.extensions.map(
        (extension) => `${extension.id}@${extension.version}`,
      ),
      `${path}.extensions`,
    );
    for (const extension of pack.extensions) {
      namespaced(extension.id, `${path}.extensions`);
      version(extension.version, `${path}.extensions.${extension.id}`);
    }
  }
  return diagnostics;
}
