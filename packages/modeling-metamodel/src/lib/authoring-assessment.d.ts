import type { AuthoringAssessment, AuthoringBinding, AuthoringCheckpoint, AuthoringContext, AuthoringPolicy } from './authoring-contracts.js';
import type { DocumentCheckpoint, DocumentDiagnostic } from './document-session-contracts.js';
export declare function authoringError(cp: DocumentCheckpoint, code: string, message: string): DocumentDiagnostic;
/** Validate unknown policy fields before canonicalization; never silently drop policy meaning. */
export declare function canonicalAuthoringPolicy(value: unknown): AuthoringPolicy | undefined;
export declare function resolveAuthoringBinding(cp: DocumentCheckpoint, context: AuthoringContext): AuthoringBinding | undefined;
export declare function classifyAuthoring(cp: DocumentCheckpoint, context: AuthoringContext, binding: AuthoringBinding, assessment?: import("./document-session-contracts.js").DocumentAssessment): AuthoringAssessment;
export declare function validAuthoringOrigin(cp: AuthoringCheckpoint): boolean;
/** Fresh completion is ordinary strict assessment, not admission or owner approval. */
export declare function assessAuthoringCheckpoint(cp: AuthoringCheckpoint, context: AuthoringContext): AuthoringAssessment;
