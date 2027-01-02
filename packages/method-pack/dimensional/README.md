# Dimensional modeling

This Method Pack models sales transactions and daily stock snapshots.
It uses a bounded subset of Kimball dimensional modeling. The semantic
selection is `foundation-dimensional@1.1.0`, contract `1`, in the `method`
dimension. No sibling pack is required.

In a verified format 1 ZIP, read `manifest.json` for artifact identity and
`pack.json` for definitions. The npm root exposes the same definition.
Check the artifact and semantic pins before displaying the optional
[catalogue summary](https://github.com/anarchitects/anarchitecture-modeling/blob/main/packages/method-pack/README.md#catalogue-coverage)
from `coverage.json` or `./coverage`.

## Read the retail constellation

Open `examples/retail.json` or the npm export `./examples/retail`.
Both facts use the same Product, Store and Date elements and lookup keys.
Customer applies only to sales.

| Fact                  | What one row represents                                           | Ordered grain components                          |
| --------------------- | ----------------------------------------------------------------- | ------------------------------------------------- |
| FactSales             | One order line attributed to the store that accepted the order    | Order number and Line number                      |
| FactInventorySnapshot | One closing stock observation per product, store and snapshot day | Stocked product, Stock location and Snapshot date |

Two order lines can have the same customer, product, store and dates.
Order date and Promised delivery date play distinct roles against one Date
dimension. Neither identifies a line in this example. If order numbers
restart daily, select the existing Order date role alongside Order number
and Line number and revise the grain statement together. The promised
date stays independent.

**Declare grain explicitly.** Write what one fact row means in `dim:grain`.
Bind `dim:grain-members` in the fact's `dim:fact-structure` constraint.
Each entry references an existing fact-owned `dim:grain-field` (for example
a transaction identifier) or `dim:dimension-role`. For inventory, reuse
`stocked`, `location` and `as-of` directly from `dim:roles`. Do not copy
dimension keys into extra fields. Use an empty members array if the
structured components are unknown. Omitting the role itself is invalid.
The host should flag an empty or ambiguous statement for human review.
No physical primary key or uniqueness claim follows from the selection.

Sales declares quantities, gross sales, discounts, net sales and cost as
sums. Compute the margin ratio from aggregate amounts, with zero net sales
undefined. Never sum the ratios. Units on hand are semi-additive. The
`dim:additive-over` list names the Product and Store roles. Adding closing
balances across days would count stock repeatedly. `dim:calculation` is
descriptive text and must never be executed.

## Project the retail views

The optional `workbench.json` (npm `./workbench`) selects only
`examples/retail.json` and its exact `retail-constellation@1` profile.
Follow the [Workbench overview procedure](https://github.com/anarchitects/anarchitecture-modeling/blob/main/packages/method-pack/README.md#optional-workbench-overview)
with Workbench 0.0.1. Use the plain snapshot without the companion.
Apply the companion only to a new example session. Preserve saved views.

Choose `sales-star` or `inventory-star` for one fact, `constellation` for
both, or `details` for table-like cards. In the detail view use projected
members and constraint roles to show identifiers, measures and role
bindings. The reference label comes from `dim:role-label`. Resolve links
by identity even when labels change. The views share one model and make
no physical column or foreign key decisions.

Supply these host theme tokens for a white canvas. These colors are an
Anarchitects convention. Hosts may remap them without editing the model.

| Role              | Fill                         | Outline                         | Text                         |
| ----------------- | ---------------------------- | ------------------------------- | ---------------------------- |
| Fact rectangle    | `dim:fact-fill` #15365F      | `dim:fact-outline` #15365F      | `dim:fact-text` #FFFFFF      |
| Dimension ellipse | `dim:dimension-fill` #D8EEDB | `dim:dimension-outline` #23573A | `dim:dimension-text` #173B27 |
| Reference         | —                            | `ink` #182736                   | `ink` #182736                |

Keep explicit labels, distinct shapes and the measurement and lookup
icons on detail cards. Check actual text contrast of at least 4.5 to 1
and graphic contrast of at least 3 to 1 in the rendered host.

## Read the order-line example

The smaller `examples/order-line.json` remains the npm `./example` export.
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
npm install --ignore-scripts --save-exact @anarchitects/modeling-metamodel@0.2.2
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
  version: '1.1.0',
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

Repeat with `./examples/retail.json`. In a disposable copy replace
`stocked` in the inventory grain with `sold`. Both point at Product,
but `sold` belongs to Sales. Expect `validation.member-owner`.

In the smaller order-line example, change the `dim:via` value on the
`shipped` member from `ref-shipped` to `ref-ordered` in a disposable copy
of the example. Run the same script again. Both links connect Sale to Date,
but only one has `shipped` as its source member. Expect `invalid complete`
and `validation.member-reference-role` on `shipped`.

For native Rust use `anarchitects-modeling-metamodel` 0.1.2 with core
0.0.2. Pass the original manifest and definition bytes to
[`load_method_packs`](https://docs.rs/anarchitects-modeling-metamodel/0.1.2/anarchitects_modeling_metamodel/fn.load_method_packs.html)
with the reviewed artifact coordinate and semantic pin. Register the four
rules above when assessing the model. The npm bindings use core 0.1.1.
For WASM initialize the public `/wasm` entries before synchronous calls.

## Coverage by semantic version

| Technique               | 1.0.0                                                                            | 1.1.0 and remaining limits                                                                                                                                                                       |
| ----------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Fact grain              | Required statement and one or more grain fields                                  | Required string and zero or more ordered, distinct fields or roles. Owner, type and existence are checked. Meaning, completeness and nonblank wording require review.                            |
| Identity and references | Business identifier, one surrogate lookup member, typed role and endpoint checks | Same checks. Confirm the chosen lookup key if several surrogates exist. Both examples verify the exact choice.                                                                                   |
| Multiple facts          | Independent facts could share elements                                           | Retail demonstrates shared dimensions. Business conformance across independent definitions still needs review.                                                                                   |
| Measures                | Sum or non-additive, count or EUR                                                | Adds semi-additive intent, typed role references, ratio units and calculation notes. Review axis ownership, completeness and unit compatibility. No aggregation engine.                          |
| Presentation            | Plain snapshot                                                                   | Optional retail views, labels and notation. Host owns layout, interaction and accessibility.                                                                                                     |
| Dimension history       | No history policy                                                                | Planned separately. Type 1 would declare replacement by business identity. Type 2 would distinguish version surrogates, validity bounds and current-row intent. Neither policy is enforced here. |

Both versions require measures and dimension roles on every fact.
`dim:reference-membership` checks that each role is the source member of
its own `dim:via` relationship. Data-row uniqueness, historical interval
checks, loading, transformations, DDL and vendor-specific mapping remain
outside the pack.

Keep the exact definition and rule policy with saved documents. The
released 0.0.2 artifact selects `foundation-dimensional@1.0.0` and its
order-line example uses `sales-star@1`. This example now uses `sales-star@2`.
A new pack cannot satisfy an old selection. Review any migration separately,
including the document profile, constraint references and saved bindings.
Retain the original for rollback and reject partial coverage.

## Scope and provenance

Original Modeling Foundation definitions and synthetic retail examples under
Apache-2.0. The bounded scope draws on general dimensional concepts described
in the [Kimball Group's star schema overview](https://www.kimballgroup.com/data-warehouse-business-intelligence-resources/kimball-techniques/dimensional-modeling-techniques/star-schema-olap-cube/).
No external examples, diagrams or training content are included.
[Scope and review](https://github.com/anarchitects/anarchitecture-modeling/issues/273)
cover the original subset. [The retail extension](https://github.com/anarchitects/anarchitecture-modeling/issues/372) adds original examples and notation. No independent validation, certification or endorsement is claimed.
