# Explicit Cargo workspace

The two Rust libraries in the [Cargo workspace](../../Cargo.toml) are the executable boundary reference for [#109](https://github.com/anarchitects/anarchitecture-modeling/issues/109). Cargo resolves and compiles the crates. Nx 24.1.1 orders the explicit tasks. Both crate manifests inherit the unpublished workspace version `0.0.0` and `publish = false`. Semantic implementation belongs to #101, production bindings to #102 and release feasibility to #112. [ADR 0005](../adr/0005-portable-rust-modeling-boundaries.md)

| Nx project                            | Dependency and evidence                                                                                                                                                                                                                                                                                                 |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rust-modeling-core`                  | Owns the `modeling-core` crate. A compile-fail doctest exercises the absence of the metamodel crate from its dependency closure.                                                                                                                                                                                        |
| `rust-modeling-metamodel`             | Its Cargo manifest declares one local path dependency on core. Its explicit Nx dependency names `rust-modeling-core`. A doctest links both libraries.                                                                                                                                                                   |
| `node-binding-reference`              | A Node process runs the metamodel's compiled `binding_probe` example and checks its reported crate name against the public npm metadata. Nx records the executable dependency explicitly and infers the TypeScript package edge from the metadata import. This fixture stands in for a binding until #102 supplies one. |
| `modeling-core`, `modeling-metamodel` | Existing TypeScript projects retain their public `@anarchitects/*` entries, inward dependency and independent Nx Release configuration.                                                                                                                                                                                 |

## Direct native build and test

Use Rust and Cargo **1.100.1** with the host standard library and native linker. Rustup reads the [toolchain pin](../../rust-toolchain.toml). With a standalone installation, check both versions explicitly. The workspace uses the 2024 edition and resolver 3. Track the root `Cargo.lock`. When a manifest dependency changes, regenerate the lockfile with Cargo and review the diff together. All current dependencies resolve within the workspace, so `--frozen` enforces the lockfile and offline operation.

```sh
cargo metadata --frozen --format-version 1
cargo build --workspace --frozen
cargo test --workspace --frozen
```

To reproduce the native-only check on a POSIX host, run the following from the repository root. It uses the installed toolchain's own binaries, checks that neither JavaScript tool resolves, and starts with an empty Cargo home and output directory.

```sh
native_work=$(mktemp -d)
rust_bin=$(rustc --print sysroot)/bin
env -i HOME="$HOME" CARGO_HOME="$native_work/home" CARGO_TARGET_DIR="$native_work/target" \
  PATH="$rust_bin:/usr/bin:/bin" /bin/sh -ec '
    if command -v node || command -v nx; then exit 1; fi
    cargo build --workspace --frozen
    cargo test --workspace --frozen
  '
```

## Nx tasks and artifacts

Use the repository's Yarn installation. These commands exercise the native reference and the TypeScript package boundary independently.

```sh
yarn nx graph --file=tmp/cargo-graph.json
node tools/ci/check-project-graph.mjs tmp/cargo-graph.json
NX_NO_CLOUD=true yarn nx run-many -t cargo-build cargo-build-release cargo-test binding-check --skip-nx-cache
NX_NO_CLOUD=true yarn nx run modeling-metamodel:package-check --skip-nx-cache
```

| Target                | Order                                              | Result                                                                                                                  |
| --------------------- | -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `cargo-build`         | Dependency builds first, using Cargo's dev profile | The owning crate's `dist/native/dev/` contains its library archive and, for metamodel, the executable example.          |
| `cargo-build-release` | Dependency release builds first                    | The same artifact names under `dist/native/release/`, compiled with the release profile.                                |
| `cargo-test`          | Dependency dev builds first                        | Cargo executes the tests in its test profile. Nx caches the successful task result. There are no restorable test files. |
| `binding-check`       | Requires `rust-modeling-metamodel:cargo-build`     | Runs the native executable and checks the npm package identity on every invocation.                                     |

Cargo recompiles path dependencies in each task's own build directory. Nx ordering expresses producer and consumer relationships. The only configured target triple is the compiler's native host. The helper supplies it explicitly and keeps Cargo scratch state under `tmp/cargo/<crate>/<host>/<profile>/<action>/<task-hash>/`. Nx restores only the declared final build outputs. Dev and release have separate destinations. Direct Cargo commands use Cargo's own target directory.

The [Nx inputs](../../nx.json) cover the project and its dependencies, the workspace and crate manifests, lockfile, toolchain pin, tracked Cargo configuration, task helper and Nx configuration. The [helper](../../tools/cargo/native.sh) fingerprints the checkout path, selected compiler and Cargo versions, host, sysroot, compiler driver and linker. On macOS it includes the active SDK path and version. The checkout path matters because debug information can contain it. Each invocation uses a fresh Cargo home and a controlled environment with an explicit compiler path and toolchain. Caller flags, profile overrides, wrappers, registry configuration and target-directory overrides are excluded from the Nx lane. Direct Cargo remains available for experiments outside these settings.

## Verified locally

On macOS ARM64, Cargo metadata resolved exactly two unpublished workspace members and one path edge. Direct build and test passed with Node and Nx absent from the execution path. The resolved Nx graph contained five projects. Both native profiles built, both boundary doctests passed, and the Node fixture executed the staged dev binary. The existing uncached package check verified both npm archives, their public ESM entries and declarations, and all five shipped consumer examples.

For pinned affected comparisons, cache restoration, concurrent builds, boundary-rule outcomes and CI coverage, see the [Nx/Cargo verification evidence](nx-cargo-verification.md).

## Requirements handed to Plugins on 12 December 2026

Plugins can use Modeling revision `6d3294166e3fefaed08419f66da5c2b2f1c94aab` as a consumer fixture. The root virtual workspace has two members under `crates/`. Today both Nx projects declare the same three target names and six commands in total. The metamodel project also repeats its Cargo path dependency as an Nx edge. Inference could supply the member roots, the local dependency and the standard targets where their behavior matches. Modeling owns the Rust-prefixed project identities, lifecycle and boundary tags, cross-language binding edge, and staged artifact contract. [Core project](../../crates/modeling-core/project.json) · [Metamodel project](../../crates/modeling-metamodel/project.json) · [Binding project](../../fixtures/node-binding-reference/project.json) · [Dated handoff on Plugins #695](https://github.com/anarchitects/anarchitecture-plugins/issues/695#issuecomment-7660597475)

| Candidate check                                                    | Expected result and source                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Discover members with the installed Cargo toolchain                | On a clean export of the Cargo files with an empty Cargo home, `cargo metadata --frozen --format-version 1` resolved both packages and the metamodel-to-core edge. Tracked file hashes stayed identical and no target directory appeared. Removing the lockfile in that copy made Cargo fail and left it absent. Plugins should surface the failed resolution with its cause and a user action. Discovery must avoid installs, builds, workspace writes and unexpected network access. [Cargo workspace](../../Cargo.toml) · [Plugin discovery requirements](https://github.com/anarchitects/anarchitecture-plugins/issues/695) |
| Infer the metamodel member in the mixed workspace                  | Resolve `crates/modeling-metamodel` to `rust-modeling-metamodel`, with an edge to `rust-modeling-core`. Keep the existing TypeScript project at `packages/modeling-metamodel` under its unprefixed name, and preserve the Node fixture's dependencies on both metamodel projects. [Cargo dependency](../../crates/modeling-metamodel/Cargo.toml) · [TypeScript project](../../packages/modeling-metamodel/project.json)                                                                                                                                                                                                         |
| Infer `cargo-build` while the explicit metamodel target is present | Resolve one `rust-modeling-metamodel:cargo-build`. Keep its explicit command, dev output directory, dependency-first order and cache inputs. A generic library-only build would omit the staged example that the Node fixture executes. For ambiguous ownership between inference providers, report the project, target and competing providers so the user can rename or disable the conflicting inference. [Native build helper](../../tools/cargo/native.sh) · [Nx target defaults](../../nx.json) · [Executable consumer](../../fixtures/node-binding-reference/probe.mjs)                                                  |

To compare that collision on the explicit checkout and a candidate checkout with dependencies installed, run the following in each:

```sh
yarn nx show project rust-modeling-metamodel --json
NX_NO_CLOUD=true yarn nx run node-binding-reference:binding-check --skip-nx-cache
```

The resolved `cargo-build` command should be `sh tools/cargo/native.sh build modeling-metamodel dev`. Running the binding check should build core and metamodel in that order, stage `crates/modeling-metamodel/dist/native/dev/binding_probe`, and print `Native process and npm metadata both identify modeling-metamodel`. This is the observed explicit behavior and the proposed pass condition for the plugin collision.

The measured lane uses Nx 24.1.1, Yarn 4.18.1, Node 24.24.0 and Homebrew Rust/Cargo 1.100.1 on `aarch64-apple-darwin`, with Cargo edition 2024 and resolver 3. The #110 proofs cover local affected selection, restoration, parallel native profiles and graph-backed boundary checks. Plugins #695 also asks about check/lint/format targets and conditional Cargo edges. Those cases and any broader platform, feature or distributed-cache claims need candidate evidence. Plugins owns design and maintenance. Modeling #103 compares a separately released candidate with this explicit fallback before any adoption. [Toolchain pin](../../rust-toolchain.toml) · [Workspace versions](../../package.json) · [Verification results and limits](nx-cargo-verification.md) · [Adoption criteria](https://github.com/anarchitects/anarchitecture-modeling/issues/103)
