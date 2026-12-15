import type { DocumentAssessment, DocumentCommand, DocumentContext, DocumentHistoryPolicy, DocumentSession, DocumentCheckpoint, PrepareSessionResult } from './document-session-contracts.js';
export declare const DEFAULT_DOCUMENT_HISTORY_POLICY: DocumentHistoryPolicy;
/** Prepare one grouped live-session transaction. Host compare-and-swap and durable storage remain separate. */
export type SessionPreparation = Exclude<PrepareSessionResult, {
    status: 'prepared';
}> | {
    readonly status: 'prepared';
    readonly command: DocumentCommand;
    readonly expectedRevision: DocumentCommand['expectedRevision'];
    readonly candidate: DocumentSession;
    readonly assessment: DocumentAssessment;
};
/** Internal only: public entry points supply fixed admission semantics, never caller callbacks. */
export declare function prepareSessionInternal(session: DocumentSession, command: DocumentCommand, context: DocumentContext, policy?: DocumentHistoryPolicy, admission?: (checkpoint: DocumentCheckpoint, assessment: DocumentAssessment) => boolean): SessionPreparation;
