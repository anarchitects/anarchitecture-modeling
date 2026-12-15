import type { DocumentSession, DocumentCommand, DocumentContext, DocumentHistoryPolicy, PrepareSessionResult } from './document-session-contracts.js';
export { DEFAULT_DOCUMENT_HISTORY_POLICY } from './session-preparation.js';
/** Strict public preparation retains the valid-only result guarantee. */
export declare function prepareSessionCommand(session: DocumentSession, command: DocumentCommand, context: DocumentContext, policy?: DocumentHistoryPolicy): PrepareSessionResult;
