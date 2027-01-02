# Cargo workspace and Nx task ownership

The root Cargo workspace contains the two semantic libraries, the private Workbench authoring crate and six private Node and WASM adapters. The semantic libraries are the default members. All nine product crates resolve against the root `Cargo.lock`. The conformance application under `tools/conformance/rust/` has a separate workspace and lock. Each crate has an explicit Nx identity. The pinned `@anarchitects/nx-rust@0.0.7` plugin discovers only the product workspace. [ADR 0006](../adr/0006-capability-first-project-layout.md)

| Nx project                            | Dependency and evidence                                                                                                                                                                                                                                                                                  |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `modeling-core-rust`                  | Owns the `anarchitects-modeling-core` crate at `packages/modeling-core/rust`. A compile-fail doctest exercises the absence of the metamodel crate from its dependency closure.                                                                                                                           |
| `modeling-metamodel-rust`             | Its Cargo manifest at `packages/modeling-metamodel/rust/Cargo.toml` pins the Core crate by version and relative path. Nx infers its edge to `modeling-core-rust` from Cargo. A doctest links both libraries.                                                                                             |
| `modeling-workbench-rust`             | [Native Workbench](../../packages/modeling-workbench/rust/README.md) depends only on the two semantic crates. Its inferred `test` runs fresh in affected CI. It has no release mapping.                                                                                                                  |
| `modeling-workbench`                  | [Workbench rehearsal](../../packages/modeling-workbench/README.md) assembles the private Node and WASM producers, then checks the npm and Rust archives in clean consumers.                                                                                                                              |
| `node-binding-reference`              | A Node process runs the metamodel's compiled `binding_probe` example and checks its reported crate name against the public npm metadata. Nx records the executable dependency explicitly and infers the TypeScript package edge from the metadata import. The fixture also schedules the Node producers. |
| `modeling-core`, `modeling-metamodel` | Existing TypeScript projects retain their public `@anarchitects/*` entries, inward dependency and independent Nx Release configuration.                                                                                                                                                                  |

Core, Metamodel and Workbench each own their private `-node` and `-wasm` projects. The two core adapters depend on Rust core. The two metamodel adapters depend on both semantic crates. Workbench adapters depend on all three Rust libraries. Cargo supplies these edges and the dependencies between Rust libraries. Change the manifests and lockfile together. Keep the explicit fixture and npm distribution edges because Cargo cannot see those consumers.

## Direct native build and test

Use Rust and Cargo **1.100.1** with the host standard library and native linker. Rustup reads the [toolchain pin](../../rust-toolchain.toml). With a standalone installation, check both versions explicitly. The workspace uses the 2024 edition and resolver 3. Track the root `Cargo.lock`. When a manifest dependency changes, regenerate the lockfile with Cargo and review the diff together. A clean checkout needs the registry data for the shared lock. Once fetched, the default build and tests run offline and select only the two semantic libraries. Core has no dependencies and metamodel depends only on core. Binding builds select an adapter and its host target explicitly.

```sh
cargo fetch --locked
cargo metadata --frozen --format-version 1
cargo build --frozen
cargo test --frozen
```

The shared lock retains the exact napi-rs and wasm-bindgen pins. Eight transitive crates had different versions in the Node and WASM locks. The shared resolution uses the existing WASM versions for those crates, including `serde_json 1.0.157`. All 49 registry package versions and checksums appeared in at least one previous product lock. The conformance harness keeps its own versions.

The explicit Nx tests use an isolated Cargo home with access to the prepared registry index. The independent consumer proof starts with empty Cargo homes and installs only from staged semantic archives. [Native consumer procedure](native-crate-candidates.md)

## Nx tasks and artifacts

Run `cargo fetch --locked` before the first graph query, including for TypeScript tasks. Discovery runs offline with all features. Install Clippy and rustfmt for Rust 1.100.1 to run the three uncached quality targets on all nine crates.

```sh
yarn nx show projects --json
yarn nx graph --file=tmp/cargo-graph.json
node tools/ci/check-project-graph.mjs tmp/cargo-graph.json
yarn nx run-many -t cargo-check cargo-lint cargo-format
yarn nx run modeling-workbench-rust:test
# Use local execution on every host. The explicit test helper requires a POSIX shell.
NX_NO_CLOUD=true NX_DISABLE_REMOTE_CACHE=true NX_DAEMON=false \
  yarn nx run-many -t cargo-build cargo-build-release binding-check --exclude='method-pack-*'
NX_NO_CLOUD=true NX_DISABLE_REMOTE_CACHE=true NX_DAEMON=false yarn nx run-many -t cargo-test
NX_NO_CLOUD=true yarn nx run modeling-metamodel:package-check --skip-nx-cache
```

