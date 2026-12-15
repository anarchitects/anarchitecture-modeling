# Portable conformance fixtures v1

The corpus contains 47 synthetic cases for the public modeling-core and modeling-metamodel entries. A native Rust runner or binding adapter can read the same JSON inputs and expected results. Both pinned TypeScript references passed all 47 cases on 12 December 2026 using Node 24.24.0 on macOS ARM64. Each independently failed the deliberate identity mismatch with exit code 1. [Corpus manifest](../../fixtures/conformance/v1/manifest.json) · [TypeScript runner](../../tools/conformance/typescript.mjs) · [Reference identities and preparation](typescript-conformance-reference.md)

## Coverage and evidence

Every case inherits both exact reference identities from the manifest. The evidence column identifies the public example or source proof for that suite. A case ID is its filename and its `id`.

| Suite                                                                                 | Cases | Behavior and source                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------------------------------------------------------------------------------------- | ----: | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Identity and extensions](../../fixtures/conformance/v1/identity-and-extensions.json) |    10 | IDs preserve whitespace, Unicode and leading zeroes. Blank identity fails. Exact pack and type pins govern additive properties. A registered extension retains an opaque payload with semantic validation unperformed. [Identity specs](../../packages/modeling-core/src/lib/identity.spec.ts) · [Additive profiles](additive-profiles.md)                                                                                                                       |
| [Sessions and admission](../../fixtures/conformance/v1/sessions-and-admission.json)   |    14 | A failing second edit leaves the input session intact. A fresh rename produces a revision and receipt. After undo, serialization and reopen, the original command returns its historical receipt. Stale revision and changed command content have distinct diagnostics. Strict rejection, complete admission, an admitted invalid draft and a missing policy each have their own outcome. [Sessions](session-history.md) · [Authoring](incremental-authoring.md) |
| [Document codec](../../fixtures/conformance/v1/document-codec.json)                   |     8 | An independently authored envelope with surrounding whitespace decodes to the expected checkpoint. A future envelope or model, malformed UTF-8, numeric loss and a byte-budget refusal each retain the exact input bytes. [Codec proof](document-codec.md)                                                                                                                                                                                                       |
| [Comparison](../../fixtures/conformance/v1/comparison.json)                           |     5 | Reordering the element collection preserves equivalence by identity. Reversing a property list produces an ordered difference at the stable ID. Identical invalid inputs yield incomplete coverage with comparison unrun. Opaque extension semantics yield partial coverage. A future comparison contract is incompatible. [Semantic comparison](semantic-comparison.md)                                                                                         |
| [External evidence](../../fixtures/conformance/v1/external-evidence.json)             |    10 | A typed reference can be verified, unavailable, mismatched or malformed. Cases assert the diagnostic code and path, including the offending field for a revision mismatch. [External references](external-references.md)                                                                                                                                                                                                                                         |

The time inputs are caller-supplied numbers in a common unit. The accepted boundary is a nonnegative safe integer from 0 through 9,007,199,254,740,991. At an evaluation time of 100 and maximum age 10, an observation at 90 is fresh. At 101 it is stale. Future observations are unavailable. Negative, fractional and first-unsafe evaluation times produce `malformed-context`. The codec cases carry negative zero, a rounded decimal and an unsafe integer as raw UTF-8 bytes so a fixture parser cannot normalize them before the decoder sees them.

## Reading fixture v1

1. Read `manifest.json` and require `fixtureVersion: 1`. Its ordered `suites` are the baseline. The separate `negativeControl` runs only on request. The input file contains ordered `[name, value]` pairs so a definition can use any earlier definition.
2. Run each suite with fresh result storage and its cases in array order. Each case names a public operation and supplies positional `args`. Use the root package signatures at the pins. Represent decoder input and returned `source` or `bytes` as lowercase hexadecimal, two digits per octet. Codecs receive actual byte buffers at the implementation boundary.
3. An object with a `$ref` field copies the value at that JSON Pointer. `/data/NAME` addresses a shared input. `/results/ID` addresses an earlier successful return in the same suite. Both allow deeper paths. Sibling fields on a reference to an object replace its corresponding top-level fields after recursive expansion. Arrays are replaced as a whole. A missing reference fails the run. `$ref` is reserved for fixture expressions.
4. For each `expect` entry, resolve its key as a JSON Pointer against the actual return and compare with its expanded expected value. The empty pointer selects the whole return. Objects compare by exact key set and values, arrays by length and order, strings by exact text without normalization, numbers by numeric value, and booleans and null by type and value. Object key order and runtime object prototypes carry no meaning. Pointer escapes are `~0` for tilde and `~1` for slash. A missing expected field fails even if the expected value is null. Each pointer in `absent` must be missing. Fields outside the asserted paths are outside that case's claim.
5. The alternative `throws` oracle records the public TypeScript error name and message. A native adapter maps the corresponding failure into that pair for comparison. An unexpected exception, an unexpected success or any mutation of supplied arguments fails the case. Retain the successful operation's returned value for subsequent cases. A domain result such as `rejected` or `incomplete` passes only when it matches the case.
6. Declare the fixture version and supported operation names before claiming coverage. A full runner executes every case in the baseline. A partial runner reports the covered case IDs and marks every omitted or unavailable case unsupported, including cases with unavailable prerequisites. Report any mismatch separately. A full-baseline claim requires all cases to pass.

