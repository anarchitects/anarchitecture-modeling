# A data-only ER pack on the shared metamodel

[ER #271](https://github.com/anarchitects/anarchitecture-modeling/issues/271)
drives the first [runtime #275](https://github.com/anarchitects/anarchitecture-modeling/issues/275)
check. The [Customer–Order example](../../packages/method-pack/er/README.md)
uses the existing Rust operations in modeling-metamodel above modeling-core.
Neither runtime depends on the pack. The new Rust loader is additive
and uses the existing bounded JSON parser without a new runtime dependency.

## What the proof covers

| Step                | Public operations                                                         | Evidence and limits                                                                                                                                                                                                                                                                                      |
| ------------------- | ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Load portable bytes | `load_method_packs` (Rust 0.0.3)                                          | Validate format 1, trusted artifact and pack pins, definition and manifest agreement, then compose and reject unknown operators. Hosts retain ZIP, I/O, provenance and rule approval.                                                                                                                    |
| Supply definitions  | `compose_modeling_profile` / `composeModelingProfile`                     | Caller supplies an exact registry and profile. Missing or duplicate registration, wrong version, future contract, unresolved owner, inverted role bounds, collisions, unselected dependencies and conflicts fail. A matching explicit dependency succeeds.                                               |
| Resolve types       | `resolve_type_definition` / `resolveTypeDefinition`                       | Resolve each kind and namespaced ID against the selected pack. Entity owners, endpoint pairs, required properties and permitted scalar values express the dialect.                                                                                                                                       |
| Check the model     | `validate_model`, `assess_document` / `validateModel`, `assessDocument`   | The trusted rules bind `foundation:member-group@1`. Missing, foreign or duplicate members, empty keys, missing roles, impossible multiplicity and dangling ends have specific diagnostics. Missing or unknown operators yield unsupported, partial coverage. Composition alone cannot certify semantics. |
| Compare             | `compare_document_snapshots` / `compareDocumentSnapshots`                 | Renaming Customer to Client changes only the name at element ID `e1`. Reordering the element array produces the same complete comparison.                                                                                                                                                                |
| Persist             | `encode_document`, `decode_document` / `encodeDocument`, `decodeDocument` | The decoded checkpoint equals the original, including exact selections and constraint references. The caller retains the registry and supplies it on reopen.                                                                                                                                             |

The supported multiplicities are a closed vocabulary of strings. Checking
arbitrary bounds or business records would be a different requirement.
The runtime also supports ordered endpoint member groups for mappings.
The original example needed only an entity-local identifier.

## Split shipments in ER profile 2

For [#391](https://github.com/anarchitects/anarchitecture-modeling/issues/391),
[Sales profile 2](../../packages/method-pack/er/README.md#split-shipments-in-sales-profile-2)
uses the same member-group operator for the identifier and an optional
positive quantity declaration. A separate quantity type lets the operator
restrict the operand by member type and owner. No property predicate or
consumer-side validation code is required. The test checks both paths
to the Order type. Equality of order instances across paths is deferred.

The installed check uses Rust Metamodel 0.1.4 and npm Metamodel 0.2.4.
On Node-API and Node-hosted WASM, published Workbench 0.0.1 projects the
domains and constraint, rejects a text quantity and an identifier as
operand, and prepares a rename and decimal domain change. The reopened
checkpoint keeps the member reference and the authored view.

A separate readback on 2 January 2027 used the public ER 0.1.0 wrapper,
its tagged identifier policy and those same npm readers. Both paths
projected and round-tripped `logical-sales@1` with `foundation-er@1.0.0`.
Supplying only `foundation-er@1.1.0` for the earlier checkpoint returned
`invalid` on both paths.

## Authoring and loading

Author one [definition](../../packages/method-pack/er/pack.json) per semantic
pin using the public M3 contract. For this proof the portable asset is UTF-8
JSON matching `ModelingPackDefinition`. Declare dependencies and conflicts
explicitly, use qualified references throughout and test a positive model
and rejected counterexamples. Keep rules declarative. Hosts select trusted
artifacts and allowed rule identities independently of documents.

The [authoring guide](../../packages/method-pack/README.md#author-a-definition)
shows how to author the same definition in YAML. The builder converts it
once. Both encodings share the same archive layout and runtime checks.

PR #290 used the conformance adapter to project the pack into a Rust
definition. A consumer of the published 0.0.2 crate had to implement that
step. The [standalone application](../../tools/method-packs/native-consumer.rs)
now passes the two original files to the public Rust loader, with the
expected coordinate and pin supplied separately. The
[archive proof](../../tools/conformance/rust/src/method_pack.rs) uses
that loader too. It still uses test tooling to read example snapshots
and host policy. Neither Rust executable needs Node or npm at runtime.

The loader accepts the supported 1 and 1.2 module contracts and 1.1 additive
profiles. Supply one source per distinct selected pin, including required
packs. Each file uses the document JSON parser limits, including 4 MiB
and 64 nesting levels. A malformed file produces a diagnostic under
`sources[index].manifest` or `sources[index].definition`. Mismatches use
`pack.mismatch`. Composition retains existing selection and definition
diagnostics. Unknown operator IDs or versions fail loading even for unused
rules. The typed validation API still reports partial coverage for missing
rule support. Successful composition alone grants no permission to run rules.

## Compatibility and release impact

Existing typed Rust registries keep using `compose_modeling_profile`.
The public native byte loader pairs `anarchitects-modeling-metamodel`
0.0.3 with `anarchitects-modeling-core` 0.0.2. The core dependency,
public npm APIs, document format, M3 versions and portable format stay
unchanged. The installed npm 0.1.1 bindings consume the generated definition
as data. [Distribution #291](https://github.com/anarchitects/anarchitecture-modeling/issues/291)
records the first ER ZIP and npm publication and independent consumer checks.

## Reproduce

Use the repository toolchain and Node 24 from the workspace root.

```sh
yarn nx run method-pack-er:test
yarn nx run method-pack-er:binding-check
NX_NO_CLOUD=true node tools/release/preview.mjs /tmp/er-next.json next method-pack-er
```

The cacheable test builds a temporary Cargo application outside the
repository with path dependencies on the two workspace crates. The fresh
binding check loads the original and changed ZIP with the same standalone
executable built against published crates. It also installs their
optional npm wrappers in isolated directories, compares each file with its ZIP
counterpart and runs the same [cases](../../packages/method-pack/er/tests/cases.mjs)
through the workspace Rust runner and the [locked npm pair](../../tools/method-packs/consumer/npm-lock.json).
It exercises the Node-API roots and initializes both WASM exports under
Node with a local file response. Browser hosting is outside this check.
The independent synthetic method in the [v1 corpus](../../fixtures/conformance/v1/inputs.json)
also [builds](../../tools/ci/method-packs.test.mjs) to identical ZIP bytes
from equivalent JSON and YAML using the same JSON formatting.
Its two examples load through the same Rust reader. The test rejects a
mismatched dependency list, stale pin and duplicate JSON keys.

The original disposable YAML fixture added `date`. With dates now in the
definition, the fixture adds the `boolean` domain at semantic version
`1.2.0`, updates references and uses the new domain in a model. The old
definition rejects that domain and cannot satisfy the new pin. No binary
changes between cases. The fixture suffix on the local archive has no
release meaning. New operators require a separate compatibility review
and potentially a metamodel release before a pack relies on them.

The independent Nx preview targets only `method-pack-er`. The workspace
manifest stays private. The [distribution check](../method-pack-release.md)
builds the standalone application with [locked crates.io dependencies](../../tools/method-packs/consumer/Cargo.lock)
and runs the original cases with the locked npm bindings. The earlier checks
used Rust metamodel 0.1.1 and npm metamodel 0.2.1 for the
[relational pack](relational-pack-readiness.md). The [dimensional pack](dimensional-pack-readiness.md)
was first verified with Rust metamodel 0.1.0 and npm metamodel 0.2.0.
ER profile 1 was also verified with the [earlier npm 0.1.1 pair](../../tools/proofs/published/0.1.1/npm-lock.json).
The default release workflow still
targets the existing publishing configuration. Before any distribution,
the capability owner must review the data archive, rights, documentation,
release controls and registry onboarding under the [release policy](../releases.md).
