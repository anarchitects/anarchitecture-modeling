import type { MetamodelDiagnostic, ModelingPackDefinition, PackReference, TypeDefinition } from './contracts.js';
export declare function comparePackPins(a: PackReference, b: PackReference): number;
export declare function canonicalBoundPack(pack: ModelingPackDefinition): ModelingPackDefinition;
/** Build an effective type without turning either input manifest into a new registry entry. */
export declare function effectiveType(packs: readonly ModelingPackDefinition[], owner: PackReference, type: TypeDefinition, propertySources?: Map<string, PackReference>): TypeDefinition;
/** Run after ordinary declaration and exact dependency checks. Base-only cycles retain their original semantics. */
export declare function inspectAttachments(packs: readonly ModelingPackDefinition[]): MetamodelDiagnostic[];