| Target                | Order                                              | Result                                                                                                                  |
| --------------------- | -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `cargo-build`         | Dependency builds first, using Cargo's dev profile | The owning crate's `dist/native/dev/` contains its library archive and, for metamodel, the executable example.          |
| `cargo-build-release` | Dependency release builds first                    | The same artifact names under `dist/native/release/`, compiled with the release profile.                                |
| `cargo-test`          | Dependency dev builds first                        | Cargo executes the tests in its test profile. Nx caches the successful task result. There are no restorable test files. |
| `binding-check`       | Requires `modeling-metamodel-rust:cargo-build`     | Runs the native executable and checks the npm package identity on every invocation.                                     |

### Native build and test ownership

The [nx-rust registration](../../nx.json) enables `stageBuilds.dev` and `stageBuilds.release` only for the two semantic members. Modeling selects the artifacts and directories. The plugin resolves the host and infers the same-profile dependency on core. Depend on the public `cargo-build` or `cargo-build-release` task. For each profile the plugin runs three steps.

1. The fresh `-check` task fingerprints the frozen Cargo dependency closure, sources, manifests, workspace configuration, toolchain, SDK, linker and selection.
2. Only `-compile` can restore compilation from the local Nx cache.
3. The public task verifies the current inputs and file digests, then stages the complete set. Reserve the sibling `-inputs` and `-compiled` directories for the plugin. The uncached Node consumer runs the staged dev executable.

