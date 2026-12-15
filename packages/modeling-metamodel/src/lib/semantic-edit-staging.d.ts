import type { DocumentDiagnostic, DocumentEdit, DocumentSnapshot } from './document-session-contracts.js';
/** Guards always read original; writes stage privately and never run external code. */
export declare function stageSemanticEdits(original: DocumentSnapshot, edits: readonly DocumentEdit[]): {
    candidate: DocumentSnapshot;
    diagnostics: DocumentDiagnostic[];
    inverse: DocumentEdit[];
};
