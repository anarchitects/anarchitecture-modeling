# Cargo workspace and Nx task ownership

The root Cargo workspace contains the two semantic libraries and four private Node and WASM adapters. The semantic libraries are the default members. All six product crates resolve against the root `Cargo.lock`. The conformance application under `tools/conformance/rust/` has a separate workspace and lock. Each crate has an explicit Nx identity. The pinned `@anarchitects/nx-rust@0.0.5` plugin discovers only the product workspace. [ADR 0006](../adr/0006-capability-first-project-layout.md)

| Nx project                            | Dependency and evidence                                                                                                                                                                                                                                                                                  |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `modeling-core-rust`                  | Owns the `anarchitects-modeling-core` crate at `packages/modeling-core/rust`. A compile-fail doctest exercises the absence of the metamodel crate from its dependency closure.                                                                                                                           |
| `modeling-metamodel-rust`             | Its Cargo manifest at `packages/modeling-metamodel/rust/Cargo.toml` inherits the core path from the root workspace dependencies. Nx infers its edge to `modeling-core-rust` from Cargo. A doctest links both libraries.                                                                                  |
| `node-binding-reference`              | A Node process runs the metamodel's compiled `binding_probe` example and checks its reported crate name against the public npm metadata. Nx records the executable dependency explicitly and infers the TypeScript package edge from the metadata import. The fixture also schedules the Node producers. |
| `modeling-core`, `modeling-metamodel` | Existing TypeScript projects retain their public `@anarchitects/*` entries, inward dependency and independent Nx Release configuration.                                                                                                                                                                  |

Each capability owns its private `-node` and `-wasm` projects. The two core adapters depend on Rust core. The two metamodel adapters depend on both semantic crates. These six dependencies and the semantic crate edge come from Cargo. Change the manifests and lockfile together. Keep the explicit fixture and npm distribution edges because Cargo cannot see those consumers.

## Direct native build and test

Use Rust and Cargo **1.100.1** with the host standard library and native linker. Rustup reads the [toolchain pin](../../rust-toolchain.toml). With a standalone installation, check both versions explicitly. The workspace uses the 2024 edition and resolver 3. Track the root `Cargo.lock`. When a manifest dependency changes, regenerate the lockfile with Cargo and review the diff together. A clean checkout needs the registry data for the shared lock. Once fetched, the default build and tests run offline and select only the two semantic libraries. Core has no dependencies and metamodel depends only on core. Binding builds select an adapter and its host target explicitly.

```sh
cargo fetch --locked
cargo metadata --frozen --format-version 1
cargo build --frozen
cargo test --frozen
```

The shared lock retains the exact napi-rs and wasm-bindgen pins. Eight transitive crates had different versions in the Node and WASM locks. The shared resolution uses the existing WASM versions for those crates, including `serde_json 1.0.157`. All 49 registry package versions and checksums appeared in at least one previous product lock. The conformance harness keeps its own versions.

The native tasks use an isolated Cargo home with access to the prepared registry index. The independent consumer proof starts with empty Cargo homes and installs only from staged semantic archives. [Native consumer procedure](native-crate-candidates.md)

## Nx tasks and artifacts

Run `cargo fetch --locked` before the first graph query, including for TypeScript tasks. Discovery runs offline with all features. Install Clippy and rustfmt for Rust 1.100.1 to run the three uncached quality targets on all six crates.

```sh
yarn nx show projects --json
yarn nx graph --file=tmp/cargo-graph.json
node tools/ci/check-project-graph.mjs tmp/cargo-graph.json
yarn nx run-many -t cargo-check cargo-lint cargo-format
NX_NO_CLOUD=true yarn nx run-many -t cargo-build cargo-build-release cargo-test binding-check --exclude='method-pack-*' --skip-nx-cache
NX_NO_CLOUD=true yarn nx run modeling-metamodel:package-check --skip-nx-cache
```

| Target                | Order                                              | Result                                                                                                                  |
| --------------------- | -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `cargo-build`         | Dependency builds first, using Cargo's dev profile | The owning crate's `dist/native/dev/` contains its library archive and, for metamodel, the executable example.          |
| `cargo-build-release` | Dependency release builds first                    | The same artifact names under `dist/native/release/`, compiled with the release profile.                                |
| `cargo-test`          | Dependency dev builds first                        | Cargo executes the tests in its test profile. Nx caches the successful task result. There are no restorable test files. |
| `binding-check`       | Requires `modeling-metamodel-rust:cargo-build`     | Runs the native executable and checks the npm package identity on every invocation.                                     |

Cargo recompiles path dependencies in each task's own build directory. Nx ordering expresses producer and consumer relationships. The only configured target triple is the compiler's native host. The helper supplies it explicitly and keeps Cargo scratch state under `tmp/cargo/<crate>/<host>/<profile>/<action>/<task-hash>/`. Nx restores only the declared final build outputs. Dev and release have separate destinations. Direct Cargo commands use Cargo's own target directory.

