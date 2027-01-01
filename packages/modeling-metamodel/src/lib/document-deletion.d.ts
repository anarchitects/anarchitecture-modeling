import type { DeletionReview, DocumentEdit, DocumentLocation, DocumentSnapshot } from './document-session-contracts.js';
export interface DocumentDeletionImpact {
    readonly coverage: 'complete' | 'partial' | 'not-applicable';
    readonly dependents: readonly DocumentLocation[];
}
/** One removal in a proposed batch. Indexes address the full ordered edit list. */
export interface DocumentDeletionInspection {
    readonly operationIndex: number;
    readonly coverage: 'complete' | 'partial';
    readonly dependents: readonly {
        readonly location: DocumentLocation;
        /** Operations touching this owner. Empty or ambiguous matches need a host decision. */
        readonly candidateIndexes: readonly number[];
    }[];
}
/** Match proposed edits without approving any resolution. Prepare the final reviewed command to validate it. */
export declare function inspectDocumentDeletion(snapshot: DocumentSnapshot, edits: readonly DocumentEdit[]): readonly DocumentDeletionInspection[];
/** Typed inspection; opaque extensions remain unread and make the impact explicitly partial. */
export declare function inspectDocumentDeletion(snapshot: DocumentSnapshot, edit: DocumentEdit): DocumentDeletionImpact;
/** Verify exact reviewed locations and real resolver operations; candidate validation proves resolution. */
export declare function reviewDeletion(snapshot: DocumentSnapshot, edits: readonly DocumentEdit[], reviews: readonly DeletionReview[]): {
    index: number;
    message: string;
    location?: DocumentLocation;
}[];
