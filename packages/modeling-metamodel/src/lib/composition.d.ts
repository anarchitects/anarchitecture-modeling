import { type ComposedModelingProfile, type MetamodelResult, type ModelingPackDefinition, type ModelingProfileDefinition, type PackReference, type TypeDefinition, type TypeReference } from './contracts.js';
/** Composes trusted, typed manifests. This is not a parser for imported model data. */
export declare function composeModelingProfile(profile: ModelingProfileDefinition, registry: readonly ModelingPackDefinition[]): MetamodelResult<ComposedModelingProfile>;
/** Resolves the defining pack, contract, entity kind and ID without a fallback. */
export declare function resolveTypeDefinition(composition: ComposedModelingProfile, reference: TypeReference): MetamodelResult<TypeDefinition>;
/** Captures the exact pack/contract identity without copying its definitions. */
export declare function packReference(pack: ModelingPackDefinition): PackReference;
