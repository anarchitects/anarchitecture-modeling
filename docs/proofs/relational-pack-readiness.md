# Relational Method Pack readiness

[Modeling #302](https://github.com/anarchitects/anarchitecture-modeling/issues/302)
defines a portable relational schema for the TA2 operational data store (ODS)
handoff. The [original definition](https://github.com/anarchitects/anarchitecture-modeling/blob/method-pack-relational%400.0.2/packages/method-pack/relational/pack.json)
selects `foundation-relational@1.0.0`, M3 contract `1`, dimension `method`.
For `method-pack-relational@0.0.1`, follow the
[ZIP or npm installation instructions](../../packages/method-pack/relational/README.md#install-relational-001).
Neither distribution requires another Method Pack.
For the workspace definition and its reader requirements, see
[Sales profile 2](#optional-pickup-and-date-columns).

## What crosses the consumer boundary

Use the [Sales snapshot](../../packages/method-pack/relational/examples/customer-orders.json)
and [rule registrations](../../packages/method-pack/relational/tests/consumer.json).
Verify the archive identity and digest, exact semantic pin and complete
assessment before using the model. The [guide](../../packages/method-pack/relational/README.md)
includes the registration code, column domains and limits.

| Consumer decision                         | Information in the model                                                                                                                                                                                            |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Identify a table or column across renames | Preserve model, element and member IDs. Display names and `rel:physical-name` may change independently.                                                                                                             |
| Select a declared identifier              | On Order, `rel:primary` is `[o-region, o-id]`, `rel:business` is `[o-region, o-number]` and `rel:alternate` is `[o-external]`. Preserve order and reject a selected empty role.                                     |
| Resolve a foreign key                     | `line-order` pairs `[l-region, l-order]` with the Order primary key. `order-customer` pairs `[o-region, o-account]` with the Customer business key. Use both endpoint IDs and the exact target constraint and role. |
| Read a view                               | `summary` declares Order and OrderLine inputs and ordered `v-order` and `v-total` outputs. The consumer supplies expressions and joins.                                                                             |

For the TA2 comparison, keep the same pack pin, reviewed snapshot, identity
selection and provider-neutral plan for PostgreSQL and SQL Server. Blueprint
owns the explicit source primary key or business key choice, source context,
version discriminator and history policy. Changing that choice requires a
reviewed mapping. Never infer it from column names or silently substitute
another key. Model derivation, structural and load intent, target SQL and
database execution remain downstream. No provider execution is claimed here.

## Verification on 30 December 2026

The original checks ran from the workspace root with the pinned tools.
The `first` preview applied only before the initial release.
The installed consumers need the registry archives or a populated cache.

```sh
yarn nx run-many -t test binding-check lint --projects=method-pack-relational
node tools/proofs/method-pack-contracts.mjs
node tools/release/preview.mjs /tmp/relational-first.json first method-pack-relational
```

- On macOS ARM64, Rust, Node-API and Node-hosted WASM passed all 59
  [cases](../../packages/method-pack/relational/tests/cases.mjs) and 58
  variant cases. The disposable 1.1.0 definition allows a 512-character
  text column rejected by the original. The same binaries ran both versions.
  The [YAML example](../../packages/method-pack/relational/examples/customer-orders.yaml)
  matched its JSON snapshot. Only the JSON copy entered the ZIP.
- The standalone Rust loader resolved all eight types with metamodel
  0.1.1 and core 0.0.2 from crates.io. The normal Rust assessment uses
  workspace sources. An isolated copy of the conformance runner using those
  locked public crates also passed the 59 original cases. The unpacked
  README example with npm metamodel 0.2.1 and core 0.1.1 returned
  `valid complete`. Reversing the referenced pair returned `invalid complete`
  with `validation.target-group`, despite both columns having the same type.
- The cases check missing, ambiguous and incompatible keys, endpoint
  ownership, view inputs and projections, exact-pin reopen and partial
  coverage for unsupported rules. A rename changes only the name at the
  stable ID. A consistent key reorder changes both the key and its pairing.
  Reordering unrelated collections preserves the comparison result.
- ER and Dimensional checks passed with the refreshed consumer locks.
  The shared regression runner passed 983 checks per npm binding.

## First-release rehearsal on 30 December 2026

The [first-release rehearsal](../method-pack-release.md) in a disposable
clone selected only `method-pack-relational@0.0.1`. Rebuilding and verifying
the ZIP and npm wrapper reproduced their bytes. Editing only the relational
definition selected only its own Nx project. Adding the project and updating
shared test inputs required broader validation.

A separate `next` preview of both npm runtimes and the two existing packs
matched the result on unchanged `857aec9`. It included an existing ER 0.1.0
proposal. Review that history under the [release selection policy](../releases.md#release-selection-and-affected-validation)
before the next ER release. The rehearsal did not version ER.

## Distribution verification

The [GitHub ZIP](https://github.com/anarchitects/anarchitecture-modeling/releases/tag/method-pack-relational%400.0.1)
was published on 30 December 2026. The [npm wrapper](https://www.npmjs.com/package/@anarchitects/method-pack-relational/v/0.0.1)
followed on 1 January 2027 using the [original candidate](https://github.com/anarchitects/anarchitecture-modeling/issues/302#issuecomment-8236269664)
from the same tagged source. The published archives retain the original guide.

The [anonymous installation check](https://github.com/anarchitects/anarchitecture-modeling/issues/356#issuecomment-8280580778)
matched all six portable files byte for byte, including the manifest,
definition and example. Node-API and Node-hosted WASM each passed 59 cases.
With npm Workbench 0.0.1, Metamodel 0.2.1 and Core 0.1.1, the ZIP and npm
installations produced identical projections of the Sales snapshot with
22 entities and eight palette entries.

## Optional pickup and date columns

[Issue #390](https://github.com/anarchitects/anarchitecture-modeling/issues/390)
adds [Sales profile 2](../../packages/method-pack/relational/README.md#sales-profile-2).
The original target-group rule compares type IDs at every position.
Allowing nulls on the existing integer type would weaken the primary key.
The additional fixed-pair operator lets the pack declare one nullable
integer source type and one required integer target type. The original
rule still checks required references, including mixed integer and code
pairs. The model describes column nullability and leaves partially null
row handling unspecified.

Run from the root with the Relational 0.0.2 release tag available.

```sh
yarn nx run-many -p method-pack-relational -t test npm-stage lint
yarn nx run-many -t node-build wasm-build -p 'modeling-*-node' 'modeling-*-wasm'
node tools/proofs/relational-readback.mjs
```

The [workspace check](../../tools/proofs/relational-readback.mjs) uses
the staged data with local Node-API and Node-hosted WASM builds. It checks
the optional single and composite references, required keys, date metadata,
guarded rejection without mutation and stable identities after reopening.
It also projects the original profile using the exact definition from
the release tag and rejects silently substituting the newer pack.

The [published Metamodel releases](https://github.com/anarchitects/anarchitecture-modeling/issues/390#issuecomment-8309784325)
provide the new operator in Rust 0.1.4 and npm 0.2.4. The Method Pack
consumer locks select those versions. Workbench 0.0.1 still embeds
Rust Metamodel 0.1.1. It rejects the `order-store` checkpoint with
`validation.unsupported-rule` even with the new npm reader installed.

Before distributing profile 2, pin a published Workbench carrying the
new operator and its exact runtime tuple, then pass
`yarn nx run method-pack-relational:binding-check` against those public
packages. The workspace proof is independent of this release check.
