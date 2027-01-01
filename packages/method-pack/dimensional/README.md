# Dimensional modeling

This independent Method Pack describes a small sales star schema using
a bounded subset of Kimball dimensional modeling. In the portable ZIP, start with
`manifest.json` for the artifact identity, `pack.json` for the M3 definitions
and `examples/order-line.json` for a complete model. The semantic selection is
`foundation-dimensional@1.0.0`, contract `1`, in the `method` dimension.
The ZIP format is version 1. No sibling pack is required.

For catalogue display, look for the optional `coverage.json` in the ZIP
or the npm `./coverage` export. Check both pins as described in the
[coverage guide](https://github.com/anarchitects/anarchitecture-modeling/blob/main/packages/method-pack/README.md#catalogue-coverage).

## Read the order-line example

One Sale represents **one line of one sales order**. The ordered grain fields
are Order number and Line number. Quantity counts items and Net sales records
EUR. Both declare `sum`. The definition also admits `non-additive` measures.
These declarations describe intent. Consumers decide which aggregations
are valid for their data, units and selected dimensions.

| Fact role     | Relationship  | Dimension | Lookup member  | Business identifier |
| ------------- | ------------- | --------- | -------------- | ------------------- |
| Sold to       | `ref-buyer`   | Customer  | `customer-key` | Customer number     |
| Product sold  | `ref-item`    | Product   | `product-key`  | Product code        |
| Order date    | `ref-ordered` | Date      | `date-key`     | Calendar day        |
| Shipment date | `ref-shipped` | Date      | `date-key`     | Calendar day        |

The two dates use distinct roles and references to one dimension. The
example describes orders with shipment dates. It supplies no rule for
an unknown date or multiple shipments per line. Customer's model ID
`customer` survives a rename. Its business identifier is an attribute
group. Its surrogate key is a separate member. Physical column names and
key generation belong to the consumer.

## Validate a reviewed ZIP with Node 24

Verify the archive identity and digest before unpacking it. In an empty
directory, unpack the ZIP and install the public metamodel.

```sh
npm init -y
npm install --ignore-scripts --save-exact @anarchitects/modeling-metamodel@0.2.0
```

Save the following as `validate.mjs` next to `pack.json` and run
`node validate.mjs`. Expect `valid complete`. The host supplies the exact
pin and allowed rules independently of the files.

```js
import pack from './pack.json' with { type: 'json' };
import snapshot from './examples/order-line.json' with { type: 'json' };
import { validateModel } from '@anarchitects/modeling-metamodel';

const pin = {
  id: 'foundation-dimensional',
  version: '1.0.0',
  contractVersion: '1',
};
const register = (id, operator) => ({
  pack: pin,
  rule: { id, version: '1.0.0', operator: { id: operator, version: '1' } },
});
const { model, profile, constraints, extensions } = snapshot;
const result = validateModel({
  model,
  profile,
  constraints,
  extensions,
  registry: [pack],
  rules: [
    register('dim:fact-structure-shape', 'foundation:member-group'),
    register('dim:dimension-identity-shape', 'foundation:member-group'),
    register('dim:key-pair-shape', 'foundation:endpoint-member-groups'),
    register(
      'dim:reference-membership-shape',
      'foundation:member-reference-role',
    ),
  ],
});
console.log(result.status, result.semantics);
if (result.status !== 'valid' || result.semantics !== 'complete') {
  console.error(result.diagnostics);
  process.exitCode = 1;
}
```

To see why the two date roles matter, change the `dim:via` value on the
`shipped` member from `ref-shipped` to `ref-ordered` in a disposable copy
of the example. Run the same script again. Both links connect Sale to Date,
but only one has `shipped` as its source member. Expect `invalid complete`
and `validation.member-reference-role` on `shipped`.

For native Rust use `anarchitects-modeling-metamodel` 0.1.0 with core
0.0.2. Pass the original manifest and definition bytes to
[`load_method_packs`](https://docs.rs/anarchitects-modeling-metamodel/0.1.0/anarchitects_modeling_metamodel/fn.load_method_packs.html)
with the reviewed artifact coordinate and semantic pin. Register the four
rules above when assessing the model. The npm bindings use core 0.1.1.
For WASM initialize the public `/wasm` entries before synchronous calls.

## Structural checks and limits

- Each fact requires a grain string and distinct, nonempty groups of grain
  fields, measures and dimension roles. A string can be empty or inaccurate.
  Review the statement against the fields and the mapped input.
- Each dimension declares an ordered business identifier and a single
  surrogate lookup member. Each role points through `dim:via` to a
  `dim:reference` relationship from a fact to a dimension. A relationship
  pairs one fact-owned role with one dimension-owned surrogate key.
- Each role needs a `dim:reference-membership` binding. The runtime checks
  that the role is the source member of the exact relationship it names.
  When mapping a join, check that the intended dimension was selected and
  that the target member equals its declared lookup key. Ownership and
  type checks alone allow another surrogate on the same dimension.
- The pack does not enforce row uniqueness, history, conformed dimensions,
  additivity across queries or referential integrity in data. It supplies no
  transformation, DDL, loading algorithm or vendor-specific behavior.

Preserve exact pins with stored models. Review definition changes and compare
snapshots before migration. A reader must support every selected operator.
Reject partial coverage and retain the prior pack for rollback.

## Scope and provenance

Original Modeling Foundation definitions and synthetic sales data under
Apache-2.0. The bounded scope draws on general dimensional concepts described
in the [Kimball Group's star schema overview](https://www.kimballgroup.com/data-warehouse-business-intelligence-resources/kimball-techniques/dimensional-modeling-techniques/star-schema-olap-cube/).
No external examples, diagrams or training content are included.
[Scope and review](https://github.com/anarchitects/anarchitecture-modeling/issues/273)
cover this subset only. No independent validation, certification or endorsement is claimed.
