import type { DocumentEdit, DocumentSnapshot } from './document-session-contracts.js';
/** Both halves guard original state; validation runs only after their disjoint stores are combined. */
export declare function stageDocumentTransaction(snapshot: DocumentSnapshot, edits: readonly DocumentEdit[]): {
    candidate: {
        views: readonly import("@anarchitects/modeling-core").DiagramView[];
        notationBindings: readonly import("./document-session-contracts.js").OccurrenceNotationBinding[];
        profile: import("./contracts.js").ModelingProfileDefinition;
        constraints: readonly import("./validation-contracts.js").ConstraintBinding[];
        extensions: readonly import("./contracts.js").ExtensionEnvelope[];
        model: import("@anarchitects/modeling-core").ModelDocument;
        applied: readonly import("./change-contracts.js").AppliedChangeRecord[];
        baselines: readonly import("./change-contracts.js").GeneratedBaseline[];
    };
    diagnostics: {
        location: {
            path: (string | number)[];
            modelId: import("@anarchitects/modeling-core").ModelId;
            section: "model" | "profile" | "views" | "constraints" | "extensions" | "notationBindings" | "applied" | "baselines" | "command";
            view?: import("@anarchitects/modeling-core").ViewReference;
            occurrence?: import("@anarchitects/modeling-core").ViewOccurrenceIdentity;
        };
        code: string;
        severity: "error" | "warning";
        message: string;
        commandId?: string;
    }[];
    inverse: DocumentEdit[];
};
