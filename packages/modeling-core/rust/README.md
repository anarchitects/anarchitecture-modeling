# anarchitects-modeling-core

Use this crate to build an in-memory model, give its elements stable
identities and check references and containment. A diagram can show the
same element more than once without duplicating it in the model.

Core has no library dependencies. It checks structure. Add the companion
metamodel crate when you need rules for a modeling language, editing
commands or a document codec.

## Install

Add [anarchitects-modeling-core](https://crates.io/crates/anarchitects-modeling-core/0.0.1)
to your application using the exact version below. The example uses only core.

Tested with the Rust 2024 edition, Cargo and rustc 1.100.1 on Apple Silicon
macOS. These are native Rust calls. No JavaScript tooling, service, runtime
initialization or configuration file is required.

## Create and validate a model

Create a binary application with `cargo new --edition 2024 catalog`. In
`catalog/Cargo.toml`, replace the empty dependency section with the following.

```toml
[dependencies]
anarchitects-modeling-core = "=0.0.1"
```

Save this as `catalog/src/main.rs`.

```rust
use anarchitects_modeling_core::{ModelDocument, ModelProfile, validate_model_structure};

fn main() {
    let profile = ModelProfile { id: "catalog".into(), version: "1".into() };
    let model = ModelDocument::new("001", "Inventory", profile).unwrap();
    let result = validate_model_structure(&model);
    println!("{} valid={}", model.id.as_str(), result.valid);
}
```

Run `cargo run` from the application directory. You should see this output.

```text
001 valid=true
```

## Working with a model

| Task                        | Public API                                                                                                                                           |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Build a document            | `ModelDocument::new` takes your ID, name and profile. Save the ID independently of the display name.                                                 |
| Store values and references | Use `ModelValue` and typed references. Check them with `validate_model_value` and `validate_model_reference`.                                        |
| Inspect a model             | `validate_model_structure` returns `valid` and `diagnostics`. Resolve duplicate IDs, missing targets and invalid containment before using the model. |
| Check a diagram             | `validate_views` checks `DiagramView` occurrences against the model. Your application renders the view.                                              |

The example uses a known valid ID. For user input, handle constructor errors
instead of unwrapping them. Identity constructors reject blank input and
preserve spelling, including leading zeroes. They do not allocate unique IDs.

A valid structure can still violate a domain rule. The profile on the model
identifies a definition. Core does not fetch it or validate its semantics.
These calls operate on memory and leave files and network resources untouched.
Model format 2 is versioned independently of the crate and profile.

## Compatibility and support

See the [versioned API reference](https://docs.rs/anarchitects-modeling-core/0.0.1/anarchitects_modeling_core/)
and [release notes](https://github.com/anarchitects/anarchitecture-modeling/blob/anarchitects-modeling-core-rust@0.0.1/packages/modeling-core/rust/CHANGELOG.anarchitects.md).

If you use [modeling-core](https://crates.io/crates/modeling-core/0.0.1),
replace the dependency with the one above and change Rust imports from
`modeling_core` to `anarchitects_modeling_core`. The two packages define
distinct Rust types even at the same version.
Migrate all callers that exchange typed values together. A local dependency
alias can preserve an import name but cannot convert those values.
If you use metamodel, upgrade to `anarchitects-modeling-metamodel` at
the same time and use its exact core version.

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
