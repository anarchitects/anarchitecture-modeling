import { type SemanticComparisonRequest, type SemanticComparisonResult } from './semantic-comparison-contracts.js';
/**
 * Read-only evidence over trusted snapshots. No result authorizes a write, proves
 * provenance, executes method semantics or establishes cross-model identity.
 */
export declare function compareDocumentSnapshots(request: SemanticComparisonRequest): SemanticComparisonResult;
