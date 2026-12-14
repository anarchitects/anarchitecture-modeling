# Installed npm binding candidates

Issue #152 assembles two unpublished archives. Each existing npm package supplies its TypeScript root, a Node-API 10 entry at `./native`, and a browser entry at `./wasm`. The latter exports asynchronous `init()` followed by synchronous operations. Both archives use the source manifest version. The packed metamodel depends on that exact core version. The capability roots, package metadata, license, root exports and declarations come from the existing npm staging path. [Binding contract](binding-proof-contract.md) · [Node producers](node-api-bindings.md) · [Browser producers](browser-wasm-bindings.md)

## Local review pair

| Package                            | Version | Packed files | Packed bytes | SHA-256                                                            |
| ---------------------------------- | ------- | -----------: | -----------: | ------------------------------------------------------------------ |
| `@anarchitects/modeling-core`      | 0.0.4   |           56 |    1,487,885 | `4927a6881ad1e5bd6417a8ea6f22f66302fce76f08f14e91fa4ffdc27d4e70ae` |
| `@anarchitects/modeling-metamodel` | 0.0.4   |          135 |    5,509,289 | `66ae9477fa7c108eecacc40db69f7c62d0e4eced3bd5a9a454aaf867923ea6a4` |

The local review used the merged source at `5b689e585762f457e1791f5dc8b7391480c1517f`. The two Linux producers ran on the identical tree at `6f2396c7e9c9366d5ee91f60a3c3bcd4683c7401`. Each assembly receipt contains the archive inventory, SHA-256, npm integrity, producer manifests, compiler versions, linker or WASM tool identity, and payload digests. Two independent staging directories produced identical bytes for each archive. [Linux producer run](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/49156583278)

The Apple Silicon consumer installed these exact bytes with npm 11.21.3 and Node 24.24.0 on macOS 27.2.1. It exercised core alone, installed metamodel alongside core, then repeated the probe after an offline `npm ci`. The checks resolved the installed TypeScript and native entries, confirmed that the process loaded the selected addon, rejected deep imports and an unsupported architecture, and typechecked the public entries using Node16, NodeNext and Bundler resolution. Safari 27.2 ran 47 fixture cases from the installed packages over loopback HTTP, including a failed asset fetch and initialization retry. The [installed parity and rollback record](installed-binding-parity.md) covers the comparative matrix in [#153](https://github.com/anarchitects/anarchitecture-modeling/issues/153).

## Reproduce the historical local assembly

Run the commands below at the pinned source revision `5b689e585762f457e1791f5dc8b7391480c1517f`. Current builds fetch the shared product lock with `cargo fetch --locked`.

Use the Node and browser toolchains in the linked producer records, Python 3.11 or newer, and the locked Cargo registry archives. Set `RUSTC` and `WASM_BINDGEN` when the target-enabled compiler or CLI is installed outside PATH. The assembler reads the official Rust library notices from the compiler sysroot. `RUST_LIBRARY_DOCS` can select an extracted copy of those same pinned notices.

```sh
gh run download 49156583278 --pattern 'node-addons-*-x64' --dir dist/binding-inputs
mkdir -p dist/binding-inputs/support
npm pack --ignore-scripts --pack-destination dist/binding-inputs/support tslib@2.9.1 typescript@6.0.3
cargo fetch --locked --manifest-path bindings/node/Cargo.toml
cargo fetch --locked --manifest-path bindings/wasm/Cargo.toml
MODELING_SOURCE_REVISION=5b689e585762f457e1791f5dc8b7391480c1517f node bindings/node/build.mjs
node tools/binding-candidates/graph-check.mjs
yarn nx run modeling-metamodel:binding-install-check
```

Local assembly checks the retained manifests and binaries against the fingerprints in `tools/binding-candidates/inputs.json`. It admits the reviewed runtime and declarations, one loader and three native binaries per capability, the matched WASM and glue, and the distribution documentation and notices. A Cargo archive must match its lockfile checksum before its notices are used. The pinned Rust library copyright inventory and referenced license texts travel in each package. The napi-rs crates that omit their MIT text use the upstream license retained beside the assembler. [Upstream MIT license](https://github.com/napi-rs/napi-rs/blob/7c3a64925749715400e29d51c36395a9d4ed3783/LICENSE)

The resolved Nx task graph orders each archive after its TypeScript and WASM builds. Native addon inputs come from the three prerequisite platform builds. The graph check compares Cargo and Nx semantic edges, rejects reverse dependencies, and checks affected archive selection for changes to each semantic crate, individual adapters and shared tooling. An edit confined to one package's browser adapter selects only that archive. The two targets have separate output directories and verify external artifact contents on every execution.

## Verify the CI-built pair on all three lanes

The PR workflow builds native x64 addons on Ubuntu 24.04 (glibc 2.39) and Alpine 3.24.4 (musl 1.2.6). An arm64 macOS builder adds the Darwin and WASM payloads and uploads one artifact named `npm-binding-candidates`. Both Linux consumer jobs download it, install offline, and retain the SHA-256 of both tarballs. In each consumer the temporary application is outside the checkout, the npm cache starts empty, install scripts are disabled, and only Node is on PATH. The TypeScript checker runs from its own tooling directory.

After the workflow succeeds, Johan or the implementing agent reruns the Apple Silicon and Safari checks using the same workflow run and the PR checkout. Set `run_id` to that successful run and use a fresh destination. The source revision and archive digests in all three receipts must match.

```sh
pair_dir=$(mktemp -d)
gh run download "$run_id" --name npm-binding-candidates --dir "$pair_dir/pair"
gh run download "$run_id" --name npm-binding-receipt-linux-x64-gnu --dir "$pair_dir/receipts"
gh run download "$run_id" --name npm-binding-receipt-linux-x64-musl --dir "$pair_dir/receipts"
MODELING_SOURCE_REVISION=$(git rev-parse HEAD) node tools/binding-candidates/consumer.mjs \
  --pair "$pair_dir/pair" --lane darwin-arm64 --safari --report "$pair_dir/receipts/darwin-arm64.json"
jq -se 'length == 3 and (map(.lane) | sort == ["darwin-arm64","linux-x64-gnu","linux-x64-musl"]) and (map([.assembly,.nativeRun,.source,.archives]) | unique | length == 1)' "$pair_dir"/receipts/*.json
```

Retain the Apple receipt with the workflow run ID and both Linux receipts for review. The hosted macOS job builds artifacts. The Safari receipt comes from the agreed macOS 27.2.1 machine. Production version selection, publication and consumer adoption are separate decisions.
