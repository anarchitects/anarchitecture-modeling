# A data-only ER pack on the shared metamodel

[ER #271](https://github.com/anarchitects/anarchitecture-modeling/issues/271)
drives the first [runtime #275](https://github.com/anarchitects/anarchitecture-modeling/issues/275)
check. The [Customer–Order example](../../packages/method-pack/er/README.md)
uses the existing Rust operations in modeling-metamodel above modeling-core.
Neither runtime depends on the pack. No public API or runtime dependency changed.

## What the proof covers

| Step               | Existing public operations                                                | Evidence and limits                                                                                                                                                                                                                                                                                      |
| ------------------ | ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Supply definitions | `compose_modeling_profile` / `composeModelingProfile`                     | Caller supplies an exact registry and profile. Missing or duplicate registration, wrong version, future contract, unresolved owner, inverted role bounds, collisions, unselected dependencies and conflicts fail. A matching explicit dependency succeeds.                                               |
| Resolve types      | `resolve_type_definition` / `resolveTypeDefinition`                       | Resolve each kind and namespaced ID against the selected pack. Entity owners, endpoint pairs, required properties and permitted scalar values express the dialect.                                                                                                                                       |
| Check the model    | `validate_model`, `assess_document` / `validateModel`, `assessDocument`   | The trusted rule binds `foundation:member-group@1`. Missing, foreign or duplicate members, empty keys, missing roles, impossible multiplicity and dangling ends have specific diagnostics. Missing or unknown operators yield unsupported, partial coverage. Composition alone cannot certify semantics. |
| Compare            | `compare_document_snapshots` / `compareDocumentSnapshots`                 | Renaming Customer to Client changes only the name at element ID `e1`. Reordering the element array produces the same complete comparison.                                                                                                                                                                |
| Persist            | `encode_document`, `decode_document` / `encodeDocument`, `decodeDocument` | The decoded checkpoint equals the original, including exact selections and constraint references. The caller retains the registry and supplies it on reopen.                                                                                                                                             |

The supported multiplicities are a closed vocabulary of strings. Checking
arbitrary bounds or business records would be a different requirement.
The runtime also supports ordered endpoint member groups for mappings.
This example needs only an entity-local identifier. No new operator is needed.

## Authoring and loading

Author one [definition](../../packages/method-pack/er/pack.json) per semantic
pin using the public M3 contract. For this proof the portable asset is UTF-8
JSON matching `ModelingPackDefinition`. Declare dependencies and conflicts
explicitly, use qualified references throughout and test a positive model
and rejected counterexamples. Keep rules declarative. Hosts select trusted
artifacts and allowed rule identities independently of documents.

YAML can be an upstream authoring choice. This fragment represents the
example profile's pack selection before conversion to JSON.

```yaml
dimension: method
pack:
  id: foundation-er
  version: '1.0.0'
  contractVersion: '1'
```

A YAML build would keep a single editable source, reject duplicate keys,
custom tags, aliases and non-JSON values, preserve string versions and
multiplicities, and run these same checks on generated JSON. The ER project
currently builds from JSON. It has no YAML loader.

The [archive guide](../../packages/method-pack/README.md) describes the
versioned ZIP, example paths and independent npm staging. The
[native consumer](../../tools/conformance/rust/src/method_pack.rs) reads the
unpacked manifest, matches the caller's artifact coordinate and semantic pin,
and projects JSON through the [existing adapter](../../bindings/portable/metamodel/wire/mod.rs).
It uses the shared Rust crate for profile composition and strict assessment.
The native command needs neither Node nor an npm installation. This repository
example leaves ZIP extraction and trust with the host. The projection is
development tooling and adds no JSON parser to the published crate.

## Reproduce

Use the repository toolchain and Node 24 from the workspace root.

```sh
yarn nx run method-pack-er:test
yarn nx run method-pack-er:binding-check
NX_NO_CLOUD=true node tools/release/preview.mjs /tmp/er-first.json first method-pack-er
```

The cacheable test reads the ZIP through a native consumer built against
the workspace Rust crates (0.0.2 baseline). The fresh binding check tests both
the original and changed ZIP with the same executable. It also installs their
optional npm wrappers in isolated directories, compares each file with its ZIP
counterpart and runs the same [cases](../../packages/method-pack/er/tests/cases.mjs)
through the native executable and the integrity-pinned [npm 0.1.1 pair](../../tools/proofs/published/0.1.1/npm-lock.json).
It exercises the Node-API roots and initializes both WASM exports under
Node with a local file response. Browser hosting is outside this check.
The independent synthetic method in the [v1 corpus](../../fixtures/conformance/v1/inputs.json)
also [builds twice](../../tools/ci/method-packs.test.mjs) to identical ZIP bytes.
Its two examples load through the same Rust reader. The test rejects a
mismatched dependency list, stale pin and duplicate JSON keys.

A disposable second archive adds the `date` domain at semantic version
`1.1.0`, updates references and uses the new domain in a model. The old
definition rejects that domain and cannot satisfy the new pin. No binary
changes between cases. The fixture suffix on the local archive has no
release meaning. New operators require a separate compatibility review
and potentially a metamodel release before a pack relies on them.

The independent Nx preview targets only `method-pack-er`. The workspace
manifest stays private at `0.0.0`. The default release workflow still
targets the existing publishing configuration. Before any distribution,
the capability owner must review the data archive, rights, documentation,
release controls and registry onboarding under the [release policy](../releases.md).
