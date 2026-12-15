import { type ModelValidationInput, type ModelValidationResult } from './validation-contracts.js';
/** Non-mutating structural + pinned-schema validation with explicit coverage limits. */
export declare function validateModel(input: ModelValidationInput): ModelValidationResult;
