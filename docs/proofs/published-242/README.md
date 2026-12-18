# Rust release notes · 18 December 2026

[Modeling #242](https://github.com/anarchitects/anarchitecture-modeling/issues/242)
published two new crates on crates.io. Both start at **0.0.1**.
Use the branded names below for all Rust installs. The owner
[removed the original crates](../../adr/0006-capability-first-project-layout.md#distribution-update-on-18-december-2026)
after publication. JavaScript and TypeScript consumers can keep their existing
npm names and imports. The [npm 0.1.0 pair](../published-209/README.md)
was unchanged.

| Package and example                                                                               | Rust API                                                                                                                  | Archive SHA-256                                                    |
| ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| [anarchitects-modeling-core](https://crates.io/crates/anarchitects-modeling-core/0.0.1)           | [anarchitects_modeling_core](https://docs.rs/anarchitects-modeling-core/0.0.1/anarchitects_modeling_core/)                | `c86888625b11750ad377765ee717a6c9a0b873f82ee52bd5429300ce83198c9b` |
| [anarchitects-modeling-metamodel](https://crates.io/crates/anarchitects-modeling-metamodel/0.0.1) | [anarchitects_modeling_metamodel](https://docs.rs/anarchitects-modeling-metamodel/0.0.1/anarchitects_modeling_metamodel/) | `db68c7ef1aa643e2fb899fbd86047d645733ec8786de6ad2a3b56865ca01cc83` |

## Migrate a Rust application

**The original and branded crates define distinct Rust types.** For example,
a `ModelProfile` from the original core cannot be passed to branded metamodel.
The [migration rehearsal](../branded-240/README.md#what-passed) reproduced
the compiler error and tested recovery.

1. Save the working binary, source, `Cargo.toml`, `Cargo.lock`, any cached or
   vendored dependencies and copies of representative strict and draft documents.
   If you have the original dependencies, run `cargo test --frozen` and inspect
   `cargo tree --frozen` for callers that share these types. Otherwise inspect
   the manifests and lockfile directly. A fresh install of the original
   `modeling-core` and `modeling-metamodel` 0.0.1 pair will fail.
2. Upgrade the libraries that exchange those types together. Replace the old
   dependencies in `Cargo.toml`. Core-only applications can omit metamodel.
   Metamodel requires branded core at exactly `=0.0.1`.

   ```toml
   [dependencies]
   anarchitects-modeling-core = "=0.0.1"
   anarchitects-modeling-metamodel = "=0.0.1"
   ```

3. Change imports from `modeling_core` to `anarchitects_modeling_core` and
   from `modeling_metamodel` to `anarchitects_modeling_metamodel`.
   To retain the old import paths, use these aliases **instead** of the
   entries above. An alias only changes the local name. It cannot convert
   values from a dependency that still uses the original crate.

   ```toml
   [dependencies]
   modeling-core = { package = "anarchitects-modeling-core", version = "=0.0.1" }
   modeling-metamodel = { package = "anarchitects-modeling-metamodel", version = "=0.0.1" }
   ```

4. Run `cargo check`, review the lockfile diff and check `cargo tree --locked`
   for all four names. Confirm that your application and metamodel use the
   same core. Run `cargo test --locked` and reopen the saved copies. Check
   diagnostics, saved bytes and command replay before enabling writes.

**Rollback.** If the checks fail, stop writes. Restore the saved application
binary or restore the original source, manifest, lock and verified dependencies
together and run `cargo build --frozen`. A lockfile alone cannot recover the
removed crates. If neither route is available, keep writes disabled and
preserve the input bytes until you can verify a reader. Check the saved copies
with the previous reader before resuming. Reverting a dependency cannot undo
changes to documents.

## Publication receipts

Both tags point to [`fd3de60b`](https://github.com/anarchitects/anarchitecture-modeling/commit/fd3de60bfb3fff82df0f5001be733bbb65ef5db1).
[Producer run 50274949333](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/50274949333)
retained artifact `17216597806`. The [readiness decision](https://github.com/anarchitects/anarchitecture-modeling/issues/242#issuecomment-7837766928)
pins the [original ledger](ledger.json) at SHA-256
`3a66ff3a784a942dc2899032e17a4e071819df39c5217df3524f628b3d3ba718`.
The ledger and receipts here preserve the original JSON bytes independently
of GitHub artifact retention.

| Git tag and changelog                                                                                                                                                                                            | Owner authorization                                                                                     | Protected deployment                                                                            | Retained receipt                      |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------- |
| [anarchitects-modeling-core-rust@0.0.1](https://github.com/anarchitects/anarchitecture-modeling/blob/anarchitects-modeling-core-rust@0.0.1/packages/modeling-core/rust/CHANGELOG.anarchitects.md)                | [Core](https://github.com/anarchitects/anarchitecture-modeling/issues/242#issuecomment-7837930437)      | [50278580963](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/50278580963) | [17218722504](core-receipt.json)      |
| [anarchitects-modeling-metamodel-rust@0.0.1](https://github.com/anarchitects/anarchitecture-modeling/blob/anarchitects-modeling-metamodel-rust@0.0.1/packages/modeling-metamodel/rust/CHANGELOG.anarchitects.md) | [Metamodel](https://github.com/anarchitects/anarchitecture-modeling/issues/242#issuecomment-7838061837) | [50279222314](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/50279222314) | [17217824960](metamodel-receipt.json) |

Core passed public readback and a clean install before the metamodel dispatch.
The tag freeze was restored immediately after tag creation. The previous
tags, [original distribution hashes](../../../tools/proofs/published/pin.json)
and [publication receipts](https://github.com/anarchitects/anarchitecture-modeling/issues/208#issuecomment-7766757661)
preserve the release history.

## Public verification

On 18 December, crates.io listed `vrxj81` as publisher and sole owner of
each new package. Both sparse index entries were available and unyanked.
Their checksums and the downloaded files matched the approved archives.
Core had no library dependencies. Metamodel had one normal, mandatory
dependency on branded core `=0.0.1`.

Each rendered README was checked against its package name, import, example
output, versioned docs.rs API and tagged changelog. Both API pages resolved,
including `ModelDocument` and `ProfileDefinition`. The two packaged examples
ran in separate Rust 2024 applications with empty Cargo homes on Apple Silicon
macOS 27.2.1 using Homebrew Rust and Cargo 1.100.1.

| Installed example                                                                                         | Resolved registry packages | Observed output                             |
| --------------------------------------------------------------------------------------------------------- | -------------------------- | ------------------------------------------- |
| [Create and validate a model](../../../packages/modeling-core/rust/README.md#create-and-validate-a-model) | Core only                  | `001 valid=true`                            |
| [Diagnose a missing pack](../../../packages/modeling-metamodel/rust/README.md#diagnose-a-missing-pack)    | Metamodel and core         | `missing-pack at profile.selections.method` |

To repeat either check, create a fresh app outside this workspace with
`cargo new --edition 2024`. Install the guide's dependencies and copy its
Rust example into `src/main.rs`. From the app directory, run the following
with a fresh Cargo home for each example.

```sh
export CARGO_HOME="$(mktemp -d)"
cargo generate-lockfile
cargo fetch --locked
cargo tree --locked
cargo run --frozen
```

Compare every registry package and checksum in `Cargo.lock` with the table
above. The second example deliberately supplies an empty pack registry.
Both runs preserved their locks. For release automation and the remaining
OIDC work, see [publisher controls](../../production-registry-controls.md#first-branded-cargo-release).

### Checks after removal of the original crates

The original API entries, sparse index files and archive downloads returned
HTTP 404. The compatibility sections of both published 0.0.1 guides still
link to those old packages. Use the migration instructions above until the
[next guide updates](../../package-documentation.md#public-cargo-verification-on-18-december-2026).
Both branded downloads and both npm 0.1.0 tarballs still matched their recorded hashes.

Starting with the original metamodel example and lock, separate clean Cargo
homes resolved the branded pair from crates.io with direct imports and with
aliases. Both produced the missing-pack diagnostic above. An offline Cargo
registry with checksum-verified archives reproduced the mixed-core type
error (`E0308`). Restoring the original source, manifest and lock in a fresh
build directory with that registry passed `cargo build --frozen` and produced
the same diagnostic without changing the lock.

### Repeat the branded consumer check

With Node 24.24.0, Rust and Cargo 1.100.1 on PATH, run from the repository root.

```sh
out=$(mktemp -d)
node tools/proofs/published/cargo.mjs "$out/cargo.json"
```

The [Cargo proof](../../../tools/proofs/published/cargo.mjs) verifies the
ledger digest, both public sparse index entries, the exact core dependency
and both archive hashes. A separate application with an empty Cargo home
resolves the branded pair under local aliases and verifies its own lock
before the frozen run. It compares the 16-element and 1,000-element checkpoint
hashes with the [original results](../published-209/rust.json). The check
does not download the original crates or require npm packages.

The [workflow](../../../.github/workflows/published-consumers.yml) uploads
`cargo.json` as `published-consumer-branded-cargo` independently of the two
[npm jobs](../published-209/README.md#reproduce-the-checks).

## Consumer handoffs

Modeling followed up on the [seven earlier threads](../published-209/README.md#consumer-handoff-index)
on 18 December. The links below identify the delivered comments. Blueprint
and Archimatrix require repository access. Each recipient owns its adoption
decision. Archimatrix stays on npm 0.0.3.

| Recipient                                                                                                     | Scope                                                        |
| ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| [Blueprint #87](https://github.com/anarchitects/anarchitecture-blueprint/issues/87#issuecomment-7838291644)   | O37 dependency review and host-specific evidence.            |
| [Archimatrix #12](https://github.com/anarchitects/archimatrix/issues/12#issuecomment-7838294062)              | Paused development, npm 0.0.3 pin and VSIX checks.           |
| [Community #780](https://github.com/anarchitects/anarchitecture-community/issues/780#issuecomment-7838294801) | Projection evidence and Rust type identity.                  |
| [Plugins #695](https://github.com/anarchitects/anarchitecture-plugins/issues/695#issuecomment-7838295518)     | Cargo aliases, stable Nx projects and task inference.        |
| [Plugins #696](https://github.com/anarchitects/anarchitecture-plugins/issues/696#issuecomment-7838296268)     | Independent tag histories, exact pins and publication order. |
| [Plugins #699](https://github.com/anarchitects/anarchitecture-plugins/issues/699#issuecomment-7838296903)     | Node-API payloads and native archive identity.               |
| [Plugins #700](https://github.com/anarchitects/anarchitecture-plugins/issues/700#issuecomment-7838297542)     | WASM inputs, loader, declarations and asset recovery.        |