For example, the `atomic-rejection` case stages a valid rename followed by an edit whose guard fails. It expects `command.precondition` at `["edits", 1]`, no candidate and an unchanged input session. The distinct `apply` case checks the successful result against the literal original item with its new name.

## Run the native Rust cases

From the repository root, use Cargo to run the test-only adapter against the same manifest. Its lockfile pins the JSON tooling separately from the product crates. Fetch the locked dependencies once for an empty Cargo cache. The remaining commands run offline.

```sh
manifest=tools/conformance/rust/Cargo.toml
cargo fetch --locked --manifest-path "$manifest"
cargo test --frozen --manifest-path "$manifest"
cargo run --quiet --frozen --manifest-path "$manifest" -- --capabilities
cargo run --quiet --frozen --manifest-path "$manifest"
cargo run --quiet --frozen --manifest-path "$manifest" -- --negative-control
```

The baseline command emits one JSON entry per case with its suite, ID and status. Exit 0 means every case passed. Exit 2 means the run has unsupported cases and zero mismatches. An unsupported case names the unmapped operation or unavailable prerequisite. Exit 1 indicates a mismatch or a fixture or invocation error. For the negative control, verify the reported case and values as well as the exit code.

On 13 December 2026, the Rust runner and both pinned TypeScript references passed all 47 cases with exit 0. The native run included all 14 session and admission cases, with zero unsupported cases and zero mismatches. All three runners failed the deliberate mismatch with exit 1, actual `"001"` and expected `"1"`. [Native operation table](../../tools/conformance/rust/src/operations.rs) · [Native corpus regression](../../tools/conformance/rust/tests/corpus.rs)

The [native binding handoff](native-parity-handoff.md) retains the results for each case, the wider export inventory, clean Cargo consumer checks and resource measurements for #102.

### Native document assessment

The Rust `assessDocument` adapter can assess a typed model, its constraint bindings, views and notation against caller-supplied definitions and a host theme. The result retains semantic coverage, declaring pack and rule, view and occurrence locations, and lifecycle status. Strict candidates require both document and lifecycle status to be valid. A registered opaque extension produces partial semantic coverage. Rendered contrast remains for the host to verify.

On 13 December 2026, 28 additional assessments matched the complete results from both pinned TypeScript references. They exercised composite member groups, role-playing dimensions, property and rule diagnostics, opaque extensions, element and connector notation, and authored receipt headers. These comparisons used the synthetic [relational](../../packages/modeling-metamodel/src/lib/relational-proof.spec.ts), [dimensional](../../packages/modeling-metamodel/src/lib/dimensional-proof.spec.ts) and [notation](../../packages/modeling-metamodel/src/lib/notation.spec.ts) proofs. Run the checked-in native regressions with `cargo test --frozen -p modeling-metamodel --test assessment`. The runner tests above also check the portable input and result shapes.

For marked properties, `validate_model_with_evidence` and `assess_document_with_evidence` accept a caller-supplied evaluation time, authority policies and observations. A verified result retains the trusted observation, declaring pack and property location. With evidence omitted, a well-formed reference produces `missing-context`, partial semantic coverage and an unsupported assessment. The host owns authentication, retrieval and the clock. [External reference contract](external-references.md)

The ten passing `assessDocument` case IDs are `inclusive-age`, `age-exceeded`, `future`, `safe-max`, `unsafe-instant`, `fractional-instant`, `zero-instant`, `negative-instant`, `wrong-revision` and `malformed-id`. The last two locate their errors at `fields/ref:revision` and `fields/ref:id` within the property. Native regressions also exercise repeat evaluation, missing evidence, trust ambiguity and incomplete targets. [Portable cases](../../fixtures/conformance/v1/external-evidence.json) · [Native evidence regressions](../../tools/conformance/rust/src/tests/evidence.rs)

`assess_session_checkpoint` checks the receipt chain, guarded inverses and active generated baselines. Legacy journals with uncoordinated generated metadata report lifecycle `NotChecked`. Strict preparation requires a valid lifecycle.

### Native defaults, guarded writes and assertion provenance

