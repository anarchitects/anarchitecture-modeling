import type { ModelDiagnosticLocation, ModelDocument, ModelProperties, ModelValue, ModelEntityReference } from '@anarchitects/modeling-core';
import type { Cardinality, ComposedModelingProfile, PackReference, PropertyDefinition, TypeReference, ValueDefinition } from './contracts.js';
import type { ValidationProvenance, ValidationReporter } from './validation-contracts.js';
export declare function withinCardinality(count: number, bounds: Cardinality): boolean;
/** Requires structurally checked references and an unambiguous composed profile. */
export declare function matchesReferenceType(model: ModelDocument, composition: ComposedModelingProfile, reference: ModelEntityReference, allowed: TypeReference): boolean;
export declare function propertyValidator(model: ModelDocument, composition: ComposedModelingProfile, report: ValidationReporter, external: (value: ModelValue, location: ModelDiagnosticLocation, provenance: ValidationProvenance) => void): {
    properties: (values: ModelProperties, definitions: readonly PropertyDefinition[], location: ModelDiagnosticLocation, provenance: ValidationProvenance, sources?: ReadonlyMap<string, PackReference>) => void;
    value: (current: ModelValue, definition: ValueDefinition, location: ModelDiagnosticLocation, provenance: ValidationProvenance) => void;
};
