# Native Rust evidence for the binding handoff

On 13 December 2026 the public Rust crates, pinned TypeScript source and installed npm pair passed the same 47 portable cases. Every runner also detected the deliberate identity mismatch. A clean Cargo application built offline, assessed and edited a strict document, and replayed its receipt after reopening. This is the native implementation evidence for Johan’s review under #101 and the starting point for the binding proofs in #102. [Tracking issue #134](https://github.com/anarchitects/anarchitecture-modeling/issues/134) · [Handoff delivered to #102](https://github.com/anarchitects/anarchitecture-modeling/issues/102#issuecomment-7672398616) · [ADR 0005](../adr/0005-portable-rust-modeling-boundaries.md)

## Inputs and reproduction

| Input                                                     | Observed identity                                                                                                                                                                                                                                  |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Native implementation, public-entry adapter and v1 corpus | Foundation `e05bcc6f1ccec66bcc48e0943639ca91f4b35347` (#145). The corpus Git tree is `921f6c9b50afcd964613d02732144865b528b8e5`.                                                                                                                   |
| TypeScript source                                         | Foundation `e14145ff2dcf7401e88d723ecc30573dcd223e64`. The two package directories have identical tracked contents at the native revision.                                                                                                         |
| Registry                                                  | `@anarchitects/modeling-core@0.0.4` and `@anarchitects/modeling-metamodel@0.0.4` installed together. Both tarball digests matched the reference, the installed core dependency was exact and the emitted JS/declarations matched the source build. |
| Toolchain                                                 | macOS 27.2.1 arm64, Homebrew rustc 1.100.1 (`20ddd0171`), Cargo 1.100.1 (`3acc79c0c`), LLVM 23.1.7, target `aarch64-apple-darwin`. Node 24.24.0, Yarn 4.18.1, Nx 24.1.1, Vitest 5.0.5, TypeScript 6.0.3, npm 11.21.3.                              |

Prepare the two isolated TypeScript references using the pinned checkout, lockfile and npm tarballs in the [reference guide](typescript-conformance-reference.md). Run these commands from the proof checkout with `SOURCE` pointing to the Git checkout and `REGISTRY` to the independent npm installation. The Rust fixture adapter has its own lockfile and public crate dependencies. Fetch its locked test tooling once if the Cargo cache is empty.

```sh
manifest=tools/conformance/rust/Cargo.toml
cargo test --frozen --manifest-path "$manifest"
cargo run --quiet --frozen --manifest-path "$manifest"
node tools/conformance/typescript.mjs source "$SOURCE" --cases
node tools/conformance/typescript.mjs registry "$REGISTRY" --cases
```

Run each negative control independently. Each returned exit 1 for `wrong-expectation.json / deliberately-wrong-identity`, actual `"001"`, expected `"1"`. All three baseline runs returned exit 0. No baseline case was unsupported or disagreed with its oracle. The ledger records the assertions declared by each case. The [fixture guide](portable-conformance.md) specifies how expected paths, absent fields, exceptions and byte strings are compared.

```sh
cargo run --quiet --frozen --manifest-path "$manifest" -- --negative-control
node tools/conformance/typescript.mjs source "$SOURCE" --negative-control
node tools/conformance/typescript.mjs registry "$REGISTRY" --negative-control
```

<details>
<summary>Per-case results for all three runners</summary>

| Suite                   | Case                   | Rust | TS source | npm pair |
| ----------------------- | ---------------------- | ---- | --------- | -------- |
| identity-and-extensions | `exact-id`             | pass | pass      | pass     |
| identity-and-extensions | `blank-id`             | pass | pass      | pass     |
| identity-and-extensions | `opaque-revision`      | pass | pass      | pass     |
| identity-and-extensions | `typed-pack`           | pass | pass      | pass     |
| identity-and-extensions | `wrong-pack-version`   | pass | pass      | pass     |
| identity-and-extensions | `registered`           | pass | pass      | pass     |
| identity-and-extensions | `unregistered`         | pass | pass      | pass     |
| identity-and-extensions | `compose-additive`     | pass | pass      | pass     |
| identity-and-extensions | `bound-property`       | pass | pass      | pass     |
| identity-and-extensions | `wrong-type-pin`       | pass | pass      | pass     |
| sessions-and-admission  | `open`                 | pass | pass      | pass     |
| sessions-and-admission  | `atomic-rejection`     | pass | pass      | pass     |
| sessions-and-admission  | `apply`                | pass | pass      | pass     |
| sessions-and-admission  | `stale`                | pass | pass      | pass     |
| sessions-and-admission  | `id-conflict`          | pass | pass      | pass     |
| sessions-and-admission  | `undo`                 | pass | pass      | pass     |
| sessions-and-admission  | `encode`               | pass | pass      | pass     |
| sessions-and-admission  | `decode`               | pass | pass      | pass     |
| sessions-and-admission  | `reopen`               | pass | pass      | pass     |
| sessions-and-admission  | `retry-after-reopen`   | pass | pass      | pass     |
| sessions-and-admission  | `strict-missing-field` | pass | pass      | pass     |
| sessions-and-admission  | `admit-valid`          | pass | pass      | pass     |
| sessions-and-admission  | `admit-incomplete`     | pass | pass      | pass     |
| sessions-and-admission  | `policy-unavailable`   | pass | pass      | pass     |
| document-codec          | `known-envelope`       | pass | pass      | pass     |
| document-codec          | `future-envelope`      | pass | pass      | pass     |
| document-codec          | `unsafe-envelope`      | pass | pass      | pass     |
| document-codec          | `future-model`         | pass | pass      | pass     |
| document-codec          | `invalid-utf8`         | pass | pass      | pass     |
| document-codec          | `byte-limit`           | pass | pass      | pass     |
| document-codec          | `negative-zero`        | pass | pass      | pass     |
| document-codec          | `rounded-decimal`      | pass | pass      | pass     |
| comparison              | `stable-ids`           | pass | pass      | pass     |
| comparison              | `ordered-values`       | pass | pass      | pass     |
| comparison              | `identically-invalid`  | pass | pass      | pass     |
| comparison              | `opaque-extension`     | pass | pass      | pass     |
| comparison              | `unknown-contract`     | pass | pass      | pass     |
| external-evidence       | `inclusive-age`        | pass | pass      | pass     |
| external-evidence       | `age-exceeded`         | pass | pass      | pass     |
| external-evidence       | `future`               | pass | pass      | pass     |
| external-evidence       | `safe-max`             | pass | pass      | pass     |
| external-evidence       | `unsafe-instant`       | pass | pass      | pass     |
| external-evidence       | `fractional-instant`   | pass | pass      | pass     |
| external-evidence       | `zero-instant`         | pass | pass      | pass     |
| external-evidence       | `negative-instant`     | pass | pass      | pass     |
| external-evidence       | `wrong-revision`       | pass | pass      | pass     |
| external-evidence       | `malformed-id`         | pass | pass      | pass     |

</details>

## Public operations beyond the fixture corpus

Checking both pinned root entries gave 13 core and 42 metamodel runtime names. The metamodel declarations contained 108 type exports. The previous guide headings undercounted these lists by one runtime name and four type names. Direct crate tests exercise typed Rust APIs. Some TypeScript helpers correspond to data or checks internal to a larger Rust operation. The 41 core and 108 metamodel type-only exports remain part of the TypeScript declaration contract for any facade. [Complete TypeScript inventory](../consumer/api.md#complete-export-inventory)

| TypeScript public entries                                                                                                                                                                                                                                   | Native behavior and evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `createModelId`, `createModelRevision`, `createElementId`, `createMemberId`, `createRelationshipId`, `createViewId`, `createElementOccurrenceId`, `createConnectorOccurrenceId`                                                                             | Eight typed constructors retain exact spelling, reject ECMAScript-blank inputs and distinguish kind. [Identity regressions](../../packages/modeling-core/rust/tests/structure.rs)                                                                                                                                                                                                                                                                                                             |
| `createModel`, `validateModelStructure`, `validateModelReference`, `validateModelValue`, `validateViews`                                                                                                                                                    | Model construction, defaults, containment cycles, ordered property diagnostics, ambiguous references, view scope and connector endpoints. [Core regressions](../../packages/modeling-core/rust/tests/structure.rs)                                                                                                                                                                                                                                                                            |
| `packReference`, `resolveModelingPack`, `composeModelingProfile`, `resolveTypeDefinition`, `inspectExtensionSupport`                                                                                                                                        | A typed pack exposes its pin. Composition, exact selected types, additive properties and opaque extension coverage have native proofs. The legacy descriptor-only lookup with its count-specific exception has no standalone Rust entry. [Composition tests](../../packages/modeling-metamodel/rust/tests/composition.rs) · [Descriptor lookup](../../packages/modeling-metamodel/src/lib/modeling-metamodel.ts)                                                                              |
| `externalReferenceProperty`, `validateModel`, `assessDocument`, `validateOccurrenceNotation`, `resolveOccurrenceNotation`                                                                                                                                   | Diagnostics retain the entity, rule, coverage and supplied evidence. Tests distinguish missing evidence, malformed targets and verification. Notation checks theme and occurrence data. Host retrieval and rendered contrast are outside these tests. [Assessment tests](../../packages/modeling-metamodel/rust/tests/assessment.rs) · [Evidence cases](../../tools/conformance/rust/src/tests/evidence.rs)                                                                                   |
| `generatedMemberIdentity`, `proposeDefaultPlan`, `applyChangePlan`                                                                                                                                                                                          | Deterministic generated IDs, baseline provenance, manual conflicts, inverse records and rejection of an invalid candidate. [Plan tests](../../packages/modeling-metamodel/rust/tests/change_plans.rs)                                                                                                                                                                                                                                                                                         |
| `prepareSemanticCommand`, `prepareViewCommand`, `inspectDocumentDeletion`, `reviewDeletion`                                                                                                                                                                 | Native preparation checks guards and dependency cleanup atomically. The standalone TS deletion-review diagnostic function is internal in Rust. Of 129 wider edit calls per pin, 126 results matched directly. The edit-only Rust type excludes two undo requests and one negative review index. [Edit regressions](../../packages/modeling-metamodel/rust/tests/assessment/edits.rs) · [Differential evidence](portable-conformance.md#native-semantic-and-view-command-preparation)          |
| `openDocumentSession`, `prepareSessionCommand`, `inspectDocumentReversal`, `pruneDocumentHistory`, `historyDiagnostics`                                                                                                                                     | Session tests cover stale revisions, reversal, pruning and retained receipts. History diagnostics are exposed through preparation and reversal inspection. A standalone stack-diagnostic entry remains a facade consideration. Of 171 compared calls per pin, 96 used the declared fields projected on both sides. [Session regressions](../../packages/modeling-metamodel/rust/tests/plans/sessions.rs) · [Session evidence](portable-conformance.md#native-document-sessions)               |
| `decodeDocument`, `encodeDocument`                                                                                                                                                                                                                          | Bounded strict codec, stable diagnostics, classification and original bytes on refusal. Earlier replay matched 1,343 calls per pin. Both TS decoders also reopened 19 native typed encodings. [Codec evidence](portable-conformance.md#native-strict-document-codec)                                                                                                                                                                                                                          |
| `compareDocumentSnapshots`                                                                                                                                                                                                                                  | Contract 1 compares the semantic-model scope. The 62 comparison reports per pin matched within the documented input mapping, including five requests with inaccessible JavaScript fields represented by null on the Rust side. [Comparison evidence](portable-conformance.md#native-semantic-comparison)                                                                                                                                                                                      |
| `prepareAuthoringImport`, `prepareAuthoringCommand`, `assessAuthoringCheckpoint`, `decodeAuthoringDocument`, `encodeAuthoringDocument`                                                                                                                      | Exact policy binding, incomplete admission, rollback and recovery. The 91 calls per pin matched. Both pinned strict readers and registry 0.0.2 preserved three native authoring envelopes as unsupported bytes. [Authoring evidence](portable-conformance.md#native-incremental-authoring)                                                                                                                                                                                                    |
| `DOCUMENT_CODEC_LIMITS`, `DOCUMENT_ENVELOPE_FORMAT`, `DOCUMENT_ENVELOPE_VERSION`, `DEFAULT_DOCUMENT_HISTORY_POLICY`, `SEMANTIC_COMPARISON_CONTRACT_VERSION`, `AUTHORING_ENVELOPE_FORMAT`, `AUTHORING_ENVELOPE_VERSION`, `AUTHORING_POLICY_CONTRACT_VERSION` | Crate constants and `DocumentHistoryPolicy::default()` supply the tested values. Strict and authoring codecs, comparison and session tests exercise them. [Codec](../../packages/modeling-metamodel/rust/src/codec.rs) · [Session policy](../../packages/modeling-metamodel/rust/src/edits/session.rs) · [Authoring](../../packages/modeling-metamodel/rust/src/authoring.rs)                                                                                                                 |
| `DEFAULTS_OPERATOR`, `MEMBER_GROUP_OPERATOR`, `METAMODEL_CONTRACT_VERSION`, `PROFILE_DIMENSIONS`                                                                                                                                                            | Native defaulting supplies the operator pin. Validation checks the member-group operator, and composition checks contract versions and typed dimensions. The TS constant objects and ordered dimension list need export-shape checks on a JS binding. [Defaulting](../../packages/modeling-metamodel/rust/src/plans.rs) · [Constraint rules](../../packages/modeling-metamodel/rust/src/validation/constraints.rs) · [Composition](../../packages/modeling-metamodel/rust/src/composition.rs) |

Fresh uncached Nx runs passed the native crate tests and the current TS build, typecheck and tests (24 core and 1,297 metamodel). The TS prerequisite separately replayed 1,183 historical cases across 18 specs through the built entries. These counts overlap. Independent registry root and metadata imports, deep-import rejection and future-format refusal passed. All five shipped examples compiled and executed under both NodeNext and Node16 resolution on Node 24. The workspace package check also matched the API reference against every packed root export. [Registry commands](typescript-conformance-reference.md#reproduce-the-observations)

```sh
NX_NO_CLOUD=true yarn nx run-many -p rust-modeling-core rust-modeling-metamodel -t cargo-test --skip-nx-cache
NX_NO_CLOUD=true yarn nx run-many -p modeling-core modeling-metamodel -t build test typecheck --skip-nx-cache
NX_NO_CLOUD=true yarn nx run modeling-metamodel:package-check
```

## External Cargo consumption and resource observations

Run the following on the measured host. The proof exports the named Git revision to a new temporary directory and creates two independent applications outside that export. Each resolves an offline lockfile and builds with `--release --frozen` against the exported source. The build and executable receive an empty Cargo home at the start of the proof and a PATH containing only Cargo, rustc and native linker utilities. Python 3.15.3 orchestrated the observed run. [Proof driver](../../tools/proofs/native-consumer/run.py) · [External main](../../tools/proofs/native-consumer/main.rs)

```sh
python3 tools/proofs/native-consumer/run.py --rust-bin /opt/homebrew/opt/rust/bin \
  --revision e05bcc6f1ccec66bcc48e0943639ca91f4b35347
```

Cargo metadata showed zero dependencies for `modeling-core` and exactly one for `modeling-metamodel`, the local core crate. A core-only application constructed and validated a model. The two-crate application checked strict assessment, successful rename, a second-edit guard failure at `["edits", 1]` with unchanged input, encoded checkpoint recovery, empty live history and exact retry with one receipt. Malformed JSON and an unknown format returned their original byte slices. The measured rejection also checked the resource-limit path and source bytes. The SDK/linker used its `/tmp` fallback while compiling in the sandbox. Both executables ran successfully.

The resource exercise used strict envelope 1, model format 2, one caller-supplied pack and plain elements with unique IDs. Each of five fresh release processes read its input once and repeatedly decoded it, asserting the result every time. Wall time includes process startup, the read, parsing, assessment or refusal, and teardown. Peak RSS is Darwin’s per-child `wait4` high-water mark in bytes. Fixture construction and compilation ran separately. [Codec limits](../../packages/modeling-metamodel/rust/src/codec.rs)

| Workload                                      | Bytes / elements | Decodes per process | Median batch time (min–max), ms | Median peak RSS, bytes |
| --------------------------------------------- | ---------------: | ------------------: | ------------------------------: | ---------------------: |
| Valid strict document, default limits         |       2,284 / 16 |               1,000 |       118.335 (117.407–120.210) |              3,768,320 |
| Same document, entity limit lowered to 15     |       2,284 / 16 |               1,000 |          77.304 (77.007–78.639) |              3,391,488 |
| Valid at the default entity and per-array cap |  114,376 / 1,000 |                  25 |       150.687 (150.594–152.446) |              5,570,560 |

The largest case reaches the entity and array limits while staying below the four-MiB byte cap. These measurements describe this host, release build and document shape. They establish neither a memory ceiling nor a performance threshold for bindings.

## Decisions for #102

- Start binding proofs from the #112 matrix. The proposed native lane is source crates on Apple Silicon macOS. The proposed Node lane is an opt-in Node-API entry on Node 24.24.0. The proposed browser lane is an opt-in precompiled `wasm32-unknown-unknown` entry in Safari 27.2. Only native Rust and the **existing TypeScript** entries ran here. #102 owns installation and replay from exact candidate archives, including compiler-free Node and browser loading. [Matrix and artifact criteria](rust-distribution-feasibility.md)
- Preserve the existing TS exports and fixture outcomes when adapting errors, numeric inputs, unknown fields, ordering and binary data. Exercise the helper and constant surfaces listed above, malformed JS-only inputs, and the published type declarations through each selected facade. Johan owns disposition of future shared-case mismatches and any proposed contract or version change. No intentional observable change was introduced in this proof. [Boundary decision](../adr/0005-portable-rust-modeling-boundaries.md)
- Production publication still requires the approved crate identities, version integration, protected publisher and recovery evidence tracked by #112/#14. Archimatrix stays on its paused 0.0.3 reference. Its owner separately verifies extension-host compatibility, cutover and rollback. [Release-route handoff](rust-distribution-feasibility.md#revisit-and-handoff-to-102) · [Consumer and binding scope](https://github.com/anarchitects/anarchitecture-modeling/issues/102)