Run `cargo test --frozen -p modeling-metamodel --test change_plans` for the six native change-plan tests. In the hub proof, generation creates three member definitions. An exact retry after a human edit returns the original receipt with the current model. A changed template exposes the baseline, current and proposed member. After an explicit authored resolution, regeneration updates the baseline without another member write. The version-2 preview identifies the retired output and preserves the source model. In the catalog proof, the baseline identifies the exact property, generated value, rule and caller-supplied source revision across a rename and override. [Native tests](../../packages/modeling-metamodel/rust/tests/change_plans.rs) · [Hub proof](vault-defaulting-and-upgrades.md) · [Catalog proof](assertion-provenance.md)

On 13 December 2026 the original change-plan, vault and assertion-provenance suites also passed 40 tests against each pinned TypeScript reference. The 47-case portable manifest has no standalone plan operation. Hosts own actor authentication, audit and durable writes.

### Native semantic and view command preparation

`prepare_semantic_command` and `prepare_view_command` check each guard against the original checkpoint, then assess the complete candidate. A failed second guard reports `command.precondition` at `["edits", 1]` and returns no candidate. An exact retry returns only the prior receipt. Before committing a prepared candidate, the host rechecks the model identity, expected revision and caller authority. [Semantic command proof](semantic-commands.md) · [View command proof](view-commands.md)

Run `cargo test --frozen -p modeling-metamodel --test assessment edits::` for the native regressions. They cover forward references, disjoint and overlapping writes, original constraint slots, view-scoped occurrence identities, connector rewiring, and revision and receipt guards. Deletion tests inspect exact dependent locations, require explicit same-batch cleanup and check that removing a view preserves the semantic model. Opaque extensions make deletion coverage partial and prevent fresh strict edits. [Native command tests](../../packages/modeling-metamodel/rust/tests/assessment/edits.rs)

On 13 December 2026 both pinned TypeScript references passed all 49 semantic and view command proof cases. A local comparison of 129 JSON-representable calls from each run matched 126 native results, including prepared snapshots and receipts, rejected diagnostic codes and paths, and deletion impacts. The Rust edit request type excludes the two undo requests and the negative review index. The session proof below exercises those operations.

### Native document sessions

The Rust runner passes `open`, `atomic-rejection`, `apply`, `stale`, `id-conflict`, `undo` and `strict-missing-field`. Run `cargo test --frozen -p modeling-metamodel --test change_plans sessions::` for six additional regressions. They cover grouped model/view reversal, required-field repair, deletion review for generated members, legacy receipts, tampered metadata and bounded history. Reopening an in-memory checkpoint clears both stacks. Retrying an undone default returns its original receipt and leaves its generated values absent. The host owns atomic adoption of the checkpoint and history. [Session tests](../../packages/modeling-metamodel/rust/tests/plans/sessions.rs) · [Session contract](session-history.md)

On 13 December 2026 the session and assertion-provenance suites passed all 28 tests against each TypeScript pin. A local comparison used 171 JSON-representable public calls per pin, covering preparation, opening, pruning, reversal inspection and assessment. Of these, 75 calls used the declared input fields directly. For the other 96, the proof helpers had spread extra edit fields into reversal/default commands or whole pack definitions into pack references. For comparison, both the pinned entry and Rust received the declared fields. All 171 complete results matched per pin. The native adapter checks its input round-trip and rejects undeclared fields. [Pinned references](typescript-conformance-reference.md) · [Session source suite](../../packages/modeling-metamodel/src/lib/session-commands.spec.ts) · [Provenance source suite](../../packages/modeling-metamodel/tests/assertion-provenance.spec.ts)

### Native incremental authoring

The four cases `strict-missing-field`, `admit-valid`, `admit-incomplete` and `policy-unavailable` exercise the two entry points. An explicit import can admit a semantically invalid draft when all errors identify absent required top-level scalar properties selected by the exact policy. Reopening its authoring envelope restores the import identity and command receipts with empty undo and redo stacks. A caller without the selected policy can recover the document and replay an exact receipt. A fresh edit requires the policy and matching definitions. [Authoring contract](incremental-authoring.md) · [Native regressions](../../packages/modeling-metamodel/rust/tests/plans/authoring.rs)

On 13 December 2026 both TypeScript pins passed the 14 authoring tests. Rust matched the complete results of 91 authoring calls per pin, including diagnostic paths, failed candidates, partial defaults, undo, retry and codec outcomes. Both pinned authoring readers reopened three envelopes encoded from native typed checkpoints with matching assessments. Their strict readers and the independently installed registry 0.0.2 strict reader returned the original bytes with `unsupported-format` in each case. [Source suite](../../packages/modeling-metamodel/src/lib/authoring.spec.ts) · [Pinned references](typescript-conformance-reference.md)

### Native strict document codec