The [portable native proof](nx-cargo-verification.md#portable-local-cache) checks the same registration on every runner. Leave `target` unset. macOS ARM64, Linux x64 glibc and Windows x64 MSVC can restore local compilations. Intel macOS, Linux ARM64 glibc, Linux x64 musl and Windows ARM64 MSVC build fresh automatically. Both profiles stage `libanarchitects_modeling_core.rlib` and `libanarchitects_modeling_metamodel.rlib` under their respective owners. The example is `binding_probe.exe` on Windows and `binding_probe` elsewhere.

Use a trusted checkout, a prepared Cargo registry and the three environment settings above, including on fresh hosts. Keep remote caching and distributed execution off. Use the native linker and SDK. Windows x64 needs the Visual Studio C++ Build Tools and Windows SDK with x64 libraries. In PowerShell, set `$env:NX_NO_CLOUD='true'`, `$env:NX_DISABLE_REMOTE_CACHE='true'` and `$env:NX_DAEMON='false'` before the build command. Keep user and ancestor Cargo configuration out of this build. Fix unexpected flags, compiler wrappers, target or profile overrides before retrying. The fresh fallback applies to host eligibility only. Invalid inputs and damaged artifacts still fail verification.

The plugin's inferred tests run fresh. The two explicit `cargo-test` targets retain cached results without file outputs. Their [test helper](../../tools/cargo/native.sh) verifies the repository toolchain pin, fingerprints the checkout, compiler, host, SDK and linker, and runs frozen tests with isolated Cargo state and a task-specific scratch directory. The metamodel test still waits for the public core dev build.

Private Node and WASM producers keep their host options, output directories, loaders and receipts. They run fresh, as do the reference probe and package checks. Keep these owners until an alternative reproduces their artifacts and independent consumer checks. Metamodel's `cargo-package-candidates` and `cargo-consumer-proof` exercise staged archives and isolated consumers. Cargo and npm retain independent release selection. Reassess release automation separately against [Plugins #696](https://github.com/anarchitects/anarchitecture-plugins/issues/696).

The [Node producer](../../bindings/node/build.mjs) uses the same stable macOS `@rpath/<addon>` install name as [Plugins #790](https://github.com/anarchitects/anarchitecture-plugins/issues/790). It owns platform-specific filenames, musl flags, loader and glue copies, and build receipts. [Plugins #791](https://github.com/anarchitects/anarchitecture-plugins/issues/791) supports a shared binding member. Modeling keeps separate semantic, Node-API and WASM members.

For [binding reuse](nx-cargo-verification.md#binding-reuse), Cargo checks the selected release product on every invocation. The private workspace package builds hash the runtime files and `runtime.json`. Release assembly still requires fresh `build-<platform>.json` and WASM `build.json` receipts. Keep each checkout's Cargo build directories local. To force a cold check, move both `dist/node-bindings/build` and `dist/wasm-bindings/build` outside the checkout while idle and run the builds with `--skip-nx-cache`. The Nx switch alone leaves Cargo's own artifacts available.

### Troubleshoot discovery

The product registration in [nx.json](../../nx.json) enables `isolateDiscovery: true` ([Plugins #792](https://github.com/anarchitects/anarchitecture-plugins/issues/792)). Only `cargo locate-project` and `cargo metadata` omit `RUSTFLAGS`, `CARGO_ENCODED_RUSTFLAGS`, `RUSTC_WRAPPER` and `RUSTC_WORKSPACE_WRAPPER`. Run Nx directly with your normal shell settings.

- If `yarn nx show projects --json` fails, check the pinned toolchain, Cargo configuration, manifests, lockfile and prepared registry. Discovery stays frozen and offline. Direct `cargo metadata --frozen --format-version 1 --all-features` inherits shell overrides and can therefore behave differently.
- If discovery succeeds but a quality check or binding build fails, check the flags and wrapper paths for that task. Those commands still inherit intentional settings. For a cached native build, remove the rejected override from the build environment. The explicit test helper isolates its own compiler settings.

See the [discovery regression checks](nx-cargo-verification.md#discovery-isolation) for reproduction and results.

## Rehearse migration and rollback

For the current pin, see [portable cache rollback](nx-cargo-verification.md#portable-local-cache). For the 0.0.6 migration, use the [native staging rollback procedure](nx-cargo-verification.md#native-build-staging). The commands below reproduce the original adoption only.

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

Plugins can use Modeling revision `6d3294166e3fefaed08419f66da5c2b2f1c94aab` as a consumer fixture. The root virtual workspace has two members under `crates/`. At that revision both Nx projects declare the same three target names and six commands in total. The metamodel project also repeats its Cargo path dependency as an Nx edge. Inference could supply the member roots, the local dependency and the standard targets where their behavior matches. Modeling owns the Rust-prefixed project identities, lifecycle and boundary tags, cross-language binding edge, and staged artifact contract. [Core project](../../packages/modeling-core/rust/project.json) · [Metamodel project](../../packages/modeling-metamodel/rust/project.json) · [Binding project](../../fixtures/node-binding-reference/project.json) · [Dated handoff on Plugins #695](https://github.com/anarchitects/anarchitecture-plugins/issues/695#issuecomment-7660597475)

| Candidate check                                                    | Expected result and source                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Discover members with the installed Cargo toolchain                | On a clean export of the Cargo files with an empty Cargo home, `cargo metadata --frozen --format-version 1` resolved both packages and the metamodel-to-core edge. Tracked file hashes stayed identical and no target directory appeared. Removing the lockfile in that copy made Cargo fail and left it absent. Plugins should surface the failed resolution with its cause and a user action. Discovery must avoid installs, builds, workspace writes and unexpected network access. [Cargo workspace](../../Cargo.toml) · [Plugin discovery requirements](https://github.com/anarchitects/anarchitecture-plugins/issues/695) |
| Infer the metamodel member in the mixed workspace                  | Resolve `crates/modeling-metamodel` to `rust-modeling-metamodel`, with an edge to `rust-modeling-core`. Keep the existing TypeScript project at `packages/modeling-metamodel` under its unprefixed name, and preserve the Node fixture's dependencies on both metamodel projects. [Cargo dependency](../../packages/modeling-metamodel/rust/Cargo.toml) · [TypeScript project](../../packages/modeling-metamodel/project.json)                                                                                                                                                                                                  |
| Infer `cargo-build` while the explicit metamodel target is present | Resolve one `rust-modeling-metamodel:cargo-build`. Keep its explicit command, dev output directory, dependency-first order and cache inputs. A generic library-only build would omit the staged example that the Node fixture executes. For ambiguous ownership between inference providers, report the project, target and competing providers so the user can rename or disable the conflicting inference. [Native build helper](../../tools/cargo/native.sh) · [Nx target defaults](../../nx.json) · [Executable consumer](../../fixtures/node-binding-reference/probe.mjs)                                                  |

To compare that collision on the explicit checkout and a candidate checkout with dependencies installed, run the following in each:

```sh
yarn nx show project rust-modeling-metamodel --json
NX_NO_CLOUD=true NX_DISABLE_REMOTE_CACHE=true NX_DAEMON=false \
  yarn nx run node-binding-reference:binding-check --skip-nx-cache
```

On the historical explicit checkout, the resolved `cargo-build` command should be `sh tools/cargo/native.sh build modeling-metamodel dev`. Running the binding check should build core and metamodel in that order, stage `crates/modeling-metamodel/dist/native/dev/binding_probe`, and print `Native process and npm metadata both identify modeling-metamodel`. This is the observed explicit behavior and the proposed pass condition for the plugin collision.

The measured lane uses Nx 24.1.1, Yarn 4.18.1, Node 24.24.0 and Homebrew Rust/Cargo 1.100.1 on `aarch64-apple-darwin`, with Cargo edition 2024 and resolver 3. The #110 proofs cover local affected selection, restoration, parallel native profiles and graph-backed boundary checks. Plugins #695 also asks about check/lint/format targets and conditional Cargo edges. Those cases and any broader platform, feature or distributed-cache claims need candidate evidence. Plugins owns design and maintenance. Modeling #103 compares a separately released candidate with this explicit fallback before any adoption. [Toolchain pin](../../rust-toolchain.toml) · [Workspace versions](../../package.json) · [Verification results and limits](nx-cargo-verification.md) · [Adoption criteria](https://github.com/anarchitects/anarchitecture-modeling/issues/103)
