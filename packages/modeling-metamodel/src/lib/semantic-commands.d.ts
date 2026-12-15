import type { DocumentCheckpoint, DocumentCommand, DocumentContext, PrepareDocumentResult } from './document-session-contracts.js';
/** Prepare authored semantic edits and reviewed view cleanup without committing host state. */
export declare function prepareSemanticCommand(checkpoint: DocumentCheckpoint, command: DocumentCommand, context: DocumentContext): PrepareDocumentResult;