The Rust codec reads and writes UTF-8 bytes for envelope 1 and model format 2. `decode_document` returns the caller’s original byte slice on every outcome. On success it also returns the typed checkpoint, classification and assessment. `encode_document` writes a native checkpoint in deterministic field order. `encode_document_data` accepts ordered JSON data and preserves the reference encoder’s ordering, including numeric property keys. The host supplies assessment context and resource limits and decides whether to persist, reopen or recover the document. [Native codec](../../packages/modeling-metamodel/rust/src/codec.rs) · [Envelope contract](document-codec.md)

Run `cargo test --frozen -p modeling-metamodel` for the native boundary and session regressions. They exercise exact byte, depth, node, collection, UTF-16 string, entity, occurrence and receipt limits in both directions. The generated-defaults test writes and reads the baseline, actor, source and original receipt, repeats the round-trip after undo, and retries both the original command and an alias against empty live history. The portable runner also passes `encode`, `decode`, `reopen` and `retry-after-reopen`. [Byte regressions](../../packages/modeling-metamodel/rust/src/codec/json/tests.rs) · [Checkpoint regressions](../../packages/modeling-metamodel/rust/tests/plans/sessions.rs)

On 13 December 2026 the codec suite passed 913 tests against each pinned TypeScript entry. A local comparison of 1,343 JSON-representable public calls per pin matched the complete native results, including exact encoded and recovery bytes, diagnostics, and assessments. For a separate interoperability check, both TypeScript decoders read the native typed encodings of all 19 successful decode calls and returned the same checkpoints, classifications and assessments. JavaScript-specific object descriptors and executable values are outside the Rust input type. [Codec source suite](../../packages/modeling-metamodel/src/lib/document-codec.spec.ts) · [Reference pins](typescript-conformance-reference.md)

### Native semantic comparison

`compare_document_snapshots` implements comparison contract 1 for the `semantic-model` scope. It matches entities by stable ID and compares constraint bindings as multisets under their subject and definition. Property lists and declared ordered member groups preserve order. Both sides retain their revisions as evidence. Views, notation bindings, applied receipts and generated baselines are outside this scope. Different model identities, incompatible definitions and other requested scopes have incompatible outcomes. [Native comparator](../../packages/modeling-metamodel/rust/src/comparison.rs) · [Scope and field semantics](semantic-comparison.md)

Run `cargo test --frozen -p modeling-metamodel --test assessment comparison::` for native regressions covering input immutability, detached reports, signed zero, UTF-16 location ordering, constraint multiplicity and definition drift. An opaque extension allows supported differences with partial coverage. Failed semantic validation returns incomplete coverage with comparison unrun. The conformance runner also tests external evidence supplied independently for each side. [Native comparison tests](../../packages/modeling-metamodel/rust/tests/assessment/comparison.rs) · [Evidence regression](../../tools/conformance/rust/src/tests/evidence.rs)

On 13 December 2026 both TypeScript pins passed 54 tests each across the comparison, assertion-provenance and authoring suites, including all 36 focused comparison cases. A local replay matched all 62 complete comparison reports per pin. In five calls per pin, a throwing JavaScript getter occupied an excluded field, opaque payload or undeclared field. The pinned comparator ran against the getter. The native replay received null in that field, preserving its presence. The Rust API accepts typed inputs and needs no access to the payload. [Reference pins](typescript-conformance-reference.md) · [Comparison suite](../../packages/modeling-metamodel/src/lib/semantic-comparison.spec.ts)

## Reproduce the two runs

Prepare the isolated source build and registry installation with the shell blocks in the [reference guide](typescript-conformance-reference.md#reproduce-the-observations). Use the same shell so `repo` names the checkout containing these fixtures and `work` names the temporary reference directory. The source checkout must be at the manifest SHA. The registry installation must have the recorded npm lockfile integrities. The guide also verifies tarball bytes and compares both emitted module trees.

```sh
cd "$repo"
node tools/conformance/typescript.mjs --capabilities
node tools/conformance/typescript.mjs source "$work/source"
node tools/conformance/typescript.mjs registry "$work/registry"
```

Both commands exit 0 with 47 passed. Run the following commands individually. Each must exit 1 and name `wrong-expectation.json / deliberately-wrong-identity`, with actual `"001"` and expected `"1"`. An installation or usage error does not demonstrate a working negative control.

```sh
node tools/conformance/typescript.mjs source "$work/source" --negative-control
node tools/conformance/typescript.mjs registry "$work/registry" --negative-control
```

The two pins agreed on every shared assertion. A fixture that observes a discrepancy on a future pin needs a Foundation owner decision before changing the expectation. Wider numeric representations, additional comparison scopes and live evidence retrieval have no parity claim here. Johan owns any proposed contract expansion. Native results belong to [#101](https://github.com/anarchitects/anarchitecture-modeling/issues/101) and selected binding results to [#102](https://github.com/anarchitects/anarchitecture-modeling/issues/102). Archimatrix keeps its separate 0.0.3 consumer reference.
