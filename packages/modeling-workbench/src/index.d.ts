import type {
  ModelId,
  ModelRevision,
  ModelEntityReference,
  ElementReference,
  ModelReference,
  RelationshipReference,
  ElementOccurrenceReference,
  ViewBounds,
  DiagramView,
  ModelProperties,
  PropertyState,
  PresentationOverrides,
} from '@anarchitects/modeling-core';
import type {
  DocumentContext,
  DocumentHistoryPolicy,
  DocumentCommand,
  DocumentCommandIdentity,
  DocumentSession,
  DocumentEdit,
  DocumentAssessment,
  DocumentDiagnostic,
  PrepareSessionResult,
  DocumentDeletionImpact,
  ModelingProfileDefinition,
  TypeReference,
  TypeDefinition,
  ConstraintDefinition,
  ConstraintReference,
  ConstraintInstance,
  PropertyDefinition,
  NotationDefinition,
  OccurrenceNotationBinding,
  MetamodelDiagnostic,
} from '@anarchitects/modeling-metamodel';

export interface Runtime {
  readonly contract: 1;
  readonly workbench: '0.0.1';
  readonly core: '0.0.2';
  readonly metamodel: '0.1.4';
}
export declare function runtime(): Runtime;

export interface Capabilities {
  readonly semantic: boolean;
  readonly views: boolean;
}
export interface Context extends DocumentContext {
  readonly runtime: Runtime;
  readonly modelId: ModelId;
  readonly profile: ModelingProfileDefinition;
  readonly capabilities: Capabilities;
  readonly history?: DocumentHistoryPolicy;
  /** Trusted exact-pack policy, independent of presentation and saved content. */
  readonly multiplicityRules?: readonly MultiplicityRule[];
}
export interface Presentation {
  readonly contractVersion: 1;
  readonly profile: ModelingProfileDefinition;
  readonly types: readonly {
    readonly target: TypeReference;
    readonly label: string;
    readonly meaning: string;
    readonly labelProperty?: string;
  }[];
}
type Shape<T> = T extends TypeDefinition
  ? Omit<T, 'id' | 'properties' | 'constraints'>
  : never;
export type MultiplicityRule = {
  readonly version: 1;
  readonly relationship: TypeReference<'relationship'>;
} & (
  | {
      readonly kind: 'declared';
      readonly sourceProperty: string;
      readonly targetProperty: string;
    }
  | {
      readonly kind: 'reference';
      readonly pairs: string;
      readonly nullableProperty: string;
      readonly keys: string;
      readonly uniqueRoles: readonly string[];
    }
);
export type MultiplicityBound<T> =
  | { readonly provenance: 'declared' | 'derived'; readonly value: T }
  | { readonly provenance: 'unspecified' };
