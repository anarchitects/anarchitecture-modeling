# Installing the reviewed Modeling Foundation candidates

The post-move set comes from source `4f1de8444a1dd88329972cdcecfa66cc70607fb1`. It includes two Rust source archives and two combined npm tarballs. Each npm tarball provides the default TypeScript root, a Node-API entry and a browser WASM entry. All four opt-in hosts preserved the offline external-reference checkpoint and its swapped-order control. [Archive and host verification](../proofs/capability-first-migration.md#post-move-candidate-verification-183) · [Historical exclusion and correction](../proofs/binding-readiness.md)

| Artifact                                   | Candidate version | SHA-256                                                            |
| ------------------------------------------ | ----------------- | ------------------------------------------------------------------ |
| `modeling-core` crate                      | `0.0.0`           | `569cf81a6207caf634dba48a106cec66dd55a436dc441decaeda0b180a38d3c0` |
| `modeling-metamodel` crate                 | `0.0.0`           | `583f53ee57a547fd058804a7779a0de9cc4ecb62846103a5fb4bca53815c18c8` |
| `@anarchitects/modeling-core` tarball      | `0.0.4`           | `79aff0f0720cb6c29c119ae57d89d8f2a953f91d1de4e73de1fcdd15166c2faa` |
| `@anarchitects/modeling-metamodel` tarball | `0.0.4`           | `a18f406193d6d2d54b2f606afc518c2a8a56dc732a1031b85d6aea442e943e4b` |

The public npm pair also carries version `0.0.4` and contains different bytes. To try the bindings, use the CI tarballs and verify both hashes above. Keep the candidate archives with their lockfile and receipts. [Get the npm pair and stage the corresponding local Cargo registry](../proofs/capability-first-migration.md#replay-the-exact-comparison) · [Published and candidate identities](../proofs/binding-release-rehearsal.md)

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

The exact pair passed compiler-free, install-script-disabled Node 24.24.0 / Node-API 10 installation and locked reinstall on macOS 27.2.1 arm64, Ubuntu 24.04 x64 glibc 2.39 and Alpine 3.24.4 x64 musl 1.2.6. An unsupported target rejects the native import. Select the root explicitly when that is the supported route for the application. An Electron native VSIX still needs its own packaging and installed-addon proof. [Node and browser case ledger](../proofs/post-move-candidate-ledger.json) · [Archimatrix result](../proofs/archimatrix-consumer-transition.md)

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

Safari 27.2 on macOS 27.2.1 arm64 loaded both installed entries over HTTP. Await each entry you call. Concurrent initializers share the pending load. If fetching or compiling fails, surface the error, restore the matching assets and call `init()` again. The verified calls are synchronous after initialization. For rollback, restore the previous complete asset set and reload the app. [Safari initialization, failure and retry checks](../proofs/browser-wasm-bindings.md) · [Exact pair and platform records](../proofs/capability-first-migration.md#post-move-candidate-verification-183)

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

Run `cargo generate-lockfile --offline` once and `cargo run --frozen` from the external project. Core can be installed alone. Metamodel requires the exact core archive in its lock. Keep the source archives, registry and consumer lock together to reproduce or restore that installation. Native consumers build with Cargo without Node, npm or Nx. Ordered-data encoders have byte-parity evidence for the recorded strict and authoring fixtures. The public typed encoders guarantee deterministic bytes and equivalent recovery for those fixtures. The host owns validation, receipt handling and durable writes. [Native install and locked reinstall](../proofs/capability-first-migration.md#post-move-candidate-verification-183) · [Public API and recovery contracts](../proofs/native-parity-handoff.md)
