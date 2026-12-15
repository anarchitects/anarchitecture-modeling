import type { DeletionReview, DocumentEdit, DocumentLocation, DocumentSnapshot } from './document-session-contracts.js';
export interface DocumentDeletionImpact {
    readonly coverage: 'complete' | 'partial' | 'not-applicable';
    readonly dependents: readonly DocumentLocation[];
}
/** Typed inspection; opaque extensions remain unread and make the impact explicitly partial. */
export declare function inspectDocumentDeletion(snapshot: DocumentSnapshot, edit: DocumentEdit): DocumentDeletionImpact;
/** Verify exact reviewed locations and real resolver operations; candidate validation proves resolution. */
export declare function reviewDeletion(snapshot: DocumentSnapshot, edits: readonly DocumentEdit[], reviews: readonly DeletionReview[]): {
    index: number;
    message: string;
    location?: DocumentLocation;
}[];
