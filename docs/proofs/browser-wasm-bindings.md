# Browser WASM binding proof

The staged `@anarchitects/modeling-core/wasm` and `@anarchitects/modeling-metamodel/wasm` entries expose the full API of their respective npm roots plus `init(): Promise<void>`. Importing an entry exposes constants immediately. Await its initializer before calling a modeling function. Concurrent initializers share a promise, a successful initialization is reusable, and a failed fetch or instantiation can be retried. The metamodel binary includes its Rust core dependency. Applications that also use the public core entry initialize it separately. [Binding contract](binding-proof-contract.md)

```js
import { init, createModelId } from '@anarchitects/modeling-core/wasm';

await init();
const id = createModelId('example');
```

Both private crates live in the capability directories under `packages/modeling-{core,metamodel}/bindings/wasm`. The two semantic crates own the operations. Node and WASM share their JavaScript value projections and Rust wire conversions. The WASM adapters handle browser loading, exact UTF-16 identity conversion and byte transfer. The private adapters use the root product workspace and lock. Each browser build selects its own crate and the wasm32 target. [Product workspace](explicit-cargo-workspace.md)

## Build and verification

Use Cargo and rustc 1.100.1, the corresponding standard library for `wasm32-unknown-unknown`, and wasm-bindgen-cli 0.2.130. The commands below run from the repository root. Set `RUSTC` and `WASM_BINDGEN` to explicit executable paths when using an isolated toolchain. The local proof used Homebrew Cargo and the upstream rustc/target pair for WebAssembly. The installed Homebrew rustc had only the Darwin target library.

```sh
yarn nx run modeling-metamodel:wasm-browser-check
node bindings/node/behavior-check.mjs --wasm
```

To build one module, run `yarn nx run modeling-core:wasm-build` or `yarn nx run modeling-metamodel:wasm-build`. Both npm projects expose their build target in `project.json`. The project-specific defaults in `nx.json` select its producer and output directory. Under #179 each private project can take over its module by changing its npm target to delegate to it. Each npm candidate tracks its adapter sources by workspace path so edits still select the archive when the adapter becomes a nested Nx project.

The Nx target builds both modules, stages both package entries, checks declarations under TypeScript NodeNext and Bundler resolution, and opens a temporary loopback HTTP page in Safari. The page returns the result to the test process. For the pinned-source and registry checks, pass the corresponding prepared reference directory and optional JSONL captures to the same browser runner. The runner verifies the reference pin using the conformance harness. [Reference preparation](typescript-conformance-reference.md)

```sh
node bindings/wasm/browser-check.mjs --reference source --root "$source_checkout"
node bindings/wasm/browser-check.mjs --reference registry --root "$registry_install"
```

## Results on Apple Silicon

Safari 27.2 on macOS 27.2.1 loaded both staged entries and their precompiled modules over HTTP. The suite compared all 13 core and 42 metamodel runtime exports with each TypeScript reference. All 47 shared fixture cases and 1,796 recorded calls per reference matched, including diagnostics, retry receipts, bytes and result prototypes. The references were source revision `e14145ff2dcf7401e88d723ecc30573dcd223e64` and the installed npm 0.0.4 pair. In a separate Vitest run, all 1,306 existing behavioral specifications passed through the compiled WASM entries.

The browser proof forces an HTTP 503 and an invalid WASM response before loading metamodel successfully on the third request. Core loads once. Synchronous calls before initialization throw. Both codecs retain the caller’s original byte view on success and refusal, respect offsets, and check the configured byte limit before copying a source into WASM. Encoding returns JavaScript-owned arrays. Their contents survive a later encode, actual module memory growth, and an attempted growth beyond the wasm32 address space. The shared history and deletion-review projections also handle the smaller wasm32 index range.

## Packaging handoff

The per-capability directories `dist/wasm-bindings/modeling-core` and `dist/wasm-bindings/modeling-metamodel` each contain the matched module, ESM glue, public entry and declaration. Each `build.json` records SHA-256 digests of the source inputs and every output, semantic owner, target, tool versions, flags and destination. The staged package manifest resolves `./wasm` to `./wasm/index.mjs` and `./wasm/index.d.ts`. The declaration re-exports the existing root’s types and declares the initializer.

| Capability | WASM SHA-256                                                       | Generated ESM glue SHA-256                                         |
| ---------- | ------------------------------------------------------------------ | ------------------------------------------------------------------ |
| Core       | `c219a7b58dd2cece268865980596738d15d28f4262f6603892a4651cff6d5d7b` | `e95eff9a5b88b6396c294fe9ac63bc6f471e992992cbb91dc720c8291ade641d` |
| Metamodel  | `64bdfdaf7e8a04fb5ec18e7b66c382d34c8d76d5fbeef577623e5614075dc769` | `a504d178526b69f0db430c18392033fe21b345b3a9a2d9aedb733d965a464425` |

The [installed npm candidate proof](npm-binding-candidates.md) combines each browser payload with the Node binaries and TypeScript root in its existing npm tarball. #153 covers the final packed consumer matrix. [Packaging issue](https://github.com/anarchitects/anarchitecture-modeling/issues/152) · [Consumer matrix](https://github.com/anarchitects/anarchitecture-modeling/issues/153)
