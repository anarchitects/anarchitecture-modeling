## 0.1.0 (2027-01-02)

### 🚀 Features

- **modeling-workbench:** expose endpoint bounds and provenance in Node and WASM ([cd7b7a3](https://github.com/anarchitects/anarchitecture-modeling/commit/cd7b7a3))

### 🩹 Fixes

- ⚠️  **modeling-workbench:** match the workspace runtime to Metamodel 0.1.4 ([7f32b89](https://github.com/anarchitects/anarchitecture-modeling/commit/7f32b89))
- ⚠️  **modeling-workbench:** match the workspace runtime to Metamodel 0.1.3 ([94456c0](https://github.com/anarchitects/anarchitecture-modeling/commit/94456c0))
- ⚠️  **modeling-workbench:** align the workspace runtime with Metamodel 0.1.2 ([eb1007c](https://github.com/anarchitects/anarchitecture-modeling/commit/eb1007c))

### 📖 Documentation

- **modeling-workbench:** verify Angular WASM loading and native runtime pins ([#365](https://github.com/anarchitects/anarchitecture-modeling/pull/365), [#361](https://github.com/anarchitects/anarchitecture-modeling/issues/361))
- **modeling-workbench:** demonstrate reviewed deletion, undo and redo ([3b93045](https://github.com/anarchitects/anarchitecture-modeling/commit/3b93045))
- **modeling-workbench:** demonstrate atomic creation and guarded undo ([#363](https://github.com/anarchitects/anarchitecture-modeling/pull/363), [#359](https://github.com/anarchitects/anarchitecture-modeling/issues/359))

### 🏡 Chore

- **modeling-workbench-rust:** prepare Workbench crate 0.0.2 ([a436fae](https://github.com/anarchitects/anarchitecture-modeling/commit/a436fae))

### ⚠️  Breaking Changes

- **modeling-workbench:** match the workspace runtime to Metamodel 0.1.4  ([7f32b89](https://github.com/anarchitects/anarchitecture-modeling/commit/7f32b89))
  hosts using the new workspace bindings must select Rust Metamodel 0.1.4. Published Workbench 0.0.1 still uses 0.1.1. Saved checkpoints need no rewrite.
- **modeling-workbench:** match the workspace runtime to Metamodel 0.1.3  ([94456c0](https://github.com/anarchitects/anarchitecture-modeling/commit/94456c0))
  hosts using the new workspace bindings must select Rust Metamodel 0.1.3. Published Workbench 0.0.1 still uses 0.1.1. Saved checkpoints need no rewrite.
- **modeling-workbench:** align the workspace runtime with Metamodel 0.1.2  ([eb1007c](https://github.com/anarchitects/anarchitecture-modeling/commit/eb1007c))
  hosts using the new workspace bindings must select Rust Metamodel 0.1.2. Published Workbench 0.0.1 still requires 0.1.1. Saved checkpoints need no rewrite.

### ❤️ Thank You

- Johan Vrolix @vrxj81

## 0.0.1 (2027-01-01)

### init

- **modeling-workbench-rust:** stage and verify the 0.0.1 archive and host example ([ed2aede](https://github.com/anarchitects/anarchitecture-modeling/commit/ed2aede))
- **modeling-workbench:** package the bindings and verify host authority and parity ([#349](https://github.com/anarchitects/anarchitecture-modeling/pull/349))
- **modeling-workbench-wasm:** expose the Workbench contract in browser WASM ([#348](https://github.com/anarchitects/anarchitecture-modeling/pull/348))
- **modeling-workbench-node:** expose headless authoring and projection through Node-API ([#347](https://github.com/anarchitects/anarchitecture-modeling/pull/347))
- **modeling-workbench-rust:** prepare headless edits over model sessions ([#345](https://github.com/anarchitects/anarchitecture-modeling/pull/345))

### ❤️ Thank You

- Johan Vrolix @vrxj81