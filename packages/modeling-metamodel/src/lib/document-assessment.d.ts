import type { DocumentAssessment, DocumentCheckpoint, DocumentContext } from './document-session-contracts.js';
/** Typed, caller-owned checkpoints only; imported outer shapes and authentication are host concerns. */
export declare function assessDocument(checkpoint: DocumentCheckpoint, context: DocumentContext): DocumentAssessment;
