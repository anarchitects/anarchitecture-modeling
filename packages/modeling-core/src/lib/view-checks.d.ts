import type { ModelDocument } from './modeling-core.js';
import type { DiagramView, ViewDiagnostic } from './views.js';
/** Checks typed view structure/references only; not model semantics or imported JSON. */
export declare function validateViews(model: ModelDocument, views: readonly DiagramView[]): readonly ViewDiagnostic[];
