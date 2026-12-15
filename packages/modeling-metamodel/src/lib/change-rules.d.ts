import type { ModelId } from '@anarchitects/modeling-core';
import { type ChangeContext, type ChangeDiagnostic, type DefaultRule } from './change-contracts.js';
export declare function inspectChangeRules(rules: readonly DefaultRule[], context: ChangeContext, modelId: ModelId, planId: string): {
    ordered: readonly DefaultRule[];
    diagnostics: ChangeDiagnostic[];
};
