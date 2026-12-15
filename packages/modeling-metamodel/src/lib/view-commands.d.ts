import type { DocumentCheckpoint, DocumentCommand, DocumentContext, PrepareDocumentResult } from './document-session-contracts.js';
/** Prepare view-only edits under the shared document revision; semantic targets remain unchanged. */
export declare function prepareViewCommand(checkpoint: DocumentCheckpoint, command: DocumentCommand, context: DocumentContext): PrepareDocumentResult;
