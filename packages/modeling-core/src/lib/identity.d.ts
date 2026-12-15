declare const identityKind: unique symbol;
/** Opaque, caller-supplied identity. Brands distinguish kinds only at compile time. */
type Identity<Kind extends string> = string & {
    readonly [identityKind]: Kind;
};
export type ModelId = Identity<'model'>;
export type ElementId = Identity<'element'>;
export type RelationshipId = Identity<'relationship'>;
export type MemberId = Identity<'member'>;
export type ViewId = Identity<'view'>;
export type ElementOccurrenceId = Identity<'element-occurrence'>;
export type ConnectorOccurrenceId = Identity<'connector-occurrence'>;
/** Equality token, not a timestamp, counter or pack/document-format version. */
export type ModelRevision = Identity<'revision'>;
export declare function createModelId(value: string): ModelId;
export declare function createElementId(value: string): ElementId;
export declare function createRelationshipId(value: string): RelationshipId;
export declare function createMemberId(value: string): MemberId;
export declare function createModelRevision(value: string): ModelRevision;
export declare function createViewId(value: string): ViewId;
export declare function createElementOccurrenceId(value: string): ElementOccurrenceId;
export declare function createConnectorOccurrenceId(value: string): ConnectorOccurrenceId;
export {};
