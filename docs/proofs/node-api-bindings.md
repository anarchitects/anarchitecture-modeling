# Node-API binding proof

The candidate adds synchronous `./native` entries to the two existing npm identities. Core loads its own addon independently. Metamodel uses its own addon linked against both Rust crates. The default ESM and declaration entries still resolve from the TypeScript package. Both opt-ins reuse their package's public declarations. [Binding contract](binding-proof-contract.md) · [Issue #150](https://github.com/anarchitects/anarchitecture-modeling/issues/150)

## Build and verify

With the workspace dependencies installed, run the following command on an agreed host with Rust/Cargo 1.100.1 and Node 24.24.0.

```sh
NX_NO_CLOUD=true yarn nx run node-binding-reference:node-addon-check --skip-nx-cache
```

Run `yarn nx run modeling-core-node:node-build` or `yarn nx run modeling-metamodel-node:node-build` to build one addon for the current host. Each target writes the binary, glue and receipt to its own directory under `dist/node-bindings/`. Both tasks run fresh because their receipts identify the source revision, runtime and toolchain. Cargo and Nx both record the core adapter’s dependency on semantic core and the metamodel adapter’s direct dependencies on both semantic libraries.

The fixture’s `build-node-addons` target schedules both private projects. With both owners registered, the fixture fallback builds neither addon. Consumer checks and package assembly use the same staged outputs.

To rebuild a single host addon, run `node bindings/node/build.mjs core` or `node bindings/node/build.mjs metamodel`. With no argument, the driver builds both. Each build selects the private Cargo package by name and records the digest of its workspace lockfile. The ESM loader selects the OS, CPU and, on Linux, the libc loaded in the running process. It reports the target and original error if a binary cannot load. Rust owns model decisions. The adapters preserve JavaScript property descriptors where required, opaque envelopes, caller byte views, reference prototypes and insertion order where it affects serialized bytes. [Core adapter](../../packages/modeling-core/bindings/napi/) · [Metamodel adapter](../../packages/modeling-metamodel/bindings/napi/) · [Shared Node driver and loader](../../bindings/node/) · [Portable projections](../../bindings/portable/)

Each `dist/node-bindings/modeling-*` directory contains the addon, ESM files and `build-<target>.json` with SHA-256 digests, the source-input fingerprint, toolchain, Node runtime, target and linker. The workspace consumer stages both candidates under their public names and verifies package metadata, runtime exports and TypeScript Node16/NodeNext resolution. A separate core-only process tests successful loading and default-root access with its addon missing. [Consumer checks](../../bindings/node/consumer-check.mjs)

## Local evidence

Apple Silicon macOS 27.2.1, SDK 27.2, Homebrew Rust/Cargo 1.100.1 and Node 24.24.0 (Node-API 10) executed both addons.

| Check                          | Result                                                                                                                             |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| Named exports and declarations | 13 core and 42 metamodel runtime exports matched. Both `./native` entries resolve the root declaration file.                       |
| Shared fixtures                | All 47 passed on the addons and both pinned TypeScript references. The deliberate wrong identity failed on all three.              |
| Package behavior               | 1,306 existing tests passed on the compiled addons and on each pinned TypeScript reference.                                        |
| Wider captured calls           | 1,796 calls matched each pinned reference using strict object-prototype, value and byte comparisons.                               |
| Stateful round trip            | Prepare, replay, encode, decode and compare matched both references, including retained key order and null-prototype dictionaries. |

The reference checker accepts a directory containing the two built reference packages, followed by optional JSONL call captures. Run it once for the source checkout at `e14145ff2dcf7401e88d723ecc30573dcd223e64` and once for the separately installed npm 0.0.4 pair. The shared corpus runner checks the source revision and registry lockfile integrity. [Reference checker](../../bindings/node/reference-check.mjs) · [Reference pins](../../fixtures/conformance/v1/manifest.json)

The local Darwin arm64 addon SHA-256 digests are `5a5d9f301c8e9056dbc78ffc27840f31c09539ca88978832f32668476bc365b3` for core and `6dc81c5659824872b12e021962ccca55ae039e334999f4a33de5373a38124476` for metamodel.

## Remaining platform and package evidence

The PR workflow runs native x64 jobs for Ubuntu 24.04 with glibc and Alpine 3.24.4 with musl. Each checks both addons and uploads the payloads and build metadata. These lanes await the approved push and PR. [Linux workflow](../../.github/workflows/node-bindings.yml)

The proof uses staged package directories. #152 owns the combined npm tarballs and clean compiler-free installs. The semantic crates gained helper behavior during #150. Stage fresh source archives and rerun their isolated consumer proof before associating those crates with these addons. The #148/#149 digests identify the earlier candidate revision. [Cargo candidate evidence](native-crate-candidates.md) · [Packaging #152](https://github.com/anarchitects/anarchitecture-modeling/issues/152)
