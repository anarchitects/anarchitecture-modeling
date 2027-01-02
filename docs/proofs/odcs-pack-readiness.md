# ODCS Method Pack verification

[Modeling #277](https://github.com/anarchitects/anarchitecture-modeling/issues/277)
covers a subset of the released [Open Data Contract Standard v3.2.0](https://github.com/bitol-io/open-data-contract-standard/releases/tag/v3.2.0).
Use the [pack guide](../../packages/method-pack/odcs/README.md) for the
supported vocabulary, limits and a runnable consumer. The pack describes
contract terms. It has no access to production data or evidence of delivery.

### Cite the standard

Bitol (2025). [Open Data Contract Standard (ODCS)](https://bitol-io.github.io/open-data-contract-standard).
LF AI & Data Foundation. Bitol supplies the [ODCS2025 BibTeX entry](https://github.com/bitol-io/open-data-contract-standard/blob/f0bdad95346905d500be5ef4b2c2d9b1d95223b7/README.md#citation).
The reference version for this pack is v3.2.0.

## Which checks apply?

| Input                                                                              | Check                                                                                 | Example result                                                                                                                                                                          |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Interchange fixture](../../packages/method-pack/odcs/tests/order-lines.odcs.json) | Released JSON Schema, draft 2019-09                                                   | Both contract versions and a 120-minute variant pass. Wrong kind, `VARCHAR` as a logical type and an absent SLA value fail.                                                             |
| [Document snapshot](../../packages/method-pack/odcs/examples/order-lines.json)     | Core integrity and the [pinned definition](../../packages/method-pack/odcs/pack.json) | Two hours passes. The narrower pack rejects minutes. A missing quality target fails core integrity before semantics run. A reference to the owner fails the pack's property type check. |
| Actual feed, external references and evidence                                      | Downstream systems                                                                    | No null counts or latency are measured. No policy, product link, identity or revision compatibility is evaluated.                                                                       |

The [cases](../../packages/method-pack/odcs/tests/cases.mjs) project the synthetic
model into the fixture's exact fields and compare both the original and revised
documents. This catches disagreement between the two representations. Only
the Modeling snapshot is round-tripped through the public checkpoint codec.
The projection is test code for one example. It does not provide general ODCS
interchange or preserve arbitrary input fields.

## Numeric properties under the new pin

For [#344](https://github.com/anarchitects/anarchitecture-modeling/issues/344)
we checked the [0.0.1 ZIP](https://github.com/anarchitects/anarchitecture-modeling/releases/tag/method-pack-odcs%400.0.1)
(SHA-256 `22aaa84a1ecd6fc8b4ba8d496ad9a334cef07483dab0d988c0f1193f9961666b`)
against the local definition using crates.io core 0.0.2 and metamodel
0.1.1, then repeated the comparison on Node-API and Node-hosted WASM.
Load each definition with its exact selection and pack contract `1`. Start with the
released snapshot and change only `line-key`'s logical type, keeping `BIGINT`.

| Selection               | Original `integer` | Substituted `number`                                              |
| ----------------------- | ------------------ | ----------------------------------------------------------------- |
| `foundation-odcs@1.0.0` | Valid              | Structure valid, `validation.scalar-value` at `odcs:logical-type` |
| `foundation-odcs@1.1.0` | Valid              | Valid                                                             |

On both npm bindings, supplying only the other definition gave `missing-pack`.
The only definition changes are the pin, its internal references and the
additional permitted value. The new snapshot also includes `weight_kg`.
The tests require exactly one semantic difference for each independent
edit, `integer` to `number` on `line-key` and `number` to `string` on `weight`.

Both edits pass the ODCS schema. So does omitting `physicalType` and
`required` on the weight. The pack requires each declaration independently
and reports `validation.required-property` when either is missing. Preserve
unknown metadata until the source supplies it.

## Reproduce the schema check

At implementation entry on 31 December 2026 the latest stable tag was
`v3.2.0`, commit `f0bdad95346905d500be5ef4b2c2d9b1d95223b7`.
The [versioned schema](https://github.com/bitol-io/open-data-contract-standard/blob/f0bdad95346905d500be5ef4b2c2d9b1d95223b7/schema/odcs-json-schema-v3.2.0.json)
has SHA-256 `edb41f33ec46e84780e99872ab2bd67f074959d2bf3e9c9fc54e61f8982b0d93`.
The [check](../../packages/method-pack/odcs/tests/schema.py) rejects different
bytes before validating any contract. Use an isolated environment outside
the repository. Run from the workspace root with Python 3.13.

```sh
work=$(mktemp -d)
python3 -m venv "$work/venv"
"$work/venv/bin/python" -m pip install jsonschema==4.25.1
curl -fsSL https://raw.githubusercontent.com/bitol-io/open-data-contract-standard/f0bdad95346905d500be5ef4b2c2d9b1d95223b7/schema/odcs-json-schema-v3.2.0.json -o "$work/schema.json"
"$work/venv/bin/python" packages/method-pack/odcs/tests/schema.py "$work/schema.json"
```

This separate proof needs no runtime dependency or network access during
model assessment. It checks six valid documents and three failures by keyword
and path. Neither the schema nor the Python validator is bundled.
The reference material is
[Apache-2.0](https://github.com/bitol-io/open-data-contract-standard/blob/f0bdad95346905d500be5ef4b2c2d9b1d95223b7/LICENSE).
Use Bitol and ODCS descriptively under the [Linux Foundation usage guidelines](https://www.linuxfoundation.org/legal/tm-usage).
Review naming and rights again before distribution. The project claims no
certification or endorsement.

## Verify the portable artifact

```sh
yarn nx run-many -t test binding-check lint --projects=method-pack-odcs
```

For #344 on macOS ARM64, the local `1.1.0` pack and the disposable
`1.2.0-fixture.1` variant each passed 44 cases on Rust, Node-API and
Node-hosted WASM. Only the disposable variant accepts `date`. The same
published runtime versions listed below loaded the new pack. The unpacked
guide and wrong-target control returned the expected results, and a fresh
build reproduced the ZIP byte for byte.

For a subsequent distribution, run the [release preview](../method-pack-release.md)
in `next` mode after committing the change. The semantic pin does not
determine the Nx artifact version.

## First release evidence (#277)

On macOS ARM64, the original and disposable variant each passed 37 cases
on workspace Rust, published Node-API and Node-hosted WASM. The standalone
Rust consumer loaded all seven types with crates.io metamodel 0.1.1 and
core 0.0.2. The npm checks used metamodel 0.2.1 and core 0.1.1. The unpacked
guide example returned `valid complete` and the wrong-target control returned
`invalid complete` with `validation.reference-target`.

- Contract version `1.1.0` changes the version and latency from two hours
  to one. Reordering elements and members leaves the exact diff unchanged.
  A field rename keeps its ID and quality reference. A repeated dangling
  reference produces the same diagnostic.
- The first proof used `foundation-odcs@1.1.0` for a disposable `date`
  fixture that was never published. The original `1.0.0` definition
  rejected `date` and could not satisfy the fixture's pin.
- The [YAML snapshot](../../packages/method-pack/odcs/examples/order-lines.yaml)
  matched the JSON snapshot. Rebuilding the ZIP reproduced its bytes. The
  npm wrapper contained the same portable files. A definition-only change
  selected only `method-pack-odcs`. The first-release preview selected only
  that project, from workspace version `0.0.0` to `0.0.1`.

These checks cover local artifacts. Distribution is a separate
[release decision](../method-pack-release.md).
