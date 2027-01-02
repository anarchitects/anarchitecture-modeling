# Modeling Workbench · Rust authoring and projections

A host can ask which capabilities an edit needs, preview a guarded transaction
and check a canonical response against the original request. The same code
works with different caller-supplied Method Packs.

## Install

The workspace build uses Metamodel 0.1.4. For the published Workbench 0.0.1
crate, use [its original dependency pins](https://docs.rs/crate/anarchitects-modeling-workbench/0.0.1)
with Metamodel 0.1.1. The following Rust 2024 example uses the locally
packaged Workbench crate and was tested with Rust 1.100.1.

```toml
[dependencies]
modeling-workbench = { package = "anarchitects-modeling-workbench", version = "=0.0.1" }
modeling-core = { package = "anarchitects-modeling-core", version = "=0.0.2" }
modeling-metamodel = { package = "anarchitects-modeling-metamodel", version = "=0.1.4" }
```

Start with no editing capabilities. Save this as `src/main.rs` and run
`cargo run`. A read-only host can still request a projection.

```rust
use modeling_workbench::Capabilities;

fn main() {
    let host = Capabilities::default();
    assert!(!host.semantic && !host.views);
}
```

## Who owns each step

| Layer                                                                    | Responsibility                                                                                                                                                                                                    |
| ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Core](https://docs.rs/crate/anarchitects-modeling-core/0.0.2)           | Typed model, member, relationship and view identities, values, geometry and structural integrity                                                                                                                  |
| [Metamodel](https://docs.rs/crate/anarchitects-modeling-metamodel/0.1.4) | Exact pack composition, validation, notation resolution, deletion evidence, guarded semantic and view edits, session history, undo, redo and receipt replay                                                       |
| Workbench                                                                | Bind an interaction to a checked snapshot, derive guards from a selection, inspect semantic and view capabilities together, coordinate preview and reconciliation, project palette, inspector and occurrence data |
| Host                                                                     | Choose trusted runtime, definitions and policy, render the interaction, authorize writes, check the current revision, persist atomically and return canonical state                                               |

## Host flow

1. Supply a trusted model ID and a `ComposedProfile` from the Method Pack Runtime
   or `compose_modeling_profile`. Supply the corresponding `SessionContext`,
   history limits and supported interaction capabilities. Keep this selection
   fixed for a request and its retries. Do not derive trust from submitted data.
2. Call `Workbench::open` with the host's current `DocumentSession`. The
   Workbench checks the selected definitions, strict assessment and live history.
   It borrows that session. For a persisted checkpoint, use Metamodel's
   `open_document_session` to restore receipts with fresh live stacks.
3. Build a `SessionIntent` with existing guarded edits. Use `rename` for a
   selected element or member and `place` for final occurrence bounds.
   Relationships use declared properties for labels. Selection, hover, pan and
   drag previews stay in the host. A durable view edit advances the shared
   revision while retaining semantic identities.
4. Use `inspect` to get required capabilities and deletion impacts by operation
   index, including those of a reversal. Supply explicit reviews and resolving
   edits. Availability describes host support only. To check a connection, use
   `prepare` with the exact relationship and any required constraint bindings.
   This runs the same endpoint, member and key rules as other transactions.
5. Retain the exact command from `command`, including its stable ID and
   revisions. Handle Workbench refusals and Metamodel's `Rejected` diagnostics.
   A `Prepared` candidate is a preview. The authoritative host must independently
   recheck the actor, revision, trusted pins, policy and validity before saving.
6. On success call `reconcile` with the submitted command and the host's canonical
   session. It checks for the exact command receipt and keeps any later edits.
   A `Replayed` receipt proves prior execution. Never save a second copy.
   On rejection keep the accepted session. On a lost response resubmit the same
   command or fetch canonical state. On stale revision, missing receipt or
   conflict, refresh and review before preparing a new command.

The caller supplies the canonical response and its freshness. The Workbench
cannot authenticate a response or order opaque revisions. It performs no
I/O, persistence, offline merge or automatic rebase. This increment supports
strict sessions. Metamodel's separate draft admission API remains available
to its callers. [#315](https://github.com/anarchitects/anarchitecture-modeling/issues/315)
owns the versioned binding surface and independent host proof.

## Presentation contract v1

Call [`Authoring::project`](src/projection.rs) on the checked session. The
returned projection borrows the current snapshot and identifies its model,
revision and selected profile. Rebuild it after accepting a new revision.
The [host example](https://github.com/anarchitects/anarchitecture-modeling/blob/anarchitects-modeling-workbench-rust@0.0.1/packages/modeling-workbench/rust/tests/projection.rs) uses the same path for both profiles.

```rust
let scene = editor.project(Some(&descriptions))?;
for entry in &scene.palette {
    println!("{} ({:?})", entry.label, entry.action);
}
for field in scene.inspector(&selection)? {
    println!("{} ({:?})", field.definition.id, field.action);
}
```

A host supplies optional `projection::Presentation` data alongside the loaded
definitions. Use `projection::CONTRACT_VERSION` (1), the composed profile's
canonical selection and one `TypePresentation` per described type. Each entry
pins the owning pack, version, contract, kind and type ID. Supply a label and
accessible meaning. A relationship may select a declared string property
for its instance label. Names remain the labels for elements and members.

- **Fallback.** `project(None)` and omitted entries use qualified type IDs and
  leave meaning absent. A missing or blank relationship label value falls back
  to its type label. An unsupported version, mismatched selection, unknown or
  repeated type, blank description or unsupported label property returns a
  `ProjectionError`. Entry indexes are zero-based. A host may explicitly retry
  without descriptions. The descriptor never changes the semantic assessment.
- **Palette and inspector.** Effective definitions include additive fields,
  requiredness, value types, permitted values, list cardinality, member owners,
  endpoint pairs and constraint roles. `Field::edit` guards the current value
  or its absence. Replace nested values as a whole. A read-only host can still
  inspect fields. Use `prepare` to validate an actual connection or field write.
- **Identity and ports.** Join each entity to its palette entry by full type
  reference. Members reference their owners. Keys remain constraint groups.
  `Entity::ports()` exposes a relationship's bound member roles, preserving
  member IDs and order. The host chooses how to display them.
- **Views.** Join each appearance by model, view and typed occurrence ID.
  Repeated placements can share a semantic target. The Metamodel supplies the
  validated notation, including shape or connector tokens and accessibility
  requirements. Allowed overrides come from the pinned notation definition.
  Optional captions cannot repair missing notation or illegal overrides.
  Hosts resolve visual styles and verify rendered accessibility and performance.
- **Diagnostics.** Use `projection::indicators(assessment.as_ref(), &diagnostics)`
  for a rejected command. For `Refusal::Checkpoint(report)` pass
  `Some(&report)` and `&[]`. Indicators retain source paths, target references
  where available and distinct semantic, view, notation, document and command
  locations. Display failed previews separately from the accepted scene.

Version 1 is a typed Rust API. It adds no archive fields, renderer dependencies
or serialization requirements to existing Method Packs.

## Instance bounds

In the workspace build, call `scene.multiplicities(&rules)` on a checked
projection. The published 0.0.1 crate predates this method. Each
`projection::MultiplicityRule` names a fully qualified relationship type
and either `MultiplicityEvidence::Declared` property selectors or
`MultiplicityEvidence::Reference` key, role and nullability selectors.
Supply trusted rules independently of the presentation. Unknown types,
duplicate rules and incompatible selectors return an error.

Each result borrows one relationship reference. Source counts source
instances per target. Target counts target instances per source. Match
`Bound::Declared`, `Bound::Derived` or `Bound::Unspecified` on each minimum
and maximum. `Maximum::Unbounded` means no upper limit. With an empty
rule slice all bounds are unspecified, even for one-member ports.
Projection leaves the snapshot and its pins intact.

## Run the native example

From the repository root, follow the [workspace setup](https://github.com/anarchitects/anarchitecture-modeling/blob/anarchitects-modeling-workbench-rust@0.0.1/README.md#development)
and run the [synthetic host tests](https://github.com/anarchitects/anarchitecture-modeling/blob/anarchitects-modeling-workbench-rust@0.0.1/packages/modeling-workbench/rust/tests/authoring.rs).

```sh
yarn nx run modeling-workbench-rust:test
```

The [fixture](https://github.com/anarchitects/anarchitecture-modeling/blob/anarchitects-modeling-workbench-rust@0.0.1/packages/modeling-workbench/rust/tests/support/mod.rs) supplies conceptual and logical definitions.
The logical profile adds a mandatory key and paired member endpoints. Both use
the same Rust API. Tests simulate the host returning a session in memory.
They do not establish browser parity, product adoption or connected authority.
