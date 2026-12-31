# Bitol ODPS Method Pack verification

[Modeling #278](https://github.com/anarchitects/anarchitecture-modeling/issues/278)
models two products connected by an order-line feed. The [guide](../../packages/method-pack/odps/README.md)
covers the supported subset of [Bitol Open Data Product Standard v1.1.0](https://github.com/bitol-io/open-data-product-standard/releases/tag/v1.1.0).
The release tag resolved to `04995037fc003ead1da27f65a40a09eb0664b591`
on 31 December 2026. The Open Data Product Initiative specification and
roadmap proposals are outside scope. Bitol's reference material is
[Apache-2.0](https://github.com/bitol-io/open-data-product-standard/blob/04995037fc003ead1da27f65a40a09eb0664b591/LICENSE).
The names identify the standards under the [Linux Foundation usage guidelines](https://www.linuxfoundation.org/legal/tm-usage).
No affiliation or certification is claimed.

## What resolves where?

| Input                                                                                                     | Evidence                                                                                                                                                                     | Limit                                                                                                                                                                         |
| --------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Modeling snapshot](../../packages/method-pack/odps/examples/dispatch.json)                               | The `orders-in` input resolves to `orders-out` on product `sales`. The output resolves to the local `orders-vendor-feed` contract identity.                                  | The document cannot establish whether an external contract exists.                                                                                                            |
| [ODPS interchange fixture](../../packages/method-pack/odps/tests/dispatch.odps.json)                      | The downstream projection matches every field in the fixture. The input and the output dependency carry the same contract ID and version.                                    | The schema rejects an absent dependency version but accepts unknown IDs and versions.                                                                                         |
| [ODCS ZIP](https://github.com/anarchitects/anarchitecture-modeling/releases/tag/method-pack-odcs%400.0.1) | An independent host check finds the input identity `orders-vendor-feed`, version `1.0.0`, API `v3.2.0` in the published snapshot. An unknown ID or version fails this match. | No external source is supplied for the synthetic `dispatch-batches` output. There is no catalog lookup, contract compatibility assessment, policy decision or delivery check. |

The [cases](../../packages/method-pack/odps/tests/cases.mjs) distinguish a
missing required property from a dangling reference. Core integrity stops
a dangling reference before pack validation. A valid ID of the wrong type
reaches the pack and fails with `validation.reference-target`. Missing
registration gives partial coverage. Repeated assessments of the same
dangling link give identical diagnostics.

The [product information guide](https://github.com/bitol-io/open-data-product-standard/blob/04995037fc003ead1da27f65a40a09eb0664b591/docs/product-information.md)
calls for at least one output. The schema accepts omission. The registered
member-group rule enforces at least one output and one owner on each product.
The fixture projection follows the supplier through the source output and
checks the consumer input belongs to Dispatch. These last two fixture checks
are separate from generic model validation.

## Reproduce the checks

Use the repository toolchain from the root. The two downloaded inputs are
used only by the separate [schema and identity proof](../../packages/method-pack/odps/tests/schema.py).
It verifies both SHA-256 digests before reading their content. The schema
is draft 2019-09 with digest `b7eae1af15b3c6b18e5dffaa2119212acb38ec73286933c76d16c8712e0d90d1`.

```sh
work=$(mktemp -d)
python3 -m venv "$work/venv"
"$work/venv/bin/python" -m pip install jsonschema==4.25.1
curl -fsSL https://raw.githubusercontent.com/bitol-io/open-data-product-standard/04995037fc003ead1da27f65a40a09eb0664b591/schema/odps-json-schema-v1.1.0.json -o "$work/schema.json"
curl -fsSL https://github.com/anarchitects/anarchitecture-modeling/releases/download/method-pack-odcs%400.0.1/method-pack-odcs-0.0.1.zip -o "$work/odcs.zip"
"$work/venv/bin/python" packages/method-pack/odps/tests/schema.py "$work/schema.json" "$work/odcs.zip"
yarn nx run-many -t lint test binding-check --projects=method-pack-odps
```

On macOS ARM64, workspace Rust, published Node-API and Node-hosted WASM
each passed 43 original and 43 variant cases. The disposable semantic pin
`foundation-odps@1.1.0` adds the retired status. The original definition
rejects that status and cannot satisfy the new pin. No binaries changed.

A port rename preserves the downstream projection. A contract version
change appears once in the semantic diff and reaches both interchange
references. Reordering elements, members and bindings preserves that diff.
The public codec round-trips the complete checkpoint. The projection is
test code for this example and offers no general ODPS interchange support.

The standalone loader resolved five types with crates.io metamodel 0.1.1
and core 0.0.2. The unpacked guide passed with npm metamodel 0.2.1 and core
0.1.1. The YAML example matched the JSON snapshot, a clean ZIP rebuild
matched byte for byte and the staged npm wrapper exposed those same files.
The first-release preview selected only `method-pack-odps` at `0.0.1`.
