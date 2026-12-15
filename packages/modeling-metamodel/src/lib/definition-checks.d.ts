import { type MetamodelDiagnostic, type ModelingPackDefinition, type PackReference } from './contracts.js';
/** Concrete numeric release tokens, not ranges, wildcards or mutable tags. */
export declare function isExactVersion(version: string): boolean;
export declare function supportsPackContract(version: string): boolean;
export declare function samePack(a: PackReference, b: PackReference): boolean;
/** Manifest integrity checks only; model values and rule semantics belong to #17. */
export declare function inspectDefinitions(packs: readonly ModelingPackDefinition[]): MetamodelDiagnostic[];