export interface EndpointBounds {
  readonly min: MultiplicityBound<0 | 1>;
  readonly max: MultiplicityBound<1 | 'unbounded'>;
}
export interface Projection {
  /** Each end counts instances at that end per one instance at the other end. */
  readonly multiplicities: readonly {
    readonly relationship: RelationshipReference;
    readonly source: EndpointBounds;
    readonly target: EndpointBounds;
  }[];
  readonly contractVersion: 1;
  readonly profile: ModelingProfileDefinition;
  readonly modelId: ModelId;
  readonly revision: ModelRevision;
  readonly capabilities: Capabilities;
  readonly palette: readonly {
    readonly target: TypeReference;
    readonly label: string;
    readonly meaning: string | null;
    readonly labelProperty: string | null;
    readonly action: 'create-element' | 'add-member' | 'connect' | 'read-only';
    readonly shape: Shape<TypeDefinition>;
    readonly fields: readonly PropertyDefinition[];
    readonly constraints: readonly {
      readonly pin: ConstraintReference;
      readonly definition: ConstraintDefinition;
    }[];
  }[];
  readonly entities: readonly {
    readonly target: ModelEntityReference;
    readonly type: TypeReference;
    readonly label: string;
    readonly links:
      | { readonly container: ModelReference | ElementReference }
      | { readonly owner: ElementReference }
      | {
          readonly source: ElementReference;
          readonly target: ElementReference;
        };
    readonly properties: ModelProperties;
    readonly groups: readonly ConstraintInstance[];
    readonly ports: readonly {
      readonly relationship: RelationshipReference;
      readonly constraint: ConstraintReference;
      readonly role: ConstraintInstance['roles'][number];
    }[];
  }[];
  readonly views: readonly DiagramView[];
  readonly appearances: readonly {
    readonly binding: OccurrenceNotationBinding;
    readonly notation: NotationDefinition['reference'];
    readonly appearance: PresentationOverrides;
    readonly accessibility: NotationDefinition['accessibility'];
    readonly allowedOverrides: NotationDefinition['allowedOverrides'];
  }[];
  readonly indicators: readonly {
    readonly code: string;
    readonly severity: 'error' | 'warning';
    readonly message: string;
    readonly target: ModelEntityReference | null;
    readonly location: {
      readonly modelId: ModelId;
      readonly path: readonly (string | number)[];
      readonly viewId?: string;
      readonly occurrenceId?: string | null;
      readonly section?: string;
    };
  }[];
}
type WithoutIdentity<T> = T extends DocumentCommand
  ? Omit<T, keyof DocumentCommandIdentity>
  : never;
export type Intent = WithoutIdentity<DocumentCommand>;
export type Request =
  | { kind: 'project'; presentation?: Presentation }
  | { kind: 'rename'; target: ModelEntityReference; value: string }
  | { kind: 'place'; target: ElementOccurrenceReference; bounds: ViewBounds }
  | {
      kind: 'property';
      target: ModelEntityReference;
      property: string;
      value: PropertyState;
    }
  | { kind: 'inspect'; intent: Intent }
  | ({ kind: 'command'; intent: Intent } & Omit<
      DocumentCommandIdentity,
      'modelId' | 'expectedRevision'
    >)
  | { kind: 'prepare'; command: DocumentCommand }
  | { kind: 'reconcile'; command: DocumentCommand };

export type Refusal =
  | { code: 'invalid-input'; message: string }
  | { code: 'definitions'; diagnostics: readonly MetamodelDiagnostic[] }
  | { code: 'history'; diagnostics: readonly DocumentDiagnostic[] }
  | { code: 'checkpoint'; assessment: DocumentAssessment }
  | { code: 'unavailable'; required: Capabilities }
  | { code: 'unsupported-version'; version: number }
  | {
      code:
        | 'unknown-type'
        | 'duplicate-type'
        | 'missing-text'
        | 'unsupported-label-property';
      index: number;
    }
  | {
      code: 'unresolved-entity' | 'missing-constraint' | 'missing-notation';
      target:
        | ModelEntityReference
        | ConstraintReference
        | NotationDefinition['reference'];
    }
  | {
      code:
        | 'wrong-model'
        | 'runtime-mismatch'
        | 'profile-mismatch'
        | 'missing-target'
        | 'unsupported-target'
        | 'receipt-missing'
        | 'receipt-conflict';
    };
export interface Results {
  project: Projection;
  rename: DocumentEdit;
  place: DocumentEdit;
  property: DocumentEdit;
  inspect: {
    required: Capabilities;
    available: boolean;
    deletions: readonly (DocumentDeletionImpact & { operationIndex: number })[];
  };
  command: DocumentCommand;
  prepare: PrepareSessionResult;
  reconcile: ModelRevision;
}
/** Call with plain JSON values. Only the authoritative host may adopt a candidate. */
export declare function execute<R extends Request>(
  context: Context,
  session: DocumentSession,
  request: R,
): { ok: true; value: Results[R['kind']] } | { ok: false; error: Refusal };
