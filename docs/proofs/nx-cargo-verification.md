# Verifying the Nx/Cargo workspace

For the current pin, see [portable local cache](#portable-local-cache). The [workspace integration](#workspace-integration) records #300. The [published nx-rust comparison](#published-nx-rust-comparison) checks graph and boundary parity for #103. The [capability-first replay](#capability-first-replay) records the results after the project moves. The original #110 measurements follow.

On 12 December 2026, the two Cargo crates and their Node consumer passed the graph, scheduling and local cache checks on macOS ARM64. The reference revision is `52b81910c33fc8a672e7ffe662694a715a733b3e`, after the #118 stack merged. The run used Homebrew Rust and Cargo 1.100.1, Node 24.24.0, Yarn 4.18.1 and Nx 24.1.1. The explicit project configuration is the baseline for evaluating a future inference plugin. [Workspace configuration](explicit-cargo-workspace.md) · [Verification issue #110](https://github.com/anarchitects/anarchitecture-modeling/issues/110) · [Plugin evaluation #103](https://github.com/anarchitects/anarchitecture-modeling/issues/103)

## Binding reuse

[Modeling #260](https://github.com/anarchitects/anarchitecture-modeling/issues/260)
builds on [the affected-input comparison](nx-cache-inputs.md) at `c84307e`.
The four private binding tasks still execute every time. Each asks Cargo
for one release cdylib matching the manifest, target and output path.
Cargo reports whether it compiled or reused that product. Each task clears
its own previous stage, rebuilds the glue and writes a new receipt.
WASM always runs the pinned generator. No Cargo scratch directory, receipt
or release operation has been added to the Nx cache.

The two cacheable workspace package builds consume `runtime.json` and the
actual addon and glue bytes. Metamodel also hashes the core package outputs.
The inventory contains only the filename and digests needed to assemble the
runtime. The full Node receipt still records the source revision, tools,
platform and source fingerprint. Fresh checks verify the package against
that receipt and the source glue. Candidate assembly still requires all
host receipts and the WASM input and artifact digests.

### Local comparison

On Apple Silicon with SDK 27.2, Node 24.24.0, Rust/Cargo 1.100.1,
`wasm32-unknown-unknown`, wasm-bindgen 0.2.130, Nx 24.2.1 and Yarn 4.19.0,
changing only `MODELING_SOURCE_REVISION` previously rebuilt both packages.
Only the two receipts among 72 files changed. With Cargo warm, the same
four-task comparison went from 0/2 package hits in 742 ms to 2/2 in 610 ms.
These are individual local observations. Hosted speedup remains unmeasured.

From the repository root with those tools available, run the disposable
[replay](../../tools/proofs/nx-cargo/binding-reuse.mjs). It copies tracked
files from the working tree and installs locked dependencies. It uses
synthetic revisions and a private Nx cache with remote access disabled.

```sh
cargo fetch --locked
node tools/proofs/nx-cargo/binding-reuse.mjs
```

| Trial                                                           | Cargo products reused | Nx package hits | Nx duration |
| --------------------------------------------------------------- | --------------------: | --------------: | ----------: |
| Empty Cargo build directories and Nx cache                      |                   0/4 |             0/2 |      29.1 s |
| Warm                                                            |                   4/4 |             2/2 |      736 ms |
| Deleted all six stage and package directories, changed revision |                   4/4 |             2/2 |      882 ms |
| Metamodel JavaScript projection changed                         |                   4/4 |             1/2 |      794 ms |
| Core identity diagnostic changed                                |                   0/4 |             0/2 |      18.2 s |

After deletion, 94 file hashes matched. The two fresh Node receipts recorded
the new revision. Both Node and WASM passed all 47 cases on Node, with the
WASM file responses supplied by the existing behavior setup. This leaves
Safari and the other native hosts to the binding workflow. Invalid compiler
flags failed both producers without leaving a stale stage. Separate probes
rejected a missing linker, missing SDK and incorrect wasm-bindgen CLI.

**Native isolation.** A warm Cargo build had reused a macOS 13.0 binary
with a receipt reporting 11.0. The Node scratch path now separates toolchain,
target, profile, Node ABI, linker, compiler overrides, flags, libc or Apple
SDK and deployment settings. Cargo still resolves the locked dependency
graph and source changes. The test read the Mach-O minimum OS at 11.0,
13.0 and 11.0 again and recovered the original digest. Both addons used
`@rpath/<addon>` and had matching hashes in two checkout paths. Keep
independent builds on clean runners. These checks do not qualify arbitrary
wrappers, modified tools at the same path or cross-host replay.

### Plugin comparison and rollback

In an isolated checkout, nx-rust 0.0.7 with `nodeApi.native.localCache`,
reviewed locked dependencies and explicit shared Rust files restored both
addon compilations. The checks, semantic prerequisites and staging took
25.1 s cold and 3.7 s warm or after deletion. Both restored hashes matched
and the addons passed the 47 cases. The existing warm Node producer pair
took 219 ms including receipts. Both plugin binding registrations also
introduced npm-to-adapter project edges outside the accepted graph.

The WASM local cache check rejected the workspace's `build.incremental = false`.
Its generation fingerprint also lacks a shared-input option for
`bindings/wasm/transport.rs` and `bindings/portable/**/*.rs` outside the crate
trees. Revisit with Plugins when both inputs are supported. Keep the Cargo
configuration and graph policy intact.

To roll back, restore the binding drivers, workspace packaging helpers and
both project input declarations together. Start with clean generated outputs
and a new local Nx cache. Run the four private producers, graph checks and
workspace package checks. The old package builds consume full receipts.

## Portable local cache

[0.0.7](https://github.com/anarchitects/anarchitecture-plugins/releases/tag/nx-rust%400.0.7) extends the [0.0.6 staging setup](#native-build-staging) at Modeling `f258d1c`. The installed files matched the npm archive with SHA-256 `0558612a5df13fb586c59aae88da2ecd4ac6b13c582fda89dafa034259712882`. [Plugins #804](https://github.com/anarchitects/anarchitecture-plugins/pull/804) covers the packed plugin. Modeling uses its own [native matrix](../../.github/workflows/node-bindings.yml) with Nx 24.2.1, Yarn 4.19.0, Node 24.24.0 and Rust/Cargo 1.100.1.

From a committed checkout with Corepack and the [native tools](explicit-cargo-workspace.md#native-build-and-test-ownership) available, run the focused replay.

```sh
cargo fetch --locked
node tools/proofs/nx-cargo/workspace.mjs --native
```

The proof installs HEAD in a disposable clone with an empty local cache. It checks the Rust host against the four inferred compilation plans. A cold run executes 13 tasks. On macOS ARM64, Linux x64 glibc and Windows x64 MSVC, four compilations must hit the local cache both warm and after deleting all staged and intermediate files. All six SHA-256 digests must match the cold build. Linux ARM64 glibc exercises the fresh fallback with all 13 tasks executing every time. Each runner checks dev/release separation, executes both staged probes and runs the Node consumer fresh.

Changing core source and then changing the toolchain file independently must rerun both profiles for both crates. The toolchain edit preserves the installed compiler version. Reverting the inputs must recover the original artifacts on qualified hosts. A foreign target must fail even with a warm cache. Each runner owns its cache. No artifacts or cache entries move between hosts.

Use `node tools/proofs/nx-cargo/workspace.mjs "$(git rev-parse HEAD)"` for the wider POSIX replay including the two explicit tests, discovery isolation, affected selection and compiler failure. The no-argument command below retains the #110 baseline.

**Rollback.** In a disposable macOS ARM64 checkout, compare the upgrade with `f258d1c` using the [native task commands](explicit-cargo-workspace.md#nx-tasks-and-artifacts). Use a separate local cache and clean output trees for each revision. Restore the matching manifest and lockfile together and run `yarn install --immutable` after switching. The older pin only qualifies macOS ARM64. Reapply the upgrade and repeat the focused replay. The original #300 and #301 fixtures retain their historical pins.

## Native build staging

On 29 December 2026, Modeling upgraded from `bda0a5b` (0.0.5) to [nx-rust 0.0.6](https://github.com/anarchitects/anarchitecture-plugins/releases/tag/nx-rust%400.0.6). The installed files matched the npm archive with SHA-256 `831bfd82e66fc4e299821db9e21e4555e268e16f14ef5a3505b0ff682081a559`. [Plugins #798](https://github.com/anarchitects/anarchitecture-plugins/pull/798) added selection and staging. [Plugins #799](https://github.com/anarchitects/anarchitecture-plugins/pull/799) verified local caching. This replay used the Modeling toolchain on macOS ARM64 with Rust/Cargo 1.100.1, Nx/Devkit 24.2.1, Yarn 4.19.0 and Node 24.24.0.

Run the [workspace integration commands](#workspace-integration) from the committed revision. The [workspace proof](../../tools/proofs/nx-cargo/workspace.mjs) disables Nx Cloud, remote cache and the daemon in a disposable clone. Each semantic crate builds in both profiles. The metamodel input check waits for the matching public core build. The metamodel test waits for core dev, and the fresh Node consumer waits for metamodel dev.

| Native task group               | Cold    | Warm and after deleting both output trees and Cargo scratch |
| ------------------------------- | ------- | ----------------------------------------------------------- |
| Input checks and public staging | 8 fresh | 8 fresh                                                     |
| Compilation                     | 4 fresh | 4 local hits                                                |
| Explicit Cargo tests            | 2 fresh | 2 local hits                                                |
| Node reference consumer         | 1 fresh | 1 fresh                                                     |

Dev and release compilation overlapped. All six restored files matched their cold SHA-256 digests and the restored dev probe executed. Editing core source, default features, workspace profile, lockfile, toolchain file or Cargo config invalidated both dev compilations. A metamodel-only manifest or probe edit now rebuilds only metamodel. Restoring the probe recovered both cache hits and the original executable. Invalid compiler flags, target and profile overrides failed admission. A caller target directory stayed unused. An intentional core compiler error stopped the public build, metamodel and consumer.

The 11 projects and 12 edges, including seven Cargo edges, were unchanged. All 19 archive selections and 18 quality tasks passed with the existing Clippy warning in `sessions.rs`. Conformance accepted the allowed edge and rejected the reverse edge. The omitted edge failed graph comparison. No shared cache or distributed execution was exercised.

**Rollback.** In a disposable clone, switch from the migration revision to `bda0a5b` and back. Between revisions move aside both semantic `dist/native` trees (including the plugin's intermediate directories) and `tmp/cargo`. Run `yarn install --immutable`, use an empty local Nx cache and repeat the [native task command](explicit-cargo-workspace.md#nx-tasks-and-artifacts) at each revision. The observed task counts were 15, 7 and 15. All three builds produced the same six public paths, passed 66 Rust tests including doctests and ran the reference consumer successfully. Reapplying 0.0.6 reproduced the migrated graph. For a later rollback, revert only the migration, preserving unrelated changes. Removing only `localCache` keeps staging and runs it fresh.

## Discovery isolation

On 29 December 2026, the [0.0.5 archive](https://github.com/anarchitects/anarchitecture-plugins/releases/tag/nx-rust%400.0.5) from Plugins `fa33dd106a9aae2e929b42d1430c1313aa1aaf58` matched SHA-256 `3719dc2ea0ea44aed79e108f75e94faaa85f5c1b8ad4e2840ec8c299960c96d4`. The installed files matched the extracted npm archive. This check builds on [#301](#migration-and-rollback). The immediate comparison used Modeling `1df03f2` with 0.0.4, which already includes the dimensional Method Pack.

On macOS ARM64 with the #301 toolchain, enabling `isolateDiscovery` on the existing registration resolved [Plugins #792](https://github.com/anarchitects/anarchitecture-plugins/issues/792).

- **Discovery.** Each cold graph matched the clean graph with one override at a time. The cases used invalid plain and encoded Rust flags and nonexistent compiler and workspace wrappers. Removing the option in a disposable checkout reproduced all four metadata failures. The upgrade preserved 11 projects, 12 edges (seven from Cargo) and 98 target definitions.
- **Execution.** A workspace wrapper observed the requested `RUSTFLAGS` on the core Node-API compilation. A compiler wrapper observed `CARGO_ENCODED_RUSTFLAGS` on the inferred core check. The cacheable native probe still rebuilt with an invalid ambient flag. Six artifacts restored byte for byte and the consumer ran fresh.
- **Selection and boundaries.** All 19 archive selections passed. Core source, metamodel probe and root README edits selected 11, six and zero projects respectively. The 18 fresh quality checks passed with the existing Clippy warning in `sessions.rs`. Conformance accepted the allowed edge and reported one violation for the reverse edge. The omitted edge failed graph comparison before enforcement.
- **Binding ownership.** `otool -D` on the explicit core addon showed a checkout-specific install name. [Plugins #790](https://github.com/anarchitects/anarchitecture-plugins/issues/790) applies to the plugin's native producer. There is no local install-name workaround to remove. A focused Modeling follow-up can test a stable install name across two checkout paths with the existing loader and receipts. The [0.0.6 migration](#native-build-staging) addresses [Plugins #741](https://github.com/anarchitects/anarchitecture-plugins/issues/741) for the semantic builds.

Run the [workspace integration checks](#workspace-integration) at the current commit. The inferred Conformance fixture reads the workspace dependency pins. For the current setup, use a temporary install.

```sh
deps=$(mktemp -d)
npm install --prefix "$deps" --ignore-scripts --no-audit --no-fund --save-exact \
  nx@24.2.1 @nx/devkit@24.2.1 @nx/js@24.2.1 @nx/conformance@24.2.1 @anarchitects/nx-rust@0.0.7
node tools/proofs/nx-cargo/conformance.mjs "$deps/node_modules" --nx-rust
```

## Reproduce

From the repository root with its pinned Yarn and Rust toolchain available, run:

```sh
node tools/proofs/nx-cargo/workspace.mjs
CI=true NX_NO_CLOUD=true NX_DAEMON=false NX_ISOLATE_PLUGINS=false \
  node --test tools/ci/*.test.mjs tools/publishing/nx-publish.test.mjs

deps=$(mktemp -d)
npm install --prefix "$deps" --ignore-scripts --no-audit --no-fund --save-exact \
  nx@24.2.1 @nx/js@24.2.1 @nx/conformance@24.2.1
node tools/proofs/nx-cargo/conformance.mjs "$deps/node_modules"
```

The first command creates a disposable clone, installs the workspace dependencies with the immutable Yarn lockfile, and prints its evidence directory. It saves the Cargo metadata, resolved Nx project and task graph, affected comparisons, Nx traces, artifact digests and CI validation log. Each invocation starts with an empty local Nx cache. Synthetic commits, source edits and output deletions take place in the clone. The optional argument to `workspace.mjs` is a full local commit SHA for comparison with the same expectations.

The separate npm install supplies the three pinned packages to a disposable two-crate workspace. The fixture prints its location and retains each case's Cargo metadata and Nx graph plus both conformance reports. Both scripts disable Nx Cloud. [Workspace probe](../../tools/proofs/nx-cargo/workspace.mjs) · [Conformance fixture](../../tools/proofs/nx-cargo/conformance.mjs)

## Graph and affected projects

Cargo metadata resolved two members with one path dependency, `rust-modeling-metamodel → rust-modeling-core` in Nx project names. The probe matches members to projects by manifest directory and compares both dependency lists. The Node fixture has an explicit edge to Rust metamodel and a static edge to TypeScript metamodel. Nx schedules metamodel's dev and release builds after the corresponding core build. Metamodel tests require core's dev build, and the Node binding check requires metamodel's dev build. All three core tasks can start independently.

Each row changes one file from the reference revision. The script creates the listed heads with fixed commit metadata and runs `yarn nx show projects --affected --base=<base> --head=<head> --json`.

| Changed file                                          | Synthetic head in clone                    | Selected projects                                                         |
| ----------------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------- |
| `crates/modeling-core/src/lib.rs`                     | `c81f6615bd336686750001a6e72a043835c1c96b` | `rust-modeling-core`, `rust-modeling-metamodel`, `node-binding-reference` |
| `crates/modeling-metamodel/examples/binding_probe.rs` | `f44d3fb6af5f3e8e402523133853bb59dbc9aff7` | `rust-modeling-metamodel`, `node-binding-reference`                       |
| `README.md`                                           | `2f53fd4e8a64c8768665404537260ad57b60c0aa` | None                                                                      |

## Cache, concurrency and fresh-state checks

The cold run executed seven tasks with `--parallel=6`. The Nx trace recorded overlapping dev and release builds on different workers. All three dev artifacts differed from their release counterparts. Warm and restore runs each recorded six local task hits and a fresh Node binding check. Four build tasks produce six files across two profiles. The other two cacheable tasks replay Cargo test results.

Before the restore run the probe deleted both crates' entire output trees and all Cargo scratch directories. All six output SHA-256 digests matched their cold values, Cargo scratch remained absent, and the Node check executed the restored dev binary. For example, the dev probe digest in this run was `847e7136f70ff047d2c1560c179694ecb36ff7a83e69ff4ca7012401c7ad30f4`. Compare digests within one checkout because the native fingerprint includes the checkout path.

| Controlled change                                                                                                     | Observed dev build result                                                                                                                                        |
| --------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Core Rust source                                                                                                      | Both crates rebuilt.                                                                                                                                             |
| Metamodel crate manifest                                                                                              | Metamodel rebuilt. Core hit cache.                                                                                                                               |
| Workspace dev profile, lockfile, toolchain pin file or tracked Cargo config, tested separately                        | Both crates rebuilt in every case. The toolchain file edit retained the installed compiler version.                                                              |
| Metamodel probe source with caller overrides for target triple, target directory, compiler flags and dev optimization | Core hit cache. Metamodel built and ran the changed probe. Its bytes changed, its output was `changed-probe`, and the caller's target directory remained absent. |
| Original probe source restored with the same overrides                                                                | Both dev builds hit cache. The restored executable printed `modeling-metamodel` and all six original digests matched again.                                      |

The supported target triple in this run was `aarch64-apple-darwin`. The helper selects the host explicitly. These experiments cover host-target isolation, both configured build profiles and Cargo's test action. Cross-compilation and switching compiler installations are outside the measured cases.

The resolved graph marks the registry contract, package, boundary and binding checks as uncached. The publication test also asserts that both packages' generated preflight, publish and verification targets disable caching. It exercises the controller against a disposable registry stub. [Publication test](../../tools/publishing/nx-publish.test.mjs)

## Project-boundary conformance

The two-crate fixture runs the workspace-local `@nx/conformance/enforce-project-boundaries` rule with Nx, `@nx/js` and `@nx/conformance` all at 24.1.1. The core tag allows dependencies only on core. The metamodel tag permits core. Each rule invocation first compares the complete local Cargo edge set with the Nx edges. [Nx 24.1 release](https://nx.dev/blog/nx-24-1-release) · [Nx conformance](https://nx.dev/docs/features/conformance)

| Cargo dependency        | Nx graph     | Observed result                                                                                                                           |
| ----------------------- | ------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `rust-meta → rust-core` | Edge present | Rule enforced, exit 0, zero violations.                                                                                                   |
| `rust-core → rust-meta` | Edge omitted | Graph assertion identified `rust-core` and stopped the case before conformance ran.                                                       |
| `rust-core → rust-meta` | Edge present | Rule enforced, exit 1, exactly one violation. The report identified source `rust-core`, tag `type:core` and forbidden target `rust-meta`. |

The fixture keeps the conformance dependency and rule in its own workspace. The `--nx-rust` mode substitutes inferred edges for the explicit declarations and repeats the same assertions.

## CI coverage

The merged PR and main runs passed the existing GitHub Actions workflow. The PR log recorded shared-read cache trust and the main log recorded shared-write. Main selected affected checks from `8c89319df3dfdfa851a74f39e5be833eff3b5442` to the reference revision. CI verified authentication configuration, the project graph, release policy, the standard affected targets, archives and a fresh npm consumer. The local probe also replayed the same main comparison through `tools/ci/validate.mjs` with shared cache disabled. [PR run](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/49028248697) · [Main run](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/49028532762) · [CI workflow](../../.github/workflows/ci.yml)

The hosted workflow uses one Ubuntu runner and selects `lint`, `test`, `build` and `typecheck`. The named Cargo targets, restoration experiments and conformance fixture ran locally. Rust remote-cache restoration, Linux native output compatibility and distributed task execution remain unverified. Revisit these when #103 or a CI change proposes enabling them.

## Capability-first replay

On 15 December 2026, #182 verified the merged #214 tree at `2eb8a484915f3ab396ed12ade4399fc2863201eb`. The migration reduced the product lockfiles from three to one and increased the Nx projects from five to nine. The separate conformance harness still owns its lock. Both npm archives retain their existing owners. [Pre-move inventory](capability-first-migration.md) · [Verification issue #182](https://github.com/anarchitects/anarchitecture-modeling/issues/182)

**Graph and build order.** Nx assigned all 180 tracked files under the nine project roots to their deepest matching root. Frozen Cargo metadata resolved six product members and seven local edges. Each core adapter uses Rust core. Each metamodel adapter uses both semantic crates. Rust metamodel depends on Rust core. The two semantic crates are the default members, and all four adapters are private. The #110 conformance fixture accepted the allowed edge, detected an omitted reverse edge before invoking the rule, and reported exactly one violation for the represented reverse edge.

| Product                    | Producer and order                                                                                                                                                    | Output location                                                                              |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Native libraries and probe | Core precedes metamodel within each profile. The reference check executes the dev probe.                                                                              | Each semantic project owns `dist/native/{dev,release}` under its root.                       |
| Node addons                | The compatibility target schedules the two private producers and the fixture fallback. CI collects Ubuntu and Alpine receipts before the macOS job builds its addons. | Each capability owns its directory under workspace `dist/node-bindings/`.                    |
| WASM and TypeScript        | Each npm project's WASM target delegates to its private producer. Its TypeScript build runs under the npm project.                                                    | Workspace `dist/wasm-bindings/<capability>` and the npm project's own `dist/`, respectively. |
| npm archives               | Each candidate waits for its TypeScript and WASM targets and consumes the prebuilt Node products. The hosted install jobs run after both archives are assembled.      | One writer per directory under workspace `dist/binding-candidates/`.                         |

**Affected selection.** The 19 archive checks include the original eight binding cases. An npm package README or a private adapter source selects only its owner's archive. Semantic core selects both archives, semantic metamodel selects metamodel alone, and shared loader, portable core, product lock or assembly changes select both. The independent harness lock and root README select neither. Selection of projects is broader than selection of archives. The native probe edit selects six projects, including core Node because the Node receipts fingerprint both semantic source trees. [Executable case list](../../tools/binding-candidates/graph-check.mjs)

**Cache and concurrency.** On Apple Silicon with Homebrew Rust/Cargo 1.100.1, the cold run executed all seven native and consumer tasks. The dev and release builds overlapped on separate workers. Both the warm run and a run after deleting all native outputs and Cargo scratch restored six tasks from local cache and ran the consumer check fresh. The six native artifacts matched their cold SHA-256 digests. The measured task spans were 5.887 s cold, 0.124 s warm and 0.129 s after deletion. These are single-run Nx trace spans.

Changing the core source, workspace profile, product lock, toolchain pin file or tracked Cargo config rebuilt both semantic crates in each case. The metamodel manifest now also rebuilds both because they share the product manifest input. A probe-only edit rebuilt metamodel and reused core. Restoring the probe recovered both cache hits and the original executable.

In a clean checkout the two Node and two WASM targets overlapped on four Nx workers for an 18.3 s run. Cargo serialized access to its shared scratch directories. All four producers completed, and all 29 binary and glue files matched the SHA-256 digests in their producer receipts. This run used the Rust 1.100.1 distribution with the Apple and wasm32 targets.

The four private binding builds, archive assembly, installed-consumer check and publication targets run fresh. The last hosted binding proof passed Ubuntu and Alpine production, macOS assembly and both Linux installed-consumer jobs on PR #214, whose Git tree matches the merged revision. The local release and CI policy suite passed 20 tests. Remote cache restoration and distributed execution need separate measurements if proposed under #103. The explicit roots, seven edges, output owners and affected cases provide a comparison for any future Plugins inference work. Rebuilding and verifying the exact post-move archive pair belongs to #183. [Hosted binding run](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/49526546437) · [Archive proof #183](https://github.com/anarchitects/anarchitecture-modeling/issues/183)

To repeat the relocated checks, run the following from the repository root, followed by the pinned conformance fixture in [Reproduce](#reproduce). The binding build requires the wasm32 target and wasm-bindgen CLI 0.2.130.

```sh
node tools/proofs/nx-cargo/workspace.mjs 2eb8a484915f3ab396ed12ade4399fc2863201eb
node tools/binding-candidates/graph-check.mjs
yarn nx run-many -t node-build wasm-build \
  -p modeling-core-node modeling-core-wasm modeling-metamodel-node modeling-metamodel-wasm --parallel=4
CI=true NX_NO_CLOUD=true NX_DAEMON=false NX_ISOLATE_PLUGINS=false \
  node --test tools/ci/*.test.mjs tools/publishing/nx-publish.test.mjs \
  tools/release/check-commits.test.mjs tools/release/policy.test.mjs
```

## Published nx-rust comparison

On 28 December 2026, [#299](https://github.com/anarchitects/anarchitecture-modeling/issues/299) compared Modeling `fd1c99e070a251e4cab91e2c6d22027605369b95` with [@anarchitects/nx-rust 0.0.4](https://github.com/anarchitects/anarchitecture-plugins/releases/tag/nx-rust%400.0.4) from Plugins `783f7f7d0b9e2341ba78eea96a4d99caadb46c4e`. **Graph-only inference passed. Default task inference failed.** At this revision the product workspace still used explicit configuration.

The npm archive includes the Apache-2.0 license and NOTICE. Its Nx and Devkit peer range is `>=24.1.0 <25`. The run used Nx, Devkit, JS and Conformance 24.1.1, Yarn 4.18.1, Node 24.24.0 and Homebrew Rust/Cargo 1.100.1 on macOS ARM64.

### Reproduce the comparison

For this historical 0.0.4 comparison, run the scripts from revision `5913117` so the Conformance fixture uses the matching pin. Provision the pinned tools and Cargo cache first. The [comparison script](../../tools/proofs/nx-cargo/compare-plugin.mjs) checks out the last explicit baseline at `57bdbdc583d9b271f511249770555aafac18faed` (#303) in a temporary clone, installs the baseline with the immutable lockfile and adds the exact plugin and Devkit in that clone only. It checks the archive against the release SHA-256 and compares the installed package files with the extracted archive before registration. The separate Conformance fixture installs from that same archive.

```sh
set -e
cargo fetch --locked
scratch=$(mktemp -d)
npm pack @anarchitects/nx-rust@0.0.4 --ignore-scripts \
  --registry=https://registry.npmjs.org --pack-destination "$scratch"
archive="$scratch/anarchitects-nx-rust-0.0.4.tgz"
node tools/proofs/nx-cargo/compare-plugin.mjs "$archive"
npm install --prefix "$scratch/deps" --ignore-scripts --no-audit --no-fund --save-exact \
  nx@24.1.1 @nx/devkit@24.1.1 @nx/js@24.1.1 @nx/conformance@24.1.1 "$archive"
node tools/proofs/nx-cargo/conformance.mjs "$scratch/deps/node_modules"
node tools/proofs/nx-cargo/conformance.mjs "$scratch/deps/node_modules" --nx-rust
```

The release SHA-256 was `b2d1588444d315e43dacc9dc802e05b4b2e7ea21705f80099e146ba6a2f41e9f`. Each script prints its temporary evidence directory. The comparison retains graphs, Cargo metadata, command traces, the default registration error and affected selections. After provisioning, the probes disable Nx Cloud, Yarn networking and automatic toolchain installation, set npm and Cargo offline, and allow only frozen `cargo locate-project` and `cargo metadata` through the Cargo wrapper. Discovery completed without building, installing or changing tracked files. These checks cover tool behavior without an OS-level network sandbox.

### Results and adoption boundary

The clone dropped seven manual dependencies from five Rust project files. It retained project identities, tags, explicit tasks and the distribution and fixture edges. The plugin reads the root Cargo workspace with all features. Disabling all six inferred target names (`build`, `buildRelease`, `test`, `check`, `lint`, `format`) produced these results.

| Check                 | Explicit and graph-only results                                                                                                                                                                                                            |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Project discovery     | The same 10 projects owned the same 199 tracked files under their roots. Plugin metadata identified the two semantic crates and four private adapters.                                                                                     |
| Dependencies          | All 12 project edges matched by source, target and type. Frozen Cargo metadata confirmed all seven Rust edges, including both semantic dependencies of each metamodel adapter.                                                             |
| Targets and selection | All 74 resolved target definitions and all 19 binding archive selections matched. The native builds, tests and binding checks scheduled the same 10 tasks in the same dependency order, including ER build, npm staging and binding check. |
| Conformance           | Both modes passed metamodel → core, rejected core → metamodel with exactly one boundary violation and detected the omitted reverse edge before invoking the rule.                                                                          |

With task inference enabled, workspace-wide `cargo-build` defaults assigned cache settings intended for native outputs to private bindings. The plugin rejected `modeling-core-node:cargo-build` because those outputs were unverified. Nx could still write a partial graph with exit code 0. The comparison requires `nx show projects --json` to succeed before accepting either graph and tests the specific binding cache rejection separately.

This initial comparison checked scheduling only. See [migration and rollback](#migration-and-rollback) for the merged configuration.

## Workspace integration

[#300](https://github.com/anarchitects/anarchitecture-modeling/issues/300) installs the same verified plugin as a development dependency. From a committed integration revision, run the following after [workspace setup](explicit-cargo-workspace.md). The native proof clones the specified revision, so uncommitted changes are excluded. Use the [current Conformance fixture](#discovery-isolation) for inferred edges.

```sh
export NX_DAEMON=false NX_NO_CLOUD=true
yarn nx show projects --json
yarn nx graph --file=tmp/cargo-graph.json
node tools/ci/check-project-graph.mjs tmp/cargo-graph.json
node tools/binding-candidates/graph-check.mjs
yarn nx run-many -t cargo-format cargo-check cargo-lint --parallel=3
node tools/proofs/nx-cargo/workspace.mjs "$(git rev-parse HEAD)"
```

Local results on macOS ARM64 with the #299 toolchain, compared with #303:

- **Graph and selection.** Removing seven manual edges from five declarations preserved all 12 project edges, 74 existing targets and 19 archive selections. The plugin added 18 uncached quality targets across the six crates. All passed. Clippy reported the same arithmetic warning from shared `sessions.rs` in the two metamodel adapters. The Method Pack test also selects semantic source edits. Its independent binding check is excluded from the seven-task native measurement.
- **Execution.** Dev and release builds overlapped. A deliberate core compilation error failed the producing task and skipped the metamodel build and reference consumer on both graphs. All four private Node and WASM builds succeeded in a four-worker run. Their outputs and the consumer probes remain uncached.
- **Cache.** Both configurations missed on a warm run when separate Apple SDK lookups disagreed. Reading the version from the selected SDK fixed the fingerprint. With that same correction on both sides, warm and clean restoration runs hit six tasks and ran the reference check fresh. All six restored file digests matched their own cold run. Core source, default feature selection, manifest, profile, lockfile, toolchain pin and Cargo configuration changes invalidated both builds. A probe-only edit rebuilt metamodel alone. A nonexistent target, alternate target directory, unusable linker and invalid profile override did not change native execution.
- **Historical discovery limit.** On 0.0.4 malformed compiler flags stopped discovery before the native helper ran. The [0.0.5 regression checks](#discovery-isolation) replace that expected failure. The [native build migration](#native-build-staging) supersedes explicit staging.
- **Consumers and release selection.** The Node addon suite, reproducible npm archives, independent consumer and strict Node16 and NodeNext type checks passed. Preview-only Nx Release reports for core, metamodel and ER matched the explicit baseline with no new versions. Cargo and npm release ownership is unchanged.

Nx Cloud was disabled for the comparison. No remote restoration, distributed execution, hosted Linux binding assembly or publication was exercised.

## Migration and rollback

On 29 December 2026, [#301](https://github.com/anarchitects/anarchitecture-modeling/issues/301) compared the last explicit revision `57bdbdc583d9b271f511249770555aafac18faed` with the [merged stack](https://github.com/anarchitects/anarchitecture-modeling/compare/57bdbdc...5913117) at `5913117aaafd3fe93fde625705a8c14f78fa43d6`. The [published plugin](#published-nx-rust-comparison) was rechecked against the npm archive SHA-256 `b2d1588444d315e43dacc9dc802e05b4b2e7ea21705f80099e146ba6a2f41e9f`.

| What Modeling maintains                 | Explicit           | Merged                                                                                           |
| --------------------------------------- | ------------------ | ------------------------------------------------------------------------------------------------ |
| Cargo dependencies repeated in Nx       | 7 edges in 5 files | 0. Cargo supplies all 7.                                                                         |
| Explicit targets on the 6 Rust projects | 12                 | 12. Six native tasks, four binding producers and two archive checks.                             |
| Shared Cargo defaults                   | 3                  | 3 with semantic project filters                                                                  |
| Inferred quality targets                | 0                  | 18 uncached checks. One registration scopes discovery and disables three other targets.          |
| Native helper                           | 86 lines           | 89 lines. Only the SDK fingerprint changed.                                                      |
| Dependency and CI setup                 | No plugin          | Two direct development pins, one new lockfile package and a locked Cargo fetch in four workflows |

Use `git diff --numstat 57bdbdc 5913117 -- nx.json package.json packages yarn.lock .github/workflows tools/cargo` to reproduce the count. Those 13 files gained 90 lines and lost 44. Tests and proofs in the stack added another 135 net lines. The recurring saving is that a Cargo dependency edit no longer needs a matching Nx declaration, and each product crate gets three checks without maintaining task definitions. The boundary rules still review permitted dependencies independently. The integration increases total configuration and requires a prepared Cargo registry even for TypeScript graph queries. See [current task ownership](explicit-cargo-workspace.md#native-build-and-test-ownership) for the changes since this rehearsal.

### Results on macOS ARM64

- The [rollback rehearsal](explicit-cargo-workspace.md#rehearse-migration-and-rollback) rejected a duplicate name, changed test options and a locally owned quality target before applying any patch. Each transition reproduced its destination tree. Repeating it left the checkout clean. Immutable installs removed and restored the plugin.
- Across all four states, the 10 projects, 12 edges, 74 existing targets and seven native and reference task prerequisites matched. Only the 18 quality targets were added. Each state restored six local cache entries, verified six staged files against its own cold build and ran the reference consumer fresh.
- In the evidence directory, `diff explicit-outputs.json rollback-outputs.json` and `diff migrated-outputs.json reapplied-outputs.json` both returned clean. Between configurations, all four library archives and the release executable matched byte for byte. The dev executable embeds a different task hash in its build path. Its disassembly (`otool -tv` excluding the filename) and reported crate identity matched.
- The merged workspace passed the invalidation, concurrency and failure checks above. Both Conformance modes accepted the allowed edge and rejected the forbidden one. All 18 quality tasks passed with the existing Clippy warning. The 19 affected selections, ownership of 199 files and independent packed npm consumer checks passed on the merged, rolled back and reapplied trees.
- A Rust-only export with no Node, Nx or installed JavaScript dependencies passed `cargo build --frozen` and `cargo test --frozen` (64 tests including doctests). The local run used an isolated Rust 1.100.1 installation and the same Command Line Tools SDK for both revisions.
- The historical commits produce different release previews. With HEAD held at `5913117`, both trees produced identical preview versions and changelogs. The merged history selects core 0.1.2 and metamodel 0.1.3 and leaves ER unchanged. These were dry runs only. During the staged reverse diff, Nx warned that the historical plugin dependency was absent from the explicit graph. The 19 selection checks above ran separately on clean trees.

**[Local acceptance for #103](https://github.com/anarchitects/anarchitecture-modeling/issues/103#issuecomment-8176180558).** Johan accepted discovery and quality checks at this pin and merged revision. At this revision Modeling retained the explicit task and release owners.
