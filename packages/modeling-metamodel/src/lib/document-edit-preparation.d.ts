import type { DocumentCheckpoint, DocumentCommand, DocumentContext, DocumentDiagnostic, DocumentEdit, DocumentSnapshot, PrepareDocumentResult } from './document-session-contracts.js';
/**
 * Shared internal preparation lifecycle; executors supply a fixed local staging function.
 * No input mutation, host commit, defaulting, undo execution or durable authentication.
 */
export declare function prepareDocumentEdit(checkpoint: DocumentCheckpoint, command: DocumentCommand, context: DocumentContext, stage: (snapshot: DocumentSnapshot, edits: readonly DocumentEdit[]) => {
    candidate: DocumentSnapshot;
    diagnostics: readonly DocumentDiagnostic[];
    inverse: readonly DocumentEdit[];
}): PrepareDocumentResult;
