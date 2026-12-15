import type { DiagramView, ModelDocument, PresentationOverrides, ViewDiagnostic, ViewOccurrenceIdentity } from '@anarchitects/modeling-core';
import type { ComposedModelingProfile, NamespacedId, PackReference, TypeReference } from './contracts.js';
export interface NotationReference {
    readonly pack: PackReference;
    readonly id: NamespacedId;
    /** Notation revision, separate from pack, metamodel and model-format versions. */
    readonly version: string;
}
/** Host-supplied opaque values; Foundation neither interprets CSS nor owns a palette. */
export interface HostTheme {
    readonly id: string;
    readonly tokens: Readonly<Record<string, string>>;
}
export interface NotationAccessibility {
    readonly labelRequired: true;
    readonly nonColorCueRequired: true;
    /** Pack requirements to be verified by the renderer against resolved host colors. */
    readonly minimumTextContrast: number;
    readonly minimumGraphicContrast: number;
}
/** Pack-owned, data-only sidecar. Not a new profile dimension or executable renderer. */
export interface NotationDefinition {
    readonly reference: NotationReference;
    readonly type: TypeReference<'element' | 'relationship'>;
    readonly defaults: PresentationOverrides;
    /** Absent key = forbidden; explicit finite lists prevent arbitrary overrides. */
    readonly allowedOverrides: Readonly<Partial<Record<keyof PresentationOverrides, readonly string[]>>>;
    readonly accessibility: NotationAccessibility;
}
export type NotationDiagnosticCode = 'notation.missing-definition' | 'notation.duplicate-definition' | 'notation.incompatible-type' | 'notation.invalid-definition' | 'notation.forbidden-override' | 'notation.missing-theme-token' | 'notation.missing-accessibility';
export interface NotationDiagnostic extends ViewDiagnostic<NotationDiagnosticCode> {
    readonly notation: NotationReference;
}
export type NotationResult = {
    readonly ok: false;
    readonly diagnostics: readonly NotationDiagnostic[];
} | {
    readonly ok: true;
    readonly value: {
        readonly notation: NotationReference;
        readonly appearance: PresentationOverrides;
        readonly themeId: string;
        readonly tokenValues: Readonly<Record<string, string>>;
        readonly accessibility: NotationAccessibility;
        readonly accessibilityAssessment: 'pending-host-verification';
    };
};
export interface OccurrenceNotationInput {
    readonly model: ModelDocument;
    readonly view: DiagramView;
    readonly occurrence: ViewOccurrenceIdentity;
    readonly notation: NotationReference;
    readonly registry: readonly NotationDefinition[];
    readonly composition: ComposedModelingProfile;
}
export type NotationValidationResult = {
    readonly ok: false;
    readonly diagnostics: readonly NotationDiagnostic[];
} | {
    readonly ok: true;
    readonly value: Omit<Extract<NotationResult, {
        ok: true;
    }>['value'], 'themeId' | 'tokenValues'>;
};
/** Validate exact pack-owned notation and permitted overrides without consulting host theme values. */
export declare function validateOccurrenceNotation(input: OccurrenceNotationInput): NotationValidationResult;
/** Resolve a validated appearance against the host theme; rendered accessibility still needs host evidence. */
export declare function resolveOccurrenceNotation(input: OccurrenceNotationInput & {
    readonly theme: HostTheme;
}): NotationResult;
