## 0.2.4 (2027-01-02)

### 🚀 Features

- **modeling-metamodel-rust:** validate fixed type pairs against ordered target groups ([#394](https://github.com/anarchitects/anarchitecture-modeling/pull/394))

### 🏡 Chore

- **modeling-metamodel-rust:** prepare Metamodel 0.1.4 for crates.io ([0fac6b7](https://github.com/anarchitects/anarchitecture-modeling/commit/0fac6b7))

### ❤️ Thank You

- Johan Vrolix @vrxj81

## 0.2.3 (2027-01-02)

### 🚀 Features

- **modeling-metamodel:** expose and verify notation registry validation ([#379](https://github.com/anarchitects/anarchitecture-modeling/issues/379))

### 🏡 Chore

- **modeling-metamodel-rust:** prepare Metamodel 0.1.3 for crates.io ([5e085e3](https://github.com/anarchitects/anarchitecture-modeling/commit/5e085e3))

### init

- **modeling-metamodel-node:** expose registry validation to Node-API ([3767246](https://github.com/anarchitects/anarchitecture-modeling/commit/3767246))

### ❤️ Thank You

- Johan Vrolix

## 0.2.2 (2027-01-01)

### 🚀 Features

- **modeling-metamodel:** expose batch deletion inspection to Node and WASM ([4d3da06](https://github.com/anarchitects/anarchitecture-modeling/commit/4d3da06))

### 🏡 Chore

- **modeling-metamodel-rust:** prepare 0.1.2 for batch deletion inspection ([7535f1a](https://github.com/anarchitects/anarchitecture-modeling/commit/7535f1a))

### 🤖 CI

- separate binding runtime artifacts from fresh build receipts ([#336](https://github.com/anarchitects/anarchitecture-modeling/pull/336))

### ❤️ Thank You

- Johan Vrolix @vrxj81

## 0.2.1 (2026-12-30)

### 🚀 Features

- **modeling-metamodel-rust:** validate ordered target groups and paired member types ([#330](https://github.com/anarchitects/anarchitecture-modeling/pull/330), [#329](https://github.com/anarchitects/anarchitecture-modeling/issues/329))

### 📦 Build

- infer native Cargo builds and staging with nx-rust 0.0.6 ([#327](https://github.com/anarchitects/anarchitecture-modeling/pull/327))

### 🏡 Chore

- **modeling-metamodel-rust:** prepare 0.1.1 for ordered target validation ([f8336a6](https://github.com/anarchitects/anarchitecture-modeling/commit/f8336a6))

### ❤️ Thank You

- Johan Vrolix @vrxj81

## 0.2.0 (2026-12-29)

### 🚀 Features

- ⚠️ **modeling-metamodel-rust:** validate member references against relationship roles ([#316](https://github.com/anarchitects/anarchitecture-modeling/pull/316), [#311](https://github.com/anarchitects/anarchitecture-modeling/issues/311))

### 📦 Build

- infer Cargo dependencies and quality targets with nx-rust ([b1a9024](https://github.com/anarchitects/anarchitecture-modeling/commit/b1a9024))

### 🏡 Chore

- **modeling-metamodel-rust:** prepare 0.1.0 for member reference validation ([#319](https://github.com/anarchitects/anarchitecture-modeling/pull/319))

### ⚠️ Breaking Changes

- **modeling-metamodel-rust:** validate member references against relationship roles ([#316](https://github.com/anarchitects/anarchitecture-modeling/pull/316), [#311](https://github.com/anarchitects/anarchitecture-modeling/issues/311))
  Rust metamodel 0.1.0 adds a field to `ConstraintDefinition`. The TypeScript `memberReference` field is optional. Existing Node-API and WASM consumers can keep their imports and pack pins. Use a new pack version to opt into `foundation:member-reference-role`.

### ❤️ Thank You

- Johan Vrolix @vrxj81

## 0.1.2 (2026-12-27)

### 🚀 Features

- **modeling-metamodel-rust:** load portable Method Packs and support YAML authoring ([#292](https://github.com/anarchitects/anarchitecture-modeling/pull/292))

### 🏡 Chore

- **modeling-metamodel-rust:** prepare 0.0.3 for portable Method Packs ([#295](https://github.com/anarchitects/anarchitecture-modeling/pull/295))

### ❤️ Thank You

- Johan Vrolix @vrxj81

## 0.1.1 (2026-12-19)

### 🚀 Features

- ship Node addons for Linux ARM64 glibc and Intel macOS ([#264](https://github.com/anarchitects/anarchitecture-modeling/pull/264))
- **modeling-metamodel-rust:** validate ordered member groups against relationship endpoints ([#254](https://github.com/anarchitects/anarchitecture-modeling/pull/254))

### 🩹 Fixes

- repair migration links in both packaged Rust guides ([#256](https://github.com/anarchitects/anarchitecture-modeling/pull/256))

### 📖 Documentation

- plan the branded Cargo migration and verify public package guides ([#241](https://github.com/anarchitects/anarchitecture-modeling/pull/241))

### 🏡 Chore

- prepare branded Cargo versions for the Node platform release ([#266](https://github.com/anarchitects/anarchitecture-modeling/pull/266))

### init

- **modeling-metamodel-rust:** prepare anarchitects-modeling-metamodel 0.0.1 ([5013c02](https://github.com/anarchitects/anarchitecture-modeling/commit/5013c02))
- **modeling-metamodel-rust:** switch the metamodel and integrate branded crates ([057fde0](https://github.com/anarchitects/anarchitecture-modeling/commit/057fde0))

### 🧱 Updated Dependencies

- Updated modeling-core to 0.1.1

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

- **modeling-metamodel:** track candidate inputs through the Node adapter project ([#213](https://github.com/anarchitects/anarchitecture-modeling/pull/213))
- **modeling-metamodel:** track candidate sources through the semantic project ([#202](https://github.com/anarchitects/anarchitecture-modeling/pull/202))
- prepare npm WASM targets for private project ownership ([#192](https://github.com/anarchitects/anarchitecture-modeling/pull/192))
- consolidate the product Cargo workspace ([#188](https://github.com/anarchitects/anarchitecture-modeling/pull/188))

### 🏡 Chore

- rename the semantic Nx project to `modeling-metamodel-rust` ([#218](https://github.com/anarchitects/anarchitecture-modeling/pull/218))

### init

- **modeling-metamodel-node:** move the Node adapter under its capability root ([#214](https://github.com/anarchitects/anarchitecture-modeling/pull/214))
- **modeling-metamodel-rust:** move the semantic crate under its capability root ([#203](https://github.com/anarchitects/anarchitecture-modeling/pull/203))
- **modeling-metamodel-wasm:** give the metamodel browser module its own Nx project ([#194](https://github.com/anarchitects/anarchitecture-modeling/pull/194))

### 🧱 Updated Dependencies

- Updated modeling-core to 0.1.0

### ❤️ Thank You

- Johan Vrolix @vrxj81

## 0.0.4 (2026-12-05)

### 🚀 Features

- **modeling-metamodel:** validate external references with supplied evidence ([#96](https://github.com/anarchitects/anarchitecture-modeling/pull/96))
- **modeling-metamodel:** support additive profiles for existing types ([#94](https://github.com/anarchitects/anarchitecture-modeling/pull/94))

### ✅ Tests

- **modeling-metamodel:** prove assertion provenance for a generated catalog state ([#92](https://github.com/anarchitects/anarchitecture-modeling/pull/92))

### 🧱 Updated Dependencies

- Updated modeling-core to 0.0.4

### ❤️ Thank You

- Johan Vrolix @vrxj81

## 0.0.3 (2026-11-27)

### 🚀 Features

- **modeling-metamodel:** support bounded incremental authoring ([#89](https://github.com/anarchitects/anarchitecture-modeling/pull/89))

### ✅ Tests

- prove published conceptual and logical model contracts ([#87](https://github.com/anarchitects/anarchitecture-modeling/pull/87))

### 🧱 Updated Dependencies

- Updated modeling-core to 0.0.3

### ❤️ Thank You

- Johan Vrolix @vrxj81

## 0.0.2 (2026-11-26)

### 🚀 Features

- **modeling-metamodel:** add bounded semantic snapshot comparison ([#82](https://github.com/anarchitects/anarchitecture-modeling/pull/82))

### 📦 Build

- align source versions with Nx Release ([#85](https://github.com/anarchitects/anarchitecture-modeling/pull/85))

### 🏡 Chore

- reconcile first public release evidence and lifecycles ([#73](https://github.com/anarchitects/anarchitecture-modeling/pull/73))

### 🧱 Updated Dependencies

- Updated modeling-core to 0.0.2

### ❤️ Thank You

- Johan Vrolix @vrxj81
