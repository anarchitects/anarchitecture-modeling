## 0.1.1 (2026-12-19)

### 🚀 Features

- ship Node addons for Linux ARM64 glibc and Intel macOS ([#264](https://github.com/anarchitects/anarchitecture-modeling/pull/264))

### 🩹 Fixes

- repair migration links in both packaged Rust guides ([#256](https://github.com/anarchitects/anarchitecture-modeling/pull/256))

### 📖 Documentation

- plan the branded Cargo migration and verify public package guides ([#241](https://github.com/anarchitects/anarchitecture-modeling/pull/241))

### 🏡 Chore

- prepare branded Cargo versions for the Node platform release ([#266](https://github.com/anarchitects/anarchitecture-modeling/pull/266))

### ❤️ Thank You

- Johan Vrolix @vrxj81

## 0.1.0 (2026-12-15)

### Breaking changes

The existing package root now uses Rust. On Node 24, it loads the prebuilt Node-API addon synchronously on Apple Silicon macOS and Linux x64 (glibc or musl). In browsers, serve the WASM assets and await `init()` before calling modeling operations. Unsupported Node hosts and missing addons fail at import. The package name, named modeling exports and TypeScript declarations are preserved. [Migration and rollback](https://github.com/anarchitects/anarchitecture-modeling/blob/5b59037ee0e00fe98e6f144dda63f7b49859053a/docs/consumer/migration.md#upgrading-from-the-typescript-roots) · [Root-entry change](https://github.com/anarchitects/anarchitecture-modeling/pull/224)

### 🚀 Features

- package and verify installed npm binding candidates ([#166](https://github.com/anarchitects/anarchitecture-modeling/pull/166))
- add opt-in browser WASM bindings for core and metamodel ([#165](https://github.com/anarchitects/anarchitecture-modeling/pull/165))

### 💅 Refactors

- retire the duplicate TypeScript modeling runtime ([#227](https://github.com/anarchitects/anarchitecture-modeling/pull/227))

### 📦 Build

- **modeling-core:** track candidate inputs through the Node adapter project ([#210](https://github.com/anarchitects/anarchitecture-modeling/pull/210))
- prepare npm WASM targets for private project ownership ([#192](https://github.com/anarchitects/anarchitecture-modeling/pull/192))
- consolidate the product Cargo workspace ([#188](https://github.com/anarchitects/anarchitecture-modeling/pull/188))

### 🏡 Chore

- rename the semantic Nx project to `modeling-core-rust` ([#218](https://github.com/anarchitects/anarchitecture-modeling/pull/218))

### init

- **modeling-core-node:** move the Node adapter under its capability root ([#212](https://github.com/anarchitects/anarchitecture-modeling/pull/212))
- **modeling-core-rust:** move the semantic crate under its capability root ([#200](https://github.com/anarchitects/anarchitecture-modeling/pull/200))
- **modeling-core-wasm:** resolve semantic build inputs from project roots ([#196](https://github.com/anarchitects/anarchitecture-modeling/pull/196))
- **modeling-core-wasm:** give the core browser module its own Nx project ([#193](https://github.com/anarchitects/anarchitecture-modeling/pull/193))

### ❤️ Thank You

- Johan Vrolix @vrxj81

## 0.0.4 (2026-12-05)

This was a version bump only for modeling-core to align it with other projects, there were no code changes.

## 0.0.3 (2026-11-27)

### 🚀 Features

- **modeling-metamodel:** support bounded incremental authoring ([#89](https://github.com/anarchitects/anarchitecture-modeling/pull/89))

### ✅ Tests

- prove published conceptual and logical model contracts ([#87](https://github.com/anarchitects/anarchitecture-modeling/pull/87))

### ❤️ Thank You

- Johan Vrolix @vrxj81

## 0.0.2 (2026-11-26)

### 📦 Build

- align source versions with Nx Release ([#85](https://github.com/anarchitects/anarchitecture-modeling/pull/85))

### 🏡 Chore

- reconcile first public release evidence and lifecycles ([#73](https://github.com/anarchitects/anarchitecture-modeling/pull/73))

### ❤️ Thank You

- Johan Vrolix @vrxj81
