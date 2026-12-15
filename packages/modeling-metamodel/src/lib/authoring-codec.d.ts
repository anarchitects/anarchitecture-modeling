import type { AuthoringAssessment, AuthoringCheckpoint, AuthoringContext, AuthoringSession } from './authoring-contracts.js';
import type { DocumentCodecFailure, DocumentCodecLimits } from './document-codec-contracts.js';
export type AuthoringDecodeResult = (({
    readonly status: 'not-decoded';
} & DocumentCodecFailure) | {
    readonly status: 'decoded';
    readonly session: AuthoringSession;
    readonly assessment: AuthoringAssessment;
}) & {
    readonly source: Uint8Array;
};
export type AuthoringEncodeResult = ({
    readonly status: 'not-encoded';
} & DocumentCodecFailure) | {
    readonly status: 'encoded';
    readonly bytes: Uint8Array;
    readonly assessment: AuthoringAssessment;
};
export declare function decodeAuthoringDocument(source: Uint8Array, context: AuthoringContext, overrides?: Partial<DocumentCodecLimits>): AuthoringDecodeResult;
export declare function encodeAuthoringDocument(checkpoint: AuthoringCheckpoint, context: AuthoringContext, overrides?: Partial<DocumentCodecLimits>): AuthoringEncodeResult;
