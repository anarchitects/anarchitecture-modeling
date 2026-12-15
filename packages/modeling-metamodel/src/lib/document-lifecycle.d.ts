import type { DocumentAssessment, DocumentCheckpoint, DocumentCommandReceipt, DocumentDiagnostic } from './document-session-contracts.js';
/** Reconstruct keyed metadata and reversal transitions, never historical whole-model snapshots. */
export declare function inspectDocumentLifecycle(checkpoint: DocumentCheckpoint): {
    status: DocumentAssessment['lifecycle'];
    diagnostics: DocumentDiagnostic[];
    heads: Map<string, {
        receipt: DocumentCommandReceipt;
        active: boolean;
    }>;
};
