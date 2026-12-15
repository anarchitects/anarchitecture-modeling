import type { AuthoringCommand, AuthoringContext, AuthoringSession, PrepareAuthoringResult } from './authoring-contracts.js';
import type { DocumentCheckpoint, DocumentCommand, DocumentHistoryPolicy } from './document-session-contracts.js';
/** Explicit adoption of a legacy checkpoint, with a new guarded zero-edit revision. */
export declare function prepareAuthoringImport(checkpoint: DocumentCheckpoint, command: DocumentCommand, context: AuthoringContext, historyPolicy?: DocumentHistoryPolicy): PrepareAuthoringResult;
/** No state adoption occurs here. The host owns current revision and selection authorization. */
export declare function prepareAuthoringCommand(session: AuthoringSession, request: AuthoringCommand, context: AuthoringContext, historyPolicy?: DocumentHistoryPolicy): PrepareAuthoringResult;
