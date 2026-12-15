import type { ModelDiagnosticLocation, ModelValue } from '@anarchitects/modeling-core';
import type { NamespacedId, PackReference, PropertyDefinition } from './contracts.js';
export interface ExternalReferenceTarget {
    readonly authority: NamespacedId;
    readonly id: string;
    readonly kind?: NamespacedId;
    readonly type?: NamespacedId;
    readonly revision?: string;
}
export type ExternalReferenceObservation = {
    readonly authority: NamespacedId;
    readonly id: string;
    readonly issuer: string;
    readonly observedAt: number;
} & ({
    readonly outcome: 'found';
    readonly target: ExternalReferenceTarget;
} | {
    readonly outcome: 'offline' | 'inaccessible' | 'not-found';
});
export interface ExternalEvidenceContext {
    readonly version: '1';
    readonly asOf: number;
    readonly policies: readonly {
        readonly authority: NamespacedId;
        readonly issuer: string;
        readonly maxAge: number;
    }[];
    readonly observations: readonly ExternalReferenceObservation[];
}
type UnavailableReason = 'missing-context' | 'malformed-context' | 'unsupported-version' | 'missing-policy' | 'ambiguous-policy' | 'missing-observation' | 'untrusted-issuer' | 'ambiguous-observation' | 'future' | 'stale' | 'offline' | 'inaccessible' | 'not-found' | 'incomplete-target';
type Outcome = {
    readonly status: 'malformed';
    readonly field?: string;
} | {
    readonly status: 'unavailable';
    readonly reason: UnavailableReason;
} | {
    readonly status: 'mismatched';
    readonly field: keyof ExternalReferenceTarget;
} | {
    readonly status: 'verified';
    readonly observation: Extract<ExternalReferenceObservation, {
        outcome: 'found';
    }>;
};
export type ExternalReferenceResult = Outcome & {
    readonly location: ModelDiagnosticLocation;
    readonly pack: PackReference;
};
/** The module declares the marker and the complete format-2 record schema together. */
export declare function externalReferenceProperty(id: NamespacedId, isRequired: boolean): PropertyDefinition;
export declare function validExternalDeclaration(property: PropertyDefinition): boolean;
export declare function namespacedId(value: unknown): value is NamespacedId;
export declare function externalReferenceValidator(context: ExternalEvidenceContext | undefined): (value: ModelValue) => Outcome;
export {};
