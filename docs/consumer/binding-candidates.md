# Installing the reviewed Modeling Foundation candidates

The verified set comes from source `3b2482280f0a7bb0caeb313f438b9a85c1e60fbd`. It includes two Rust source archives and two npm tarballs. Each npm tarball provides the existing TypeScript root, a Node-API entry and a browser WASM entry. For byte-exact offline recovery of external-reference checkpoints, use the TypeScript roots and retain the original input bytes. Both opt-ins failed that public example on Apple Silicon. [Per-example results](../proofs/binding-public-examples.json) · [Readiness and owner decisions](../proofs/binding-readiness.md)

| Artifact                                   | Candidate version | SHA-256                                                            |
| ------------------------------------------ | ----------------- | ------------------------------------------------------------------ |
| `modeling-core` crate                      | `0.0.0`           | `75bd710bb5edfbd6af6a56c25724c20422d8ff7140994db00273a7e0ea0ae574` |
| `modeling-metamodel` crate                 | `0.0.0`           | `52eb720d4e5f222a3aa6925757bd87e8933e0b3575e3cf8134cd73b63c204bd0` |
| `@anarchitects/modeling-core` tarball      | `0.0.4`           | `c04129bab01c07f38ddb0fbc4cb72d003d168438c1945d798e8f668a5cc652e9` |
| `@anarchitects/modeling-metamodel` tarball | `0.0.4`           | `48be29b7eed42c8d76044d29189522dabcfe32fe93d5dd4a7d38bf0809a909a5` |

The public npm pair also carries version `0.0.4` and contains different bytes. To try the bindings, use the CI tarballs and verify both hashes above. Keep the candidate archives with their lockfile and receipts. [Get the npm pair and stage the corresponding local Cargo registry](../proofs/corrected-binding-parity.md#reproduce-the-comparison) · [Published and candidate identities](../proofs/binding-release-rehearsal.md)

## Node.js

In a fresh app outside the repository, set `PAIR` to the absolute path of the downloaded `npm-binding-candidates` directory. Put the pinned `tslib-2.9.1.tgz` in `SUPPORT` using the [support archive instructions](../proofs/npm-binding-candidates.md). A core-only app can omit the metamodel tarball.

```sh
npm init -y
npm install --offline --ignore-scripts --no-audit --no-fund \
  "$SUPPORT/tslib-2.9.1.tgz" \
  "$PAIR/modeling-core/anarchitects-modeling-core-0.0.4.tgz" \
  "$PAIR/modeling-metamodel/anarchitects-modeling-metamodel-0.0.4.tgz"
```

With the default package roots, use the existing named exports. The metadata subpaths identify the installed packages. Use the archive hashes to distinguish builds that share a version.

```js
import { createModelId } from '@anarchitects/modeling-core';
import { packReference } from '@anarchitects/modeling-metamodel';
import core from '@anarchitects/modeling-core/package.json' with { type: 'json' };
import meta from '@anarchitects/modeling-metamodel/package.json' with { type: 'json' };

console.log(core.version, meta.version, createModelId('001')); // 0.0.4 0.0.4 001
console.log(
  packReference({ id: 'catalog', version: '1', contractVersion: '1' }).id,
);
```

To select Node-API, use the sibling entries. Both imports and modeling calls are synchronous in use after ESM loading.

```js
import { createModelId } from '@anarchitects/modeling-core/native';
import { packReference } from '@anarchitects/modeling-metamodel/native';

console.log(createModelId('001'));
console.log(
  packReference({ id: 'catalog', version: '1', contractVersion: '1' }).id,
);
```

The exact pair passed compiler-free, install-script-disabled Node 24.24.0 / Node-API 10 installation and locked reinstall on macOS 27.2.1 arm64, Ubuntu 24.04 x64 glibc 2.39 and Alpine 3.24.4 x64 musl 1.2.6. An unsupported target rejects the native import. Select the root explicitly when that is the supported route for the application. An Electron native VSIX still needs its own packaging and installed-addon proof. [Node and browser case ledger](../proofs/corrected-binding-parity-ledger.json) · [Archimatrix result](../proofs/archimatrix-consumer-transition.md)

## Browser WASM

Install the same npm tarballs. Serve each package’s complete `wasm/` directory, keeping the generated modules and `backend_bg.wasm` together. Serve JavaScript as module JavaScript and the binary as `application/wasm`. Configure your browser import map or bundler to resolve each public `/wasm` specifier to its installed `wasm/index.mjs`. For example, if you copied the directories to `/assets/core/` and `/assets/metamodel/`:

```html
<script type="importmap">
  {
    "imports": {
      "@anarchitects/modeling-core/wasm": "/assets/core/index.mjs",
      "@anarchitects/modeling-metamodel/wasm": "/assets/metamodel/index.mjs"
    }
  }
</script>
```

```js
import * as core from '@anarchitects/modeling-core/wasm';
import * as meta from '@anarchitects/modeling-metamodel/wasm';

await Promise.all([core.init(), meta.init()]);
console.log(core.createModelId('001'));
console.log(
  meta.packReference({ id: 'catalog', version: '1', contractVersion: '1' }).id,
);
```

Safari 27.2 on macOS 27.2.1 arm64 loaded both installed entries over HTTP. Await each entry you call. Concurrent initializers share the pending load. If fetching or compiling fails, surface the error, restore the matching assets and call `init()` again. The verified calls are synchronous after initialization. For rollback, restore the previous complete asset set and reload the app. [Safari initialization, failure and retry checks](../proofs/browser-wasm-bindings.md) · [Exact pair and platform records](../proofs/corrected-binding-parity.md)

## Native Rust

Use the complete reviewed local Cargo registry directory, including its index, on Apple Silicon macOS. Configure `.cargo/config.toml` as in the [standalone Cargo install](../proofs/native-crate-candidates.md#resolve-from-an-external-cargo-project), pointing `local-registry` at that absolute directory. Both libraries use Rust 2024. The verified build used Homebrew rustc and Cargo 1.100.1, the native linker and macOS SDK 27.2.

```toml
[dependencies]
modeling-core = { version = "=0.0.0", registry = "candidate" }
modeling-metamodel = { version = "=0.0.0", registry = "candidate" }
```

```rust
use modeling_core::ElementId;
use modeling_metamodel::PackReference;

fn main() {
    let id = ElementId::new("001").unwrap();
    let pack = PackReference {
        id: "catalog".into(),
        version: "1".into(),
        contract_version: "1".into(),
    };
    assert_eq!(id.as_str(), "001");
    assert_eq!(pack.id, "catalog");
}
```

Run `cargo generate-lockfile --offline` once and `cargo run --frozen` from the external project. Core can be installed alone. Metamodel requires the exact core archive in its lock. Keep the source archives, registry and consumer lock together to reproduce or restore that installation. Native consumers build with Cargo without Node, npm or Nx. Ordered-data encoders have byte-parity evidence for the recorded strict and authoring fixtures. The public typed encoders guarantee deterministic bytes and equivalent recovery for those fixtures. The host owns validation, receipt handling and durable writes. [Native install and locked reinstall](../proofs/corrected-binding-parity.md) · [Public API and recovery contracts](../proofs/native-parity-handoff.md)
