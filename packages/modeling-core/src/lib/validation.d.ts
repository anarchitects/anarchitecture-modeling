import type { ModelId } from './identity.js';
import type { ModelDocument, ModelEntityReference } from './modeling-core.js';
export interface ModelDiagnosticLocation {
    readonly modelId: ModelId;
    readonly entity?: ModelEntityReference;
    /** Indexed path from the validation input; preserves property names as literal segments. */
    readonly path: readonly (string | number)[];
}
export interface ModelDiagnostic {
    readonly code: string;
    readonly severity: 'error' | 'warning';
    readonly location: ModelDiagnosticLocation;
    readonly message: string;
}
export interface StructuralValidationResult {
    readonly valid: boolean;
    readonly diagnostics: readonly ModelDiagnostic[];
}
/** Typed document boundary; not a parser for arbitrary documents or hostile JS objects. */
export declare function validateModelReference(model: ModelDocument, reference: unknown, location: ModelDiagnosticLocation, allowedKinds?: readonly ModelEntityReference['kind'][]): readonly ModelDiagnostic[];
/** Checks tagged value shapes, cycles, finite scalars and references without changing data. */
export declare function validateModelValue(model: ModelDocument, value: unknown, location: ModelDiagnosticLocation): readonly ModelDiagnostic[];
export declare function validateModelStructure(model: ModelDocument): StructuralValidationResult;
