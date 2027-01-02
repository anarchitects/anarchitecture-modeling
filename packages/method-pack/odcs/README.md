# Modeling data contracts for ODCS v3.2.0

This independent Method Pack models an order-line feed using a subset of
Bitol's [Open Data Contract Standard](https://bitol.io/odcs/) (ODCS).
The feed declares that product codes must have zero nulls and that delivery
latency should be two hours. Validating the model checks those declarations.
Measuring the feed requires a separate data quality and monitoring system.

For catalogue display, look for the optional `coverage.json` in the ZIP
or the npm `./coverage` export. Check both pins as described in the
[coverage guide](https://github.com/anarchitects/anarchitecture-modeling/blob/main/packages/method-pack/README.md#catalogue-coverage).

## Read the snapshot

The portable ZIP contains a format 1 manifest, one `pack.json` definition
and `examples/order-lines.json`, a Modeling Foundation document snapshot.
The optional npm wrapper exposes the same data at the package root and
`./examples/order-lines`. No sibling pack, executable rule or binding ships
with the definition.

| Model type                   | Meaning in this example                                                                                                                            |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `odcs:contract`              | `orders-vendor-feed` represents a DataContract. It pins `apiVersion` to `v3.2.0` and records contract version `1.0.0` as a string.                 |
| `odcs:schema`                | The table `order_lines` references the contract.                                                                                                   |
| `odcs:property`              | The table owns `line_id` (integer, BIGINT), `product_code` (string, VARCHAR(32)) and optional `weight_kg` (number, DECIMAL(12,3)).                 |
| `odcs:quality`               | A library check targets the property ID `sku`. Its metric is `nullValues` with `mustBe` equal to zero. Renaming the field preserves the reference. |
| `odcs:sla`                   | The contract owns a latency objective with a numeric value and unit `h`.                                                                           |
| `odcs:team` and `odcs:owner` | The Dispatch team references the contract and owns a member with a username and role `owner`.                                                      |

The logical type of `weight_kg` is the string `number`. This lets the contract
describe fractional weights such as 1.25 kg without converting them to integers.
Changing only that declaration to `string` produces one semantic difference at
`members/weight/properties/odcs:logical-type`. The pack never reads the weights.

Use stable IDs for references and comparisons. In the revision exercise,
contract version `1.1.0` tightens the latency target to one hour. The semantic
diff contains just the version on `orders-vendor-feed` and the value on
`delivery-delay`. Deciding whether a change is compatible belongs to the
consumer. Contract revisions leave the semantic pack pin, standard version
and independently versioned distribution unchanged.

## Open the contract document

The optional `workbench.json` (npm `./workbench`) selects
`order-lines-profile@1` with `foundation-odcs@1.1.0`. Use the
[format 2 procedure](https://github.com/anarchitects/anarchitecture-modeling/blob/main/packages/method-pack/README.md#document-and-topology-defaults)
with Workbench 0.0.1. The released 0.0.3 example also works without the file.

Start at `orders-vendor-feed`, version `1.0.0`. Keep the ODCS specification
version `v3.2.0` separate. Follow the table's contract reference and group
field rows by their owner. The field grid exposes logical type, physical
type and requiredness. The current pack has no field description property.
Leave descriptions unavailable. No foreign keys are declared.

Select the zero-null rule and navigate to `sku`. Rename the field to
`item_code` and change the delivery target to one hour. Reopen the edited
document. The rule still points to the same field. Show the two changes
beside the field name and the objective value. The Dispatch team and its
owner remain available in their own sections. An unresolved target belongs
beside the quality rule, with the original ID and diagnostic.

## Select the definition

Keep the [0.0.1 distribution](https://github.com/anarchitects/anarchitecture-modeling/releases/tag/method-pack-odcs%400.0.1)
for documents pinned to `foundation-odcs@1.0.0`. That definition accepts
`integer` and `string`. To use `number`, explicitly select
`foundation-odcs@1.1.0` with pack contract `1`, load the matching definition
and reassess the snapshot. The selection does not change the ODCS standard
version or the feed's contract version.

## Check the model

Use the reviewed ZIP's expected identity, artifact version and digest to
verify it before unpacking. The example uses Node 24 and the public npm
metamodel 0.2.1 with core 0.1.1. In a clean directory with the unpacked files,
run the following commands.

```sh
npm init -y
npm install --ignore-scripts --save-exact @anarchitects/modeling-core@0.1.1 @anarchitects/modeling-metamodel@0.2.1
```

Save this as `validate.mjs` next to `pack.json` and run `node validate.mjs`.

```js
import assert from 'node:assert/strict';
import pack from './pack.json' with { type: 'json' };
import snapshot from './examples/order-lines.json' with { type: 'json' };
import { validateModel } from '@anarchitects/modeling-metamodel';

const pin = { id: 'foundation-odcs', version: '1.1.0', contractVersion: '1' };
const { model, profile, constraints, extensions } = snapshot;
assert.deepEqual(profile.selections, [{ dimension: 'method', pack: pin }]);
const result = validateModel({
  model,
  profile,
  constraints,
  extensions,
  registry: [pack],
  rules: [],
});
console.log(result.status, result.semantics);
if (result.status !== 'valid' || result.semantics !== 'complete') {
  console.error(result.diagnostics);
  process.exitCode = 1;
}
```

Expect `valid complete`. Change the quality reference from `sku` to
`duty-lead` in a copy. The owner exists but cannot be a quality rule's
property target. Expect `invalid complete` and `validation.reference-target`.

For Rust, use metamodel 0.1.1 with core 0.0.2. Call
[`load_method_packs`](https://docs.rs/anarchitects-modeling-metamodel/0.1.1/anarchitects_modeling_metamodel/fn.load_method_packs.html)
with the exact method selection above and verified manifest and definition
bytes. Assess the model separately with the loaded definition and no extra
validation rules.

## Scope and provenance

The released [v3.2.0 specification](https://github.com/bitol-io/open-data-contract-standard/releases/tag/v3.2.0)
and [schema](https://github.com/bitol-io/open-data-contract-standard/blob/f0bdad95346905d500be5ef4b2c2d9b1d95223b7/schema/odcs-json-schema-v3.2.0.json)
are the reference. The Bitol contributors publish the standard under
[Apache-2.0](https://github.com/bitol-io/open-data-contract-standard/blob/f0bdad95346905d500be5ef4b2c2d9b1d95223b7/LICENSE).
The definitions, text and synthetic data here are original Apache-2.0
materials. The names identify the standard. No upstream schema, examples
or logos are included. No affiliation, endorsement or certification is claimed.

Complete assessment covers this pack's declared model constraints only.

- The profile supports tables, `integer`, `number` and `string` properties,
  one form of null-count rule, and latency values of 1, 2, 4, 8 or 24 hours.
  Property physical types are opaque strings. The pack does not parse SQL
  types or check logical and physical type compatibility.
- ODCS allows omissions that this profile rejects. Declare `physicalType`
  as `table` on the schema and supply both `physicalType` and a boolean
  `required` for each property. If a source omits these, preserve the gap
  and obtain the missing declarations before modeling it with this pack.
  Do not infer a storage type or turn missing requiredness into `false`.
  The example explicitly declares `weight_kg` optional.
- Required values, member ownership and typed references are checked on
  objects present. The definition does not enforce a single root, minimum
  object counts, a complete team roster, ID spelling or version progression.
  References resolve within the model. There is no external catalog,
  identity, product or cross-contract resolution.
- An ODCS interchange document needs separate schema validation. The
  snapshot cannot be submitted directly to an ODCS validator. There is no
  general importer or exporter, nested schema support, server mapping,
  extension preservation, executable SQL or custom quality evaluation.
  Policy decisions, owner verification and SLA compliance remain external.
