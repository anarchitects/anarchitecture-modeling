# ADR 0006 — Capability-first project layout

**Status** — Accepted by Johan Vrolix on 14 December 2026 under #177, together with the migration map. This records the Cargo membership, Nx ownership and review sequence for the capability roots Johan endorsed on 13 December. [Parent decision and endorsement](https://github.com/anarchitects/anarchitecture-modeling/issues/160) · [Decision authority](../../OWNERSHIP.md)

## Why move

A change to the metamodel can currently touch its npm project, a semantic crate under `crates/`, a Node adapter under `bindings/node/` and a WASM adapter already inside the npm root. Three product workspaces resolve these six Rust crates. The npm packages already have stable names, consumers and release histories. Grouping source by capability gives a maintainer one place to find each implementation and its adapters. It also makes file ownership, dependency resolution and the contents of a published archive three questions that the build must answer explicitly. [ADR 0005](0005-portable-rust-modeling-boundaries.md) · [Binding proof contract](../proofs/binding-proof-contract.md)

## Decision

1. Keep `packages/modeling-core/` and `packages/modeling-metamodel/` as the npm and Nx roots. Place each semantic crate in `rust/`, its Node-API crate in `bindings/napi/` and its browser crate in `bindings/wasm/`. Keep the TypeScript implementation in `src/`. Each public npm archive continues to ship its own prebuilt bindings.
2. Use one root Cargo manifest and lock for the six product members. Set `default-members` to the two semantic crates. Ordinary root builds and tests then select the native libraries. Binding jobs explicitly select their package, target and features. Keep the standalone test application at `tools/conformance/rust/` with its own workspace and lock. Its independent dependency resolution exercises the consumer boundary.
3. Give each private binding crate an explicit Nx project named after its Cargo package. Keep the four existing capability project names and the reference fixture name. The owning npm project assembles its root JS, declarations and binding payloads. Cargo owns compilation and dependency resolution. Use the existing explicit Nx/Cargo integration throughout the migration.
4. Keep cross-host projections under `bindings/portable/` and common host loaders, transport and build drivers under `bindings/node/` and `bindings/wasm/`. Node, WASM and the conformance harness compile or stage the same source. They must declare the files they actually consume as inputs. This avoids copying projections between adapters or importing them from a semantic crate. The migration map assigns ownership and lists the relevant cross-capability reads.
5. Keep metamodel’s dependency on core. Semantic core has no library dependencies at this baseline. Semantic metamodel’s only library dependency is core. Host libraries may appear in the product workspace lock. Check the resolved dependency closure and independently packaged crate manifests to prove native consumer independence. A locked checkout build can require a populated Cargo registry cache even when only default members are selected. Preserve a clean offline consumer proof from the two staged archives.

## Amendment accepted 15 December 2026

Before the first Cargo release, Johan approved renaming the semantic Nx projects from `rust-modeling-core` and `rust-modeling-metamodel` to `modeling-core-rust` and `modeling-metamodel-rust`. This amends the name-retention part of decision 3. Each capability now groups its npm root and its `-rust`, `-node` and `-wasm` projects by name. Cargo package names remain `modeling-core` and `modeling-metamodel`. Future semantic release tags use the new Nx project names. Historical commit scopes and evidence use the names in effect at their recorded revisions.

## Alternatives considered

| Alternative                                                        | Trade-off                                                                                                                                                                        |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Keep the current three product workspaces                          | Keeps the native workspace lock small and avoids path churn. Retains three dependency inventories and splits each capability’s product sources across multiple roots.            |
| Introduce an `npm/` subdirectory or a public package for each host | Makes the distribution boundary visible in the tree. Changes established package roots or creates additional identities and release coordination for the same public capability. |
| Put the conformance application in the product workspace           | Simplifies top-level Cargo discovery. It would resolve a proof consumer against the product lock and mix fixture-only tooling with product members.                              |
| Duplicate shared projections inside each private crate             | Makes each adapter easier to browse in isolation. Fixes such as the ordered checkpoint change would need coordinated copies across hosts and test tooling.                       |

## Consequences and authority

The public npm names, export paths, metadata and version histories continue under their existing owners. Default imports use TypeScript. `./native` is synchronous and `./wasm` uses explicit asynchronous `init()` followed by synchronous calls. Ordered Rust data and the JavaScript entries retain their exact-byte contracts. Typed Rust encoders retain deterministic bytes with equivalent recovery. Archimatrix stays on its approved `0.0.3` pair. [#174 owner disposition](https://github.com/anarchitects/anarchitecture-modeling/issues/174) · [Archimatrix handoff](../proofs/archimatrix-consumer-transition.md)

Johan decides the repository layout and accepts the post-move evidence. A proposed change to ecosystem ownership or SDLC policy goes to PWG. A consumer cutover goes to the affected consumer owner. Plugin adoption, release versions, registry publication and TypeScript retirement have separate decisions. The reviewed implementation sequence starts with nested project ownership in #178. [Migration map and rollback](../proofs/capability-first-migration.md) · [Optional plugin adoption](https://github.com/anarchitects/anarchitecture-modeling/issues/103)
