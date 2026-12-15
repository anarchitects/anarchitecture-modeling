import { inspectDocumentDeletion } from './document-deletion.js';
import type { DocumentCheckpoint, DocumentDiagnostic, DocumentExecution, DocumentSession } from './document-session-contracts.js';
/** A trusted checkpoint starts a new live session, never rehydrating executable stacks from receipts. */
export declare function openDocumentSession(checkpoint: DocumentCheckpoint): DocumentSession;
/** Ephemeral history eviction only. All command/default receipts and baselines remain intact. */
export declare function pruneDocumentHistory(session: DocumentSession, keepUndo?: number): DocumentSession;
export declare function historyDiagnostics(session: DocumentSession): DocumentDiagnostic[];
export type DocumentReversalPreview = {
    readonly status: 'rejected';
    readonly diagnostics: readonly DocumentDiagnostic[];
} | {
    readonly status: 'ready';
    readonly transactionId: string;
    readonly execution: DocumentExecution;
    readonly deletions: readonly {
        readonly operationIndex: number;
        readonly coverage: 'complete' | 'partial' | 'not-applicable';
        readonly dependents: ReturnType<typeof inspectDocumentDeletion>['dependents'];
    }[];
};
/** Inspect intent for explicit review; no automatic resolver selection and no permission to commit. */
export declare function inspectDocumentReversal(session: DocumentSession, kind: 'undo' | 'redo', transactionId: string): DocumentReversalPreview;
