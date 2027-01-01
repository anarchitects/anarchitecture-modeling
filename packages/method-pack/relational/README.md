# Relational schema modeling

Use this Method Pack to describe tables, columns, keys and the shape of a
view. The same definition can describe a schema destined for PostgreSQL or
SQL Server. No database or other Method Pack is required.

The ZIP contains a format 1 manifest, one `pack.json` definition and one
`examples/customer-orders.json` snapshot. The exact semantic selection is
`foundation-relational@1.0.0`, contract `1`, dimension `method`. The artifact
version in the manifest is independent of that selection. Use Rust metamodel
0.1.1 with core 0.0.2 or npm metamodel 0.2.1 with core 0.1.1. Both support
`foundation:member-group` and `foundation:target-member-group` version `1`.

## Follow an order line

The Sales schema contains Customer, Order and OrderLine. Region identifiers
are local to this example. Order numbers and account codes are business
identifiers within a region. The same columns may occur in multiple keys.

| Table     | Primary key, in order         | Business key, in order | Alternate unique key |
| --------- | ----------------------------- | ---------------------- | -------------------- |
| Customer  | Region, Customer ID           | Region, Account code   | —                    |
| Order     | Region, Order ID              | Region, Order number   | External number      |
| OrderLine | Region, Order ID, Line number | —                      | —                    |

The `order-customer` foreign key pairs Order's region and customer account
with Customer's business key. The `line-order` foreign key pairs OrderLine's
region and order ID with Order's primary key. Reversing the referenced pair
alone is invalid even though both columns belong to Order and are integers.

The Line amounts view declares Order and OrderLine as inputs. Its ordered
output columns are Order number and Line amount. The view describes a
result shape. Its join, expressions and execution belong to a consumer.

## Validate the example

Verify the ZIP against the expected artifact ID, version and digest.
Unpack it in an empty directory and install the public runtime with Node 24.

```sh
npm init -y
npm install --ignore-scripts --save-exact @anarchitects/modeling-metamodel@0.2.1
```

Save this as `validate.mjs` next to `pack.json` and run `node validate.mjs`.
The host selects the exact pin and trusted rules independently of the ZIP.

```js
import pack from './pack.json' with { type: 'json' };
import snapshot from './examples/customer-orders.json' with { type: 'json' };
import { validateModel } from '@anarchitects/modeling-metamodel';

const pin = {
  id: 'foundation-relational',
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
    register('rel:keys-shape', 'foundation:member-group'),
    register('rel:projection-shape', 'foundation:member-group'),
    register('rel:pairs-shape', 'foundation:target-member-group'),
  ],
});
console.log(result.status, result.semantics);
if (result.status !== 'valid' || result.semantics !== 'complete') {
  console.error(result.diagnostics);
  process.exitCode = 1;
}
```

Expect `valid complete`. Treat incomplete coverage as insufficient. For a
negative test, reverse the `foundation:target` members on `line-order` in a
copy of the snapshot. Expect `invalid complete` and `validation.target-group`.

For native Rust, pass the original manifest and definition bytes to
[`load_method_packs`](https://docs.rs/anarchitects-modeling-metamodel/0.1.1/anarchitects_modeling_metamodel/fn.load_method_packs.html)
with the reviewed artifact coordinate and semantic pin. Register the three
rules above when assessing the snapshot. For WASM, await `init()` on each
public `/wasm` entry before validation.

Rust 0.1.0 rejects the operator at load time. The npm 0.2.0 reader reports
partial coverage. For rollback, retain the previous reader, compatible
pack pins and matching documents together. Never drop a rule to admit a model.

## Optional Workbench overview

Look for `workbench.json` in the verified ZIP or the `./workbench` export in
the npm package. The original 0.0.1 release has neither. With the file,
check the artifact against the manifest and the contract 1 presentation
against the full selected profile before projecting the named example.

The `relational-sales` profile describes three table cards and two
foreign-key connectors. Their occurrences bind `rel:card` and `rel:line`
version `1`. Connector labels come from `rel:physical-name`.
Without the file, the example remains usable without a diagram. See the
[shared projection example](https://github.com/anarchitects/anarchitecture-modeling/blob/main/packages/method-pack/README.md#optional-workbench-overview).

## Coverage and limits

- Each table and view references a `rel:schema`. Stable IDs, display names
  and `rel:physical-name` have separate purposes. A rename preserves member
  references. Consumers check for blank names, collisions and dialect rules.
- Column types are `rel:integer`, `rel:code` (length 24), `rel:text` (length
  64, 128 or 256) and `rel:decimal` (precision 12 or 18, scale 2 or 4).
  All require explicit nullability. Only the non-null integer and code
  types can participate in keys. Code has one length so type identity
  suffices for pair compatibility. Coercion and collation are out of scope.
- A table binds `rel:keys` with one nonempty primary group. The business and
  alternate groups can each declare one additional unique candidate key.
  Bind all three roles explicitly. An empty optional group means absent.
  Each group uses distinct owned columns in order. The model describes
  intended uniqueness. It cannot prove minimality or uniqueness in stored
  rows. Use one `rel:keys` binding
  per table. The runtime requires a binding and rejects ambiguous foreign
  key targets. Consumers must also check for multiple declarations on
  unreferenced tables.
- A `rel:foreign-key` connects two tables. Its `rel:pairs` binding selects
  `rel:keys` and a target role by name. Both groups must be nonempty,
  equal in length and owned by their endpoints. The target must match
  the selected key exactly and each pair must share a column type.
- Views require one or more table inputs and a nonempty ordered group of
  owned output columns. View chains and expression validation are outside
  this profile.
- Preserve the selected keys and stable IDs during handoff. Consumers
  choose identity and history policies, derive models and generate or
  execute database artifacts. No SQL, load strategy, dialect certification
  or vendor endorsement is supplied.

## Provenance

The definitions, names, examples and tests are original Modeling Foundation
work under Apache-2.0. For background on relations, see E. F. Codd's
[A Relational Model of Data for Large Shared Data Banks](https://research.ibm.com/publications/a-relational-model-of-data-for-large-shared-data-banks).
No third-party schemas or standard text are included.
The [scope and review record](https://github.com/anarchitects/anarchitecture-modeling/issues/302)
covers this subset only. No SQL standard conformance, independent validation
or certification is claimed. Review distribution rights before publication.
Keep the prior definition and verify affected snapshots against a new
semantic pin before migration.
