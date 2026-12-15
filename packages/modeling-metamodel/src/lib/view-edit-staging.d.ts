import type { DocumentDiagnostic, DocumentEdit, DocumentSnapshot } from './document-session-contracts.js';
/** Guards read the original checkpoint; only the complete privately staged result is assessed. */
export declare function stageViewEdits(original: DocumentSnapshot, edits: readonly DocumentEdit[]): {
    candidate: DocumentSnapshot;
    diagnostics: DocumentDiagnostic[];
    inverse: DocumentEdit[];
};
