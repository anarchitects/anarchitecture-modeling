# anarchitects-modeling-metamodel

Use this crate to define a modeling language, validate models against
selected definitions and prepare edits that your application can review
before saving. You supply the packs and decide which rules are trusted.
The crate includes no particular standard, editor or storage service.

## Install

Add [anarchitects-modeling-metamodel](https://crates.io/crates/anarchitects-modeling-metamodel/0.1.3)
and [anarchitects-modeling-core](https://crates.io/crates/anarchitects-modeling-core/0.0.2)
to your application. Metamodel requires exactly the core version pinned
below. The example imports both crates directly.

Tested with the Rust 2024 edition, Cargo and rustc 1.100.1 on Apple Silicon
macOS. These are native Rust calls. No JavaScript tooling, service, runtime
initialization or configuration file is required.

## Check notation before opening a model

Since 0.1.3, call `validate_notation_registry(&composition, &definitions, theme.as_ref())`
with a successful `compose_modeling_profile` result. Pass `&[]` for an absent
registry and `None` to skip theme coverage. Each `NotationRegistryDiagnostic`
identifies the exact notation and field path. The check includes unused
definitions and all permitted token overrides. Continue to validate labels
and applied overrides per occurrence and verify rendered contrast in the host.

## Diagnose a missing pack

Create a binary with `cargo new --edition 2024 profiles`. In
`profiles/Cargo.toml`, replace the empty dependency section with the following.

```toml
[dependencies]
anarchitects-modeling-core = "=0.0.2"
anarchitects-modeling-metamodel = "=0.1.3"
```

Save this as `profiles/src/main.rs`.

```rust
use anarchitects_modeling_core::ModelProfile;
use anarchitects_modeling_metamodel::{
    Dimension, PackReference, ProfileDefinition, Selection, compose_modeling_profile,
};

fn main() {
    let profile = ProfileDefinition {
        identity: ModelProfile { id: "catalog".into(), version: "1".into() },
        selections: vec![Selection {
            dimension: Dimension::Method,
            pack: PackReference {
                id: "catalog:method".into(),
                version: "1".into(),
                contract_version: "1".into(),
            },
        }],
    };
    let errors = compose_modeling_profile(&profile, &[]).unwrap_err();
    println!("{} at {}", errors[0].code, errors[0].path);
}
```

Run `cargo run` in the application directory. The deliberately empty registry
produces the following output.

```text
missing-pack at profile.selections.method
```

## Working with definitions and documents

The example requests an exact definition from an empty registry. Supply
a matching `PackDefinition` and its dependencies to resolve `missing-pack`.
Check the reported selection path, ID, version and contract. Conflicts
produce diagnostics. The library never downloads packs or picks a newer one.

### Load a portable Method Pack

Version 0.0.3 adds `load_method_packs`. Existing typed registries can keep
using `compose_modeling_profile` as shown above.

1. Verify the archive's provenance and integrity before extraction. Obtain
   the expected artifact ID, artifact version and semantic pin from your
   application's trusted configuration.
2. Create one `MethodPackSource` per distinct selected pin, including
   dependencies. Supply the expected values and the original UTF-8 bytes
   of `manifest.json` and `pack.json`. The pack builder converts YAML to
   JSON at build time.
3. Call `load_method_packs(&profile, &sources)`. The loader checks format 1,
   exact pins, dependencies, conflicts and supported operators. On failure,
   inspect the diagnostic code and path.
4. On success, use the packs in the returned `ComposedProfile` and separately
   approved rules to assess the model. Loading alone does not validate it.

### Work with models

| Task             | Public API and application responsibilities                                                                                                                                    |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Validate         | Use `validate_model` for model rules and `assess_document` for a checkpoint. Inspect diagnostics and coverage. Preserving an unknown extension does not validate its contents. |
| Compare          | `compare_document_snapshots` compares semantics. Check coverage separately from equality. Layout, approvals and command history are outside that comparison.                   |
| Edit             | `prepare_semantic_command` and `prepare_view_command` prepare changes. Review deletion impact and generated defaults before committing.                                        |
| Save and reopen  | Use `encode_document` and `decode_document` for strict checkpoints. Keep the original bytes if decoding fails or coverage is incomplete.                                       |
| Work with drafts | Choose an explicit policy for `prepare_authoring_import`. Use `encode_authoring_document` and `decode_authoring_document` for drafts, which the strict reader refuses.         |

For paired members on a local relationship, version 0.0.2 adds
`ENDPOINT_MEMBER_GROUPS_OPERATOR` (`foundation:endpoint-member-groups`,
version `1`). Declare two ordered roles named `foundation:source` and
`foundation:target` and register the exact pack and rule. Use empty
parameters. Validation checks each member's owner against its endpoint
and requires equal lengths. The member at index `i` pairs with index `i`
on the other side. Use a new pack version when adding this rule. Keep the
previous pack for readers using 0.0.1, which cannot validate the new rule.

Since 0.1.1, `TARGET_MEMBER_GROUP_OPERATOR` adds two checks
to the ordered endpoint rule. The target sequence must equal a nonempty
ordered distinct role on one `MEMBER_GROUP_OPERATOR` binding of the target
element in the same pinned pack. Members at matching positions must have
the same declared type. Pass exactly two string scalar parameters,
`foundation:targetConstraint` and `foundation:targetRole`, with the selected
definition and role IDs. Register both rules. Use a new semantic pin and
retain the previous definition for older readers. Rust 0.1.0 cannot load
this operator.

The workspace also supports `FIXED_TARGET_MEMBER_GROUP_OPERATOR`
(`foundation:fixed-target-member-group` version `1`). Use the same parameters,
target selection and registration procedure as above. Declare exactly
one member type for each ordered endpoint role. The pair may differ.
The validator checks every position against its role's type. The pack
author decides compatibility. Multiple types per role fail composition.
The original operator still requires pairwise identity. Keep older packs
for 0.1.3 and earlier readers, which reject the new operator at load time.

In 0.1.0, `MEMBER_REFERENCE_ROLE_OPERATOR` checks the referring
member's identity in one named role on the referenced relationship.
Set `ConstraintDefinition::member_reference` to `Some(MemberReferenceRole {
property, binding, role })` with the property ID, exact constraint reference
and role ID. Use empty local roles and parameters. Bind the new constraint
to the member and register its exact rule alongside the relationship rule.
An absent or ambiguous relationship binding invalidates the member reference.
An unregistered rule leaves coverage partial.

**Rust source migration from 0.0.3.** Add `member_reference: None` to
existing `ConstraintDefinition` literals. Include the field or use `..` in
exhaustive patterns. Existing pack JSON omits the field and retains its
behavior. Adopt the operator under a new semantic pack pin and keep the
previous pin for older readers.

Strict and draft documents use separate version-1 envelopes with model
format 2. Check codec limits and the returned result before replacing data.
Typed encoding is deterministic but can change field order. Keep the original
bytes when a digest depends on them.

The application owns authorization and file I/O. Check the expected revision
atomically when saving and persist the receipts with the checkpoint. Reuse
the original command ID and inputs on retry. A conflicting retry needs review.
Reopening resets live undo and redo history.

## Inspect an ordered edit batch

The single-edit `inspect_document_deletion` remains available. Since 0.1.2,
`inspect_document_deletions(&checkpoint, &edits)`
returns a `DeletionInspection` for every removal. Each `DeletionDependent`
retains its location and the zero-based `candidate_indexes` of proposed
operations that address its owner. No candidate is selected automatically.
Review partial coverage and empty or ambiguous matches with the host.
Only guarded preparation validates that the selected edits resolve the
references. Reinspect against the current checkpoint before a reversal.

## Compatibility and support

See the [versioned API reference](https://docs.rs/anarchitects-modeling-metamodel/0.1.3/anarchitects_modeling_metamodel/)
and [release notes](https://github.com/anarchitects/anarchitecture-modeling/blob/anarchitects-modeling-metamodel-rust@0.1.3/packages/modeling-metamodel/rust/CHANGELOG.anarchitects.md).

The original `modeling-metamodel` and `modeling-core` crates were removed
from crates.io. Follow the [Rust migration guide](https://github.com/anarchitects/anarchitecture-modeling/blob/65e549ab1fb7b09be8fccec04bbf03cbdc1b535c/docs/proofs/published-242/README.md#migrate-a-rust-application)
and use the exact `anarchitects-modeling-metamodel` and
`anarchitects-modeling-core` pins in the install example above. Change
imports from `modeling_metamodel` to `anarchitects_modeling_metamodel`
and from `modeling_core` to `anarchitects_modeling_core`.

Upgrade all callers that exchange model types together. The two core
crates define distinct Rust types even at the same version. A Cargo
alias can preserve an import name but cannot convert an original
`ModelProfile` into the type metamodel expects. If you see a type
mismatch, inspect `cargo tree` for a second core package or version.

Before upgrading, save the working application build, source, manifest,
lockfile and copies of representative documents. To rebuild with the
removed crates, retain verified cached or vendored dependencies too.
A lockfile alone cannot restore those crates on a clean machine.

Review the dependency changes and run `cargo test --locked`. If behavior
regresses, restore the saved build or rebuild with `cargo build --frozen`
using the saved inputs. Test the document copies before resuming writes.
A downgrade cannot undo file changes.

[Report a bug or ask a question](https://github.com/anarchitects/anarchitecture-modeling/issues)
with the package version, toolchain and a small reproduction. Report security
issues privately to [johan@anarchitects.dev](mailto:johan@anarchitects.dev).

Licensed under Apache-2.0. See the included LICENSE and NOTICE for license
terms and attribution. Synthetic examples convey no rights to third-party
modeling standards.
