# Public API reference

The package-root exports below cover Core 0.1.1 and Metamodel 0.2.4.
The Node root and `/native` are synchronous after import. The browser root
and `/wasm` also export `init(): Promise<void>`. Await initialization for
each package before making synchronous calls. See the [host examples](README.md#installation-and-compatibility).

Import functions and constants as values. TypeScript-only names require
`import type` when used with verbatim module syntax. The packed declarations are
the precise signatures and discriminated result shapes. No internal module path
is a public entry. See the [consumer guide](README.md) for compatibility, limits
and release status, and the [compiled example](examples/lifecycle.mts) for usage.

See the [semantic comparison contract](comparison.md) for its supported scope. Incremental authoring is an
**opt-in addition**; see the [authoring guide](authoring.md) and
[executable example](examples/incremental-authoring.mts). Strict APIs retain their
valid-only guarantees.

## Portable Method Packs

Node and WASM accept parsed `ModelingPackDefinition` values. Before reading
an archive, verify its provenance and integrity. Check the manifest format,
artifact ID and version against your trusted selection. Check the definition's
ID, version, contract, requirements and conflicts against the manifest.
Supply every selected definition, including dependencies, to
`composeModelingProfile(profile, registry)`. Check `result.ok` before using
`result.value.packs`. Validate models separately with your approved rules.

The pack builder emits `pack.json` for JSON and YAML sources. The byte loader
`load_method_packs` belongs to the Rust crate. The npm packages expose no ZIP
reader, YAML parser or new JavaScript loader.

## Validate a fixed pair of member types

From npm Metamodel 0.2.4 and Rust Metamodel 0.1.4, a pack can register
`foundation:fixed-target-member-group` version `1`. Each ordered role
declares one member type. For example, a nullable source can reference
a required target. Validation checks each position against its declared
type and preserves the exact target order. The existing
`foundation:target-member-group` still requires pairwise type equality.

## Validate a notation registry before opening a document

This check is available from npm Metamodel 0.2.3 and Rust Metamodel 0.1.3.
Use the exact composition returned by the selected packs. The check is optional
and needs no model, view, binding, command or session.

```js
import {
  composeModelingProfile,
  validateNotationRegistry,
} from '@anarchitects/modeling-metamodel';

const composed = composeModelingProfile(profile, packs);
if (composed.ok) {
  const result = validateNotationRegistry({
    composition: composed.value,
    registry: companion.notations,
    theme,
  });
  if (!result.ok) {
    for (const { notation, path, code, message } of result.diagnostics) {
      console.warn(notation.id, path, code, message);
    }
  }
}
```

Omit `registry` for an empty registry. Each supplied definition is checked,
including unused definitions. Exact references must be unique and point to
an element or relationship in the owning pack. Defaults must include the
required tokens and a non-color cue. Supplying `theme` also checks token
values for defaults and **every permitted override**. A diagnostic path such
as `["registry", 1, "defaults", "fillToken"]` locates a field on the second
definition. The host decides whether to proceed.

Keep using `validateOccurrenceNotation` for actual labels and overrides and
`resolveOccurrenceNotation` for the effective appearance. The renderer still
verifies contrast. This check does not change document or command admission.

## Bind properties and constraints to existing types

Since metamodel 0.0.4, select a namespaced additive pack with an exact `contractVersion: '1.1'` pin. Its `additiveProfile.targets` name the defining module pack, exact version, kind and type ID. Declare those modules and any modules referenced by property or role definitions in `requires`. Each target gains the pack’s `additiveProfile.properties` and its declared constraints. Additive packs declare an empty `types` array. Composed packs retain their registry manifests; `resolveTypeDefinition` returns the bound type. Property and constraint diagnostics identify the declaring pack.

Binding and declaration changes require a new pack version. Documents persist the selected pin in envelope 1 with model format 2. A reader using 0.0.3 can retain the original bytes and declines editing for the unfamiliar pin. To adopt a new required declaration, review how existing instances will acquire a valid value. Defaults require a guarded plan and opaque extensions retain unsupported coverage. The [executable example](examples/additive-profiles.mts) exercises a catalog and an inventory sharing a classification and a local role reference.

## Ordered relationship member groups

This operator requires at least metamodel 0.1.1 on npm or 0.0.2 in Rust. The
npm 0.1.0 and Rust 0.0.1 readers cannot validate it. Use a new pack
version when adding it and keep the previous pack for older readers.
The existing `foundation:member-group` version `1` still checks a single
element owner.

For a local relationship, declare a constraint in the pack and list its
reference in the relationship type's `constraints`. Here `pack` is the exact
pack pin and `field` is a member type reference.

```ts
const rule = {
  id: 'pairs:correspondence',
  version: '1',
  operator: { id: 'foundation:endpoint-member-groups', version: '1' },
} as const;
const constraint = {
  id: 'pairs:columns',
  mandatory: true,
  rule,
  roles: (['foundation:source', 'foundation:target'] as const).map((id) => ({
    id,
    ordered: true,
    memberTypes: [field],
    cardinality: { min: 1, max: null },
    distinct: true,
  })),
} as const;
const registration = { pack, rule };
```

Pass `[registration]` as `rules` to `validateModel` or as `validationRules`
in the document context. Bind the relationship reference as the subject.
Supply local member references in each list.

```ts
const binding = {
  subject: relationship,
  instance: {
    definition: { pack, id: constraint.id },
    parameters: {},
    roles: [
      { role: 'foundation:source', group: { members: sourceFields } },
      { role: 'foundation:target', group: { members: targetFields } },
    ],
  },
} as const;
```

For example, an OrderDetail → Order relationship pairs these fields by index.

| Position | `foundation:source`   | `foundation:target` |
| -------- | --------------------- | ------------------- |
| 0        | OrderDetail.CompanyId | Order.CompanyId     |
| 1        | OrderDetail.OrderId   | Order.OrderId       |

Use the member IDs and model ID in the references. The names above are
labels. Even if its type and name match, ArchiveOrder.OrderId fails with
`validation.member-owner`. The diagnostic points to the bound role and
member index and carries the constraint and rule. Unequal lengths produce
`validation.endpoint-group-length` at the first unpaired member.

Role IDs determine the endpoints regardless of declaration or binding order.
Each role controls its own allowed types, bounds and distinctness. A rename
keeps the references intact. Reordering just one list changes the semantic
comparison even when the new pairing passes validation. A pack or consumer
decides whether those pairs are meaningful. Key selection, domain compatibility,
row integrity and SQL generation remain outside this check.

Missing registration, an unknown operator version or additional parameters
leave coverage incomplete. Check `semantics` before relying on the result.

## Matching an ordered target group

Metamodel 0.2.1 on npm and 0.1.1 in Rust add `foundation:target-member-group`
version `1`. Use the ordered source and target roles above with a new rule
identity. Set the instance parameters `foundation:targetConstraint` and
`foundation:targetRole` to string scalars naming one member group on the
target element and an ordered, distinct, nonempty role in that group.
Both rules must belong to the same pinned pack and be registered.

The target list must match every reference in order. Each source member
must have the same declared type as the target member at that position.
Check for `validation.target-selection`, `validation.target-group` and
`validation.paired-member-type` respectively when selection, order or types
are invalid. See the [migration guide](migration.md#upgrading-to-metamodel-021)
before changing a pack pin.

## Member references to relationship roles

Metamodel 0.2.0 on npm and 0.1.0 in Rust add the
`foundation:member-reference-role` operator. Version `1` checks that
a member belongs to a named group on the exact relationship it references.
For example, two order fields may point to different links between the
same two tables. A typed reference alone accepts either link.

Add a constraint to the pack and include its exact reference in the
member type's `constraints`. Here `pack` is the defining pack's exact pin,
`demo:via` is a direct relationship reference property and `demo:pair`
is the endpoint constraint allowed on each possible relationship type.

```ts
const rule = {
  id: 'demo:membership',
  version: '1',
  operator: { id: 'foundation:member-reference-role', version: '1' },
} as const;
const constraint = {
  id: 'demo:check',
  mandatory: true,
  rule,
  roles: [],
  memberReference: {
    property: 'demo:via',
    binding: { pack, id: 'demo:pair' },
    role: 'foundation:source',
  },
} as const;
const binding = {
  subject: member,
  instance: {
    definition: { pack, id: constraint.id },
    roles: [],
    parameters: {},
  },
} as const;
```

Supply a binding for each constrained member. Register `{ pack, rule }`
alongside the endpoint rule. The pack fixes the property, constraint pin
and role. Instance parameters cannot redirect the check. The runtime
compares full member references, regardless of group position. Membership
in a different role or on a different link cannot satisfy the check.
Choosing a business key or interpreting the link remains application work.

| Condition                                  | Diagnostic                                                                     |
| ------------------------------------------ | ------------------------------------------------------------------------------ |
| Reference points to a missing relationship | `model.missing-reference` during structural validation                         |
| Required member binding absent             | `validation.missing-constraint`                                                |
| Relationship lacks the pinned binding      | `validation.missing-reference-binding`                                         |
| Multiple matching bindings                 | `validation.ambiguous-reference-binding`                                       |
| Binding omits or repeats the named role    | `validation.missing-role` or `validation.duplicate-role`                       |
| Role excludes the referring member         | `validation.member-reference-role` at the member property with rule provenance |

These are invalid inputs. A bound member without a relationship value
receives `validation.member-reference`. A missing registration, unsupported operator
version or extra parameters leave semantic coverage partial. Check both
status and coverage before accepting the model. The Rust artifact loader
rejects unknown operators at admission.

Pin a new semantic pack version when adopting this rule. Keep the prior
pack for older readers. When given this rule, npm 0.1.2 reports
`validation.unsupported-rule` and partial coverage. Rust 0.0.3 rejects
`memberReference` at artifact loading with `codec.unknown-field`. Existing
group rules, document formats and pack definitions without this field keep
their behavior.

The same declaration works in [JSON and YAML Method Packs](#portable-method-packs).
For example, suppose the `demo:via` property on `shipped` points to
`ref-ordered`. Validation rejects the reference if that link's
`foundation:source` group contains only `ordered`. Point the property
to `ref-shipped`, whose source group contains `shipped`.

## Typed external references

Since metamodel 0.0.4, a module pinned to contract `1.2` can declare an `externalReferenceProperty(id, required)` on an element, member or relationship. Supply the tagged record with `ref:encoding` set to `foundation:external-reference/1`, a namespaced `ref:authority` and an opaque `ref:id`. Optional kind, type and revision are exact target expectations. Source identifies the assertion's origin. Local relationships still require local element endpoints.

Pass a version-1 `externalEvidence` context to validation, document operations or each comparison input. The host chooses the trusted issuer, the evaluation time and the maximum observation age in milliseconds. It owns retrieval, authentication, authorization and reconciliation. The per-property `externalReferences` results identify the location, declaring pack and outcome. Missing or stale evidence leaves coverage partial and strict editing unavailable. A trusted observation that conflicts with the expected target invalidates the model. The serializer persists the reference and the selected module pin. Reopening requires fresh caller-supplied evidence. See the [executable catalog example](examples/external-references.mts).

## Match proposed edits to deletion dependencies

Metamodel 0.2.2 adds batch inspection. The single-edit call `inspectDocumentDeletion(snapshot, edit)`
still returns `DocumentDeletionImpact`. With a readonly array of edits, the
same function returns one `DocumentDeletionInspection` per removal in input
order. Non-removals can be resolver candidates. All indexes are zero-based
positions in the full batch. No edits are generated or applied.

Each dependent keeps its exact `location` in the input snapshot. Its
`candidateIndexes` list names operations that address its owner under the
same rules as `reviewDeletion`. For example, an edit can move a child out of
a deleted container or remove that child. A property write must target the
specific property containing the reference. An occurrence removal can resolve
its own notation binding. Generated baseline references have no authored
resolver. Opaque extensions make coverage `partial`.

Keep unresolved references visible when the list is empty. Ask the host which
edits to use when multiple operations match. Even a single candidate can leave
a dangling reference. Submit selected indexes as `resolvedBy` only after review,
including an empty dependents list for isolated removals. Reinspect whenever
the snapshot or edit order changes. For undo and redo use the live
`inspectDocumentReversal` result. If generated baselines change, its impact
accounts for that transition and takes precedence over a snapshot-only lookup.
Only guarded preparation validates the resulting document.

## Choose an operation

| Need                          | Public entry points / types                                                                                             | Contract boundary                                                                                |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Create identities/model       | Core `createModel`, `create*Id`, `createModelRevision`, `ModelDocument`                                                 | Caller-supplied nonblank identity; no I/O or uniqueness service                                  |
| Validate structure/references | Core `validateModelStructure`, `validateModelReference`, `validateModelValue`                                           | Tagged structure, local references, containment/ownership; no method interpretation              |
| Model independent views       | Core `DiagramView`, `ViewOccurrence`, `validateViews`                                                                   | Layout/occurrence data; no renderer                                                              |
| Describe low-level changes    | Core `ModelChange`, `InverseModelChange`, `PropertyState`                                                               | Data contracts; core exports no transaction executor                                             |
| Find a pack descriptor        | `resolveModelingPack`, `ModelingPack`                                                                                   | Descriptor lookup; use composition for complete profile compatibility                            |
| Compose exact profiles        | `composeModelingProfile`, `resolveTypeDefinition`, `packReference`                                                      | Exact registry/pins, explicit collisions/dependencies; no dynamic loader                         |
| Inspect extensions            | `inspectExtensionSupport`, `ExtensionEnvelope`                                                                          | Preserve opaque payload; support availability is not semantic validation                         |
| Validate semantics            | `validateModel`, `ModelValidationResult`, `MEMBER_GROUP_OPERATOR`                                                       | Inspect invalid/unsupported and coverage/provenance, not just diagnostics length                 |
| Compare semantic snapshots    | `compareDocumentSnapshots`, `SemanticComparisonRequest`, `SemanticComparisonResult`                                     | Contract 1 / semantic-model scope; explicit incomplete/incompatible evidence; no write authority |
| Assess notation               | `validateOccurrenceNotation`, `resolveOccurrenceNotation`                                                               | Contract/theme resolution; accessibility remains host-verified                                   |
| Propose/apply defaults        | `proposeDefaultPlan`, `generatedMemberIdentity`, `applyChangePlan`, `DEFAULTS_OPERATOR`                                 | Bounded explicit rule batch, baseline comparisons, exact retry; no rule cascade                  |
| Assess document               | `assessDocument`, `DocumentCheckpoint`, `DocumentContext`                                                               | Trusted registries plus semantic/view/notation/lifecycle assessment                              |
| Review deletion               | `inspectDocumentDeletion`, `reviewDeletion`, `DeletionReview`                                                           | Review dependents and resolving operations; no implicit cascade                                  |
| Prepare authored changes      | `prepareSemanticCommand`, `prepareViewCommand`                                                                          | Candidate checkpoint or rejection/replay, never durable commit                                   |
| Coordinate history            | `openDocumentSession`, `prepareSessionCommand`, `inspectDocumentReversal`, `pruneDocumentHistory`, `historyDiagnostics` | Guarded live stacks with durable retry receipts; reopen does not restore stacks                  |
| Encode/decode                 | `encodeDocument`, `decodeDocument`, `DOCUMENT_CODEC_LIMITS`                                                             | Bounded envelope 1/model format 2, explicit classification and original recovery bytes           |
| Integrate persistence         | `DocumentCommitPort`                                                                                                    | Interface only; host implements authorization, concurrency and atomic storage                    |

Methods accepting typed models/checkpoints expect trusted typed input. Use the
codec at a byte boundary, then inspect its classification/assessment and apply host
policy. Constructors, type assertions, registry names and `openDocumentSession`
are not arbitrary-data parsers or authorization checks. In particular,
`DocumentLoadResult` is a minimal handoff type; `DocumentDecodeResult` carries
classification, assessment and recovery bytes needed by a real load flow.

## Complete export inventory

These lists are checked against the extracted package declarations by the packed
example verification. They distinguish exported names from implemented features:
interfaces such as `DocumentCommitPort` do not install implementations. Counts
cover root exports only; `package.json` is a separate metadata subpath.

### Core runtime (13)

<!-- exports:modeling-core:runtime -->

```text
createConnectorOccurrenceId
createElementId
createElementOccurrenceId
createMemberId
createModel
createModelId
createModelRevision
createRelationshipId
createViewId
validateModelReference
validateModelStructure
validateModelValue
validateViews
```

### Core types (41)

<!-- exports:modeling-core:types -->

```text
ConnectorOccurrence
ConnectorOccurrenceId
DiagramView
ElementId
ElementOccurrence
ElementOccurrenceId
ElementOccurrenceReference
ElementReference
InverseModelChange
MemberId
MemberReference
MemberReferenceGroup
ModelChange
ModelDiagnostic
ModelDiagnosticLocation
ModelDocument
ModelElement
ModelEntityReference
ModelId
ModelMember
ModelProfile
ModelProperties
ModelReference
ModelRelationship
ModelRevision
ModelValue
OccurrenceAccessibility
PresentationOverrides
PropertyState
PropertySubject
RelationshipId
RelationshipReference
StructuralValidationResult
ViewBounds
ViewDiagnostic
ViewDiagnosticCode
ViewId
ViewOccurrence
ViewOccurrenceIdentity
ViewPoint
ViewReference
```

### Metamodel runtime (42)

<!-- exports:modeling-metamodel:runtime -->

```text
AUTHORING_ENVELOPE_FORMAT
AUTHORING_ENVELOPE_VERSION
AUTHORING_POLICY_CONTRACT_VERSION
DEFAULTS_OPERATOR
DEFAULT_DOCUMENT_HISTORY_POLICY
DOCUMENT_CODEC_LIMITS
DOCUMENT_ENVELOPE_FORMAT
DOCUMENT_ENVELOPE_VERSION
MEMBER_GROUP_OPERATOR
METAMODEL_CONTRACT_VERSION
PROFILE_DIMENSIONS
SEMANTIC_COMPARISON_CONTRACT_VERSION
applyChangePlan
assessAuthoringCheckpoint
assessDocument
compareDocumentSnapshots
composeModelingProfile
decodeAuthoringDocument
decodeDocument
encodeAuthoringDocument
encodeDocument
externalReferenceProperty
generatedMemberIdentity
historyDiagnostics
inspectDocumentDeletion
inspectDocumentReversal
inspectExtensionSupport
openDocumentSession
packReference
prepareAuthoringCommand
prepareAuthoringImport
prepareSemanticCommand
prepareSessionCommand
prepareViewCommand
proposeDefaultPlan
pruneDocumentHistory
resolveModelingPack
resolveOccurrenceNotation
resolveTypeDefinition
reviewDeletion
validateModel
validateNotationRegistry
validateOccurrenceNotation
```

### Metamodel types (109)

<!-- exports:modeling-metamodel:types -->

```text
AppliedChangeRecord
ApplyPlanResult
AuthoringAssessment
AuthoringBinding
AuthoringCheckpoint
AuthoringCommand
AuthoringCommitPort
AuthoringContext
AuthoringDecodeResult
AuthoringDeficiency
AuthoringEncodeResult
AuthoringPolicy
AuthoringSession
Cardinality
ChangeContext
ChangeDiagnostic
ChangeOrigin
ChangePlan
ChangeSnapshot
ChangeSource
ChangeState
ChangeTarget
ComposedModelingProfile
ConstraintBinding
ConstraintDefinition
ConstraintInstance
ConstraintReference
DefaultProposalInput
DefaultRule
DeletionReview
DocumentAssessment
DocumentBaselineChange
DocumentCheckpoint
DocumentCodecDiagnostic
DocumentCodecFailure
DocumentCodecLimits
DocumentCommand
DocumentCommandIdentity
DocumentCommandReceipt
DocumentCommitPort
DocumentContext
DocumentDecodeResult
DocumentDeletionImpact
DocumentDeletionInspection
DocumentDiagnostic
DocumentEdit
DocumentEncodeResult
DocumentEnvelope
DocumentExecution
DocumentHistoryPolicy
DocumentLoadResult
DocumentLocation
DocumentReversalPreview
DocumentSession
DocumentSnapshot
EndpointRoleDefinition
ExtensionDefinition
ExtensionEnvelope
ExtensionSupport
ExternalEvidenceContext
ExternalReferenceObservation
ExternalReferenceResult
ExternalReferenceTarget
GeneratedBaseline
GenerationComparison
GenerationOrigin
HostTheme
MemberRoleDefinition
MetamodelDiagnostic
MetamodelResult
ModelValidationInput
ModelValidationResult
ModelingPack
ModelingPackDefinition
ModelingProfileDefinition
NamespacedId
NotationAccessibility
NotationDefinition
NotationDiagnostic
NotationDiagnosticCode
NotationReference
NotationRegistryDiagnostic
NotationRegistryInput
NotationRegistryResult
NotationResult
NotationValidationResult
OccurrenceNotationBinding
OccurrenceNotationInput
PackReference
PrepareAuthoringResult
PrepareDocumentResult
PrepareSessionResult
ProfileDimension
PropertyDefinition
ProposalResult
ReferenceTarget
RuleReference
SemanticComparisonDiagnostic
SemanticComparisonEvidence
SemanticComparisonInput
SemanticComparisonRequest
SemanticComparisonResult
SemanticComparisonValue
SemanticDifference
TypeDefinition
TypeKind
TypeReference
ValidationDiagnostic
ValidationProvenance
ValidationReporter
ValidationRuleRegistration
ValueDefinition
```

## Incremental authoring

`prepareAuthoringImport` explicitly adopts a supported checkpoint with a guarded
empty edit and fresh revision. `prepareAuthoringCommand` accepts existing document
commands plus an exact admission binding; `assessAuthoringCheckpoint` separates
strict assessment from complete/incomplete/blocked admission. Use the distinct
`PrepareAuthoringResult`, `AuthoringSession` and `AuthoringCommitPort` family.
`decodeAuthoringDocument` and `encodeAuthoringDocument` use a separate envelope
and the existing codec limits. See [the guide](authoring.md) for all invariants,
recovery, authorized selection and migration restrictions.
