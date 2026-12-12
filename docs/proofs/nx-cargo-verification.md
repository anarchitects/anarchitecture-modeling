# Verifying the explicit Nx/Cargo workspace

On 12 December 2026, the two Cargo crates and their Node consumer passed the graph, scheduling and local cache checks on macOS ARM64. The reference revision is `52b81910c33fc8a672e7ffe662694a715a733b3e`, after the #118 stack merged. The run used Homebrew Rust and Cargo 1.100.1, Node 24.24.0, Yarn 4.18.1 and Nx 24.1.1. The explicit project configuration is the baseline for evaluating a future inference plugin. [Workspace configuration](explicit-cargo-workspace.md) · [Verification issue #110](https://github.com/anarchitects/anarchitecture-modeling/issues/110) · [Plugin evaluation #103](https://github.com/anarchitects/anarchitecture-modeling/issues/103)

## Reproduce

From the repository root with its pinned Yarn and Rust toolchain available, run:

```sh
node tools/proofs/nx-cargo/workspace.mjs
CI=true NX_NO_CLOUD=true NX_DAEMON=false NX_ISOLATE_PLUGINS=false \
  node --test tools/ci/*.test.mjs tools/publishing/nx-publish.test.mjs

deps=$(mktemp -d)
npm install --prefix "$deps" --ignore-scripts --no-audit --no-fund --save-exact \
  nx@24.1.1 @nx/js@24.1.1 @nx/conformance@24.1.1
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

For #103, substitute the candidate inferred edges for the explicit Nx declarations and repeat the same graph and rule assertions. The fixture keeps the conformance dependency and rule in its own workspace.

## CI coverage

The merged PR and main runs passed the existing GitHub Actions workflow. The PR log recorded shared-read cache trust and the main log recorded shared-write. Main selected affected checks from `8c89319df3dfdfa851a74f39e5be833eff3b5442` to the reference revision. CI verified authentication configuration, the project graph, release policy, the standard affected targets, archives and a fresh npm consumer. The local probe also replayed the same main comparison through `tools/ci/validate.mjs` with shared cache disabled. [PR run](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/49028248697) · [Main run](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/49028532762) · [CI workflow](../../.github/workflows/ci.yml)

The hosted workflow uses one Ubuntu runner and selects `lint`, `test`, `build` and `typecheck`. The named Cargo targets, restoration experiments and conformance fixture ran locally. Rust remote-cache restoration, Linux native output compatibility and distributed task execution remain unverified. Revisit these when #103 or a CI change proposes enabling them.
