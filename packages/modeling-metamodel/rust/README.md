# anarchitects-modeling-metamodel

Use this crate to define a modeling language, validate models against
selected definitions and prepare edits that your application can review
before saving. You supply the packs and decide which rules are trusted.
The crate includes no particular standard, editor or storage service.

## Install

Add [anarchitects-modeling-metamodel](https://crates.io/crates/anarchitects-modeling-metamodel/0.0.1)
and [anarchitects-modeling-core](https://crates.io/crates/anarchitects-modeling-core/0.0.1)
to your application using the exact versions below. Metamodel requires core
0.0.1. The example imports both crates directly.

Tested with the Rust 2024 edition, Cargo and rustc 1.100.1 on Apple Silicon
macOS. These are native Rust calls. No JavaScript tooling, service, runtime
initialization or configuration file is required.

## Diagnose a missing pack

Create a binary with `cargo new --edition 2024 profiles`. In
`profiles/Cargo.toml`, replace the empty dependency section with the following.

```toml
[dependencies]
anarchitects-modeling-core = "=0.0.1"
anarchitects-modeling-metamodel = "=0.0.1"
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

| Task             | Public API and application responsibilities                                                                                                                                    |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Validate         | Use `validate_model` for model rules and `assess_document` for a checkpoint. Inspect diagnostics and coverage. Preserving an unknown extension does not validate its contents. |
| Compare          | `compare_document_snapshots` compares semantics. Check coverage separately from equality. Layout, approvals and command history are outside that comparison.                   |
| Edit             | `prepare_semantic_command` and `prepare_view_command` prepare changes. Review deletion impact and generated defaults before committing.                                        |
| Save and reopen  | Use `encode_document` and `decode_document` for strict checkpoints. Keep the original bytes if decoding fails or coverage is incomplete.                                       |
| Work with drafts | Choose an explicit policy for `prepare_authoring_import`. Use `encode_authoring_document` and `decode_authoring_document` for drafts, which the strict reader refuses.         |

For paired members on a local relationship, the source build adds
`ENDPOINT_MEMBER_GROUPS_OPERATOR` (`foundation:endpoint-member-groups`,
version `1`). Declare two ordered roles named `foundation:source` and
`foundation:target` and register the exact pack and rule. Use empty
parameters. Validation checks each member's owner against its endpoint
and requires equal lengths. The member at index `i` pairs with index `i`
on the other side. The published 0.0.1 crate does not implement this rule.

Strict and draft documents use separate version-1 envelopes with model
format 2. Check codec limits and the returned result before replacing data.
Typed encoding is deterministic but can change field order. Keep the original
bytes when a digest depends on them.

The application owns authorization and file I/O. Check the expected revision
atomically when saving and persist the receipts with the checkpoint. Reuse
the original command ID and inputs on retry. A conflicting retry needs review.
Reopening resets live undo and redo history.

## Compatibility and support

See the [versioned API reference](https://docs.rs/anarchitects-modeling-metamodel/0.0.1/anarchitects_modeling_metamodel/)
and [release notes](https://github.com/anarchitects/anarchitecture-modeling/blob/anarchitects-modeling-metamodel-rust@0.0.1/packages/modeling-metamodel/rust/CHANGELOG.anarchitects.md).

If you use [modeling-metamodel](https://crates.io/crates/modeling-metamodel/0.0.1)
and `modeling-core`, replace both dependencies with the pair above. Change
Rust imports to `anarchitects_modeling_metamodel` and `anarchitects_modeling_core`.
The original and branded crates define distinct types even at the same version.
Migrate all callers that exchange typed values together. A local dependency
alias can preserve an import name but cannot convert those values.
If you see a type mismatch for `ModelProfile`, inspect `cargo tree` for
a second core package or version. Align every dependency sharing model types.

Before a 0.x upgrade, save the previous application, manifest, lockfile and
representative documents. Inspect dependency changes and run `cargo test --locked`.
If behavior regresses, restore the previous build and lock, then verify copies
of saved data before resuming writes. A crate downgrade cannot undo file changes.

[Report a bug or ask a question](https://github.com/anarchitects/anarchitecture-modeling/issues)
with the package version, toolchain and a small reproduction. Report security
issues privately to [johan@anarchitects.dev](mailto:johan@anarchitects.dev).

Licensed under Apache-2.0. See the included LICENSE and NOTICE for license
terms and attribution. Synthetic examples convey no rights to third-party
modeling standards.
