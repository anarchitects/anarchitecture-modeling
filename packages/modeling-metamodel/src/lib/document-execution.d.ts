import type { InverseModelChange } from '@anarchitects/modeling-core';
import type { ChangePlan, GeneratedBaseline } from './change-contracts.js';
import type { DocumentBaselineChange, DocumentEdit, DocumentExecution } from './document-session-contracts.js';
/** Inverse intent is completely determined by the explicitly guarded operation payloads. */
export declare function invertDocumentEdits(edits: readonly DocumentEdit[]): DocumentEdit[];
export declare function planExecution(plan: ChangePlan): DocumentExecution;
export declare function legacyInverse(inverse: readonly InverseModelChange[]): DocumentEdit[];
export declare function reverseBaselines(changes: readonly DocumentBaselineChange[]): DocumentBaselineChange[];
/** Apply only exact guarded keyed transitions; unrelated baselines are preserved. */
export declare function transitionBaselines(baselines: readonly GeneratedBaseline[], changes: readonly DocumentBaselineChange[]): {
    ok: false;
    target: import("./change-contracts.js").ChangeTarget;
    baselines?: undefined;
} | {
    ok: true;
    baselines: GeneratedBaseline[];
    target?: undefined;
};