The [Nx inputs](../../nx.json) cover the project and its dependencies, the workspace and crate manifests, lockfile, toolchain pin, tracked Cargo configuration, task helper and Nx configuration. The [helper](../../tools/cargo/native.sh) fingerprints the checkout path, selected compiler and Cargo versions, host, sysroot, compiler driver and linker. On macOS it includes the active SDK path and version. The checkout path matters because debug information can contain it. Each invocation uses a fresh Cargo home and a controlled environment with an explicit compiler path and toolchain. Caller flags, profile overrides, wrappers, registry configuration and target-directory overrides are excluded from these cacheable native tasks. Direct Cargo remains available for experiments outside these settings.

### Why builds and tests stay explicit

The plugin’s ordinary builds discard their scratch outputs and its tests run fresh. In [nx.json](../../nx.json), `targetNames` disables `build`, `buildRelease` and `test` for all six crates. The three cache defaults apply only to the semantic pair. Revisit [Plugins #741](https://github.com/anarchitects/anarchitecture-plugins/issues/741#issuecomment-8166430265) when a published runner can isolate build state, fingerprint the SDK, cache native tests and restore both profiles including `binding_probe`. Repeat the parallel and restoration checks before removing the helper.

Private Node and WASM producers keep their host options, output directories, loaders and receipts. They run fresh, as do the reference probe and package checks. Keep these owners until an alternative reproduces their artifacts and independent consumer checks. Metamodel's `cargo-package-candidates` and `cargo-consumer-proof` exercise staged archives and isolated consumers. Cargo and npm retain independent release selection. Reassess release automation separately against [Plugins #696](https://github.com/anarchitects/anarchitecture-plugins/issues/696).

[Plugins #790](https://github.com/anarchitects/anarchitecture-plugins/issues/790) gives the plugin's macOS Node-API producer a stable `@rpath/<addon>` install name. Our [Node producer](../../bindings/node/build.mjs) still owns platform-specific filenames, musl flags, loader and glue copies, and build receipts. Switching producers would require preserving that contract. [Plugins #791](https://github.com/anarchitects/anarchitecture-plugins/issues/791) supports a shared binding member. Modeling keeps separate semantic, Node-API and WASM members.

### Troubleshoot discovery

The product registration in [nx.json](../../nx.json) enables `isolateDiscovery: true` ([Plugins #792](https://github.com/anarchitects/anarchitecture-plugins/issues/792)). Only `cargo locate-project` and `cargo metadata` omit `RUSTFLAGS`, `CARGO_ENCODED_RUSTFLAGS`, `RUSTC_WRAPPER` and `RUSTC_WORKSPACE_WRAPPER`. Run Nx directly with your normal shell settings.

- If `yarn nx show projects --json` fails, check the pinned toolchain, Cargo configuration, manifests, lockfile and prepared registry. Discovery stays frozen and offline. Direct `cargo metadata --frozen --format-version 1 --all-features` inherits shell overrides and can therefore behave differently.
- If discovery succeeds but a quality check or binding build fails, check the flags and wrapper paths for that task. Those commands still inherit intentional settings. The cacheable semantic builds and tests use the separate controlled environment in `native.sh`.

See the [discovery regression checks](nx-cargo-verification.md#discovery-isolation) for reproduction and results.

## Rehearse migration and rollback

The historical [#301 rehearsal](nx-cargo-verification.md#migration-and-rollback) pins `@anarchitects/nx-rust@0.0.4`, Nx and Devkit 24.1.1, Yarn 4.18.1, Node 24.24.0 and Rust/Cargo 1.100.1. Use a full clone with release tags, a consistent compiler and SDK, and the prepared Cargo registry. Run from the repository root.

```sh
cargo fetch --locked
node tools/proofs/nx-cargo/rollback.mjs
```

The script creates a disposable clone, prints its evidence directory and runs the following sequence there. It leaves the calling checkout alone.

1. Start at the last explicit tree `57bdbdc`. Apply the reviewed diff to `5913117`. The script requires a clean checkout at the exact source revision and runs `git apply --check --index` before applying either direction. A repeat at the destination does nothing.
2. Apply the reverse diff to restore the five project declarations, the original Cargo defaults, root dependencies, lockfile, workflows and checks. This removes plugin registration. Verify the complete tree against `57bdbdc` and run `yarn install --immutable`. Verify that the plugin is absent.
3. Reapply the forward diff and reinstall from the immutable lockfile. Each state gets a fresh Nx cache, a graph comparison, native builds and tests, an output deletion and restoration check, and a fresh Node probe.

For a later rollback, port the reviewed changes onto a branch from the current revision. Preserve unrelated work and the independent SDK fix (`ead8dbb`). The historical patches cover the whole stack and are specific to those two revisions. Repeat the [workspace and consumer checks](nx-cargo-verification.md#workspace-integration) against the intended configuration.

## Original explicit verification

On macOS ARM64, Cargo metadata resolved exactly two unpublished workspace members and one path edge. Direct build and test passed with Node and Nx absent from the execution path. The resolved Nx graph contained five projects. Both native profiles built, both boundary doctests passed, and the Node fixture executed the staged dev binary. The existing uncached package check verified both npm archives, their public ESM entries and declarations, and all five shipped consumer examples.

For pinned affected comparisons, cache restoration, concurrent builds, boundary-rule outcomes and CI coverage, see the [Nx/Cargo verification evidence](nx-cargo-verification.md).

## Requirements handed to Plugins on 12 December 2026

Plugins can use Modeling revision `6d3294166e3fefaed08419f66da5c2b2f1c94aab` as a consumer fixture. The root virtual workspace has two members under `crates/`. Today both Nx projects declare the same three target names and six commands in total. The metamodel project also repeats its Cargo path dependency as an Nx edge. Inference could supply the member roots, the local dependency and the standard targets where their behavior matches. Modeling owns the Rust-prefixed project identities, lifecycle and boundary tags, cross-language binding edge, and staged artifact contract. [Core project](../../packages/modeling-core/rust/project.json) · [Metamodel project](../../packages/modeling-metamodel/rust/project.json) · [Binding project](../../fixtures/node-binding-reference/project.json) · [Dated handoff on Plugins #695](https://github.com/anarchitects/anarchitecture-plugins/issues/695#issuecomment-7660597475)

| Candidate check                                                    | Expected result and source                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Discover members with the installed Cargo toolchain                | On a clean export of the Cargo files with an empty Cargo home, `cargo metadata --frozen --format-version 1` resolved both packages and the metamodel-to-core edge. Tracked file hashes stayed identical and no target directory appeared. Removing the lockfile in that copy made Cargo fail and left it absent. Plugins should surface the failed resolution with its cause and a user action. Discovery must avoid installs, builds, workspace writes and unexpected network access. [Cargo workspace](../../Cargo.toml) · [Plugin discovery requirements](https://github.com/anarchitects/anarchitecture-plugins/issues/695) |
| Infer the metamodel member in the mixed workspace                  | Resolve `crates/modeling-metamodel` to `rust-modeling-metamodel`, with an edge to `rust-modeling-core`. Keep the existing TypeScript project at `packages/modeling-metamodel` under its unprefixed name, and preserve the Node fixture's dependencies on both metamodel projects. [Cargo dependency](../../packages/modeling-metamodel/rust/Cargo.toml) · [TypeScript project](../../packages/modeling-metamodel/project.json)                                                                                                                                                                                                  |
| Infer `cargo-build` while the explicit metamodel target is present | Resolve one `rust-modeling-metamodel:cargo-build`. Keep its explicit command, dev output directory, dependency-first order and cache inputs. A generic library-only build would omit the staged example that the Node fixture executes. For ambiguous ownership between inference providers, report the project, target and competing providers so the user can rename or disable the conflicting inference. [Native build helper](../../tools/cargo/native.sh) · [Nx target defaults](../../nx.json) · [Executable consumer](../../fixtures/node-binding-reference/probe.mjs)                                                  |

To compare that collision on the explicit checkout and a candidate checkout with dependencies installed, run the following in each:

```sh
yarn nx show project rust-modeling-metamodel --json
NX_NO_CLOUD=true yarn nx run node-binding-reference:binding-check --skip-nx-cache
```

The resolved `cargo-build` command should be `sh tools/cargo/native.sh build modeling-metamodel dev`. Running the binding check should build core and metamodel in that order, stage `crates/modeling-metamodel/dist/native/dev/binding_probe`, and print `Native process and npm metadata both identify modeling-metamodel`. This is the observed explicit behavior and the proposed pass condition for the plugin collision.

The measured lane uses Nx 24.1.1, Yarn 4.18.1, Node 24.24.0 and Homebrew Rust/Cargo 1.100.1 on `aarch64-apple-darwin`, with Cargo edition 2024 and resolver 3. The #110 proofs cover local affected selection, restoration, parallel native profiles and graph-backed boundary checks. Plugins #695 also asks about check/lint/format targets and conditional Cargo edges. Those cases and any broader platform, feature or distributed-cache claims need candidate evidence. Plugins owns design and maintenance. Modeling #103 compares a separately released candidate with this explicit fallback before any adoption. [Toolchain pin](../../rust-toolchain.toml) · [Workspace versions](../../package.json) · [Verification results and limits](nx-cargo-verification.md) · [Adoption criteria](https://github.com/anarchitects/anarchitecture-modeling/issues/103)
