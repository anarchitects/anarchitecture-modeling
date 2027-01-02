# Relational schema modeling

Use this Method Pack to describe tables, columns, keys and the shape of a
view. The same definition can describe a schema destined for PostgreSQL or
SQL Server. No database or other Method Pack is required.

For catalogue display, look for the optional `coverage.json` in the ZIP
or the npm `./coverage` export. Check both pins as described in the
[coverage guide](https://github.com/anarchitects/anarchitecture-modeling/blob/main/packages/method-pack/README.md#catalogue-coverage).

## Sales profile 2

Relational 0.0.3 selects `foundation-relational@1.1.0` on M3
contract `1`, profile `relational-sales@2`. This is a semantic pin. Nx
selects the distribution version separately. The JSON and YAML Sales
examples describe the same snapshot. The ZIP and npm wrapper carry JSON.

| Order field                 | Declaration                       | Reference                         |
| --------------------------- | --------------------------------- | --------------------------------- |
| Region and Customer account | Required integer and code         | Customer business key in order    |
| Collection store ID         | Nullable integer                  | Store primary key, when present   |
| Promised delivery           | Calendar date, initially required | No time, time zone or text format |

The optional `order-store` relationship pairs `o-pickup` with `s-id`.
Its `rel:optional-pairs` binding selects `rel:keys` and `rel:primary`.
A null pickup value represents the absence of a store. The relationship
and its column pairing remain in the schema. A required foreign key still
uses `rel:foreign-key` and `rel:pairs`.

For an optional composite, declare every source column as
`rel:nullable-integer` with `rel:nullable` true. Pair them in order with
the complete selected integer key. For example, the tests pair pickup
region and store ID with region and store ID. Both positions must be
modeled even if a future row contains nulls. The model permits each
source column to be null. It declares no rule about a partially null
tuple, including whether it must be rejected or exempt from matching.
Mixed required and nullable source groups, optional code references and
row-level checks are outside this increment. Required primary, business
and alternate keys continue to exclude nullable columns.

### Install Sales profile 2

Download the [0.0.3 release](https://github.com/anarchitects/anarchitecture-modeling/releases/tag/method-pack-relational%400.0.3).
Compare the checksum file with the release record. From the directory
containing the release assets, run

```sh
shasum -a 256 -c SHA256SUMS &&
  unzip -q method-pack-relational-0.0.3.zip -d relational
```

For the same data in a Node 24 project, install the exact wrapper and
runtime. Add Workbench for projection and guarded edits.

```sh
npm install --ignore-scripts --save-exact @anarchitects/method-pack-relational@0.0.3 @anarchitects/modeling-metamodel@0.2.4
npm install --ignore-scripts --save-exact @anarchitects/modeling-workbench@0.1.0
```

### Select a compatible reader

Use Rust Metamodel 0.1.4 with Core 0.0.2 or npm Metamodel 0.2.4 with
Core 0.1.1. These releases support `foundation:fixed-target-member-group`
version `1`. Run [the validator](#validate-the-example) with `--sales-2` to
select pin `1.1.0` and register all four rules.
Use the reviewed definition and snapshot from the same verified artifact.
Require complete semantic coverage before editing. Rust Metamodel 0.1.3
rejects this definition. npm Metamodel 0.2.3 reports partial coverage for
the example. For projection and guarded edits use Workbench npm 0.1.0
with embedded Rust Workbench 0.0.2 and Metamodel 0.1.4. Published Workbench 0.0.1 embeds 0.1.1
and rejects the new checkpoint even when the host installs npm Metamodel
0.2.4 separately.

Keep the exact earlier ZIP or npm wrapper, profile and rules for saved
`relational-sales@1` models. Reopen them with `foundation-relational@1.0.0`.
A move to profile 2 requires an explicit migration. Preserve stable IDs
and review the meaning of any text fields before choosing a date column.
The separate pickup table remains a valid design.

## Install Relational 0.0.2

For catalogue coverage and the Sales overview, use the
[0.0.2 release](https://github.com/anarchitects/anarchitecture-modeling/releases/tag/method-pack-relational%400.0.2).
Verify the release checksums against the owner record. From the directory
containing the downloaded release assets, run

```sh
shasum -a 256 -c SHA256SUMS &&
  unzip -q method-pack-relational-0.0.2.zip -d relational
```

For npm, install the same data in a Node 24 project.

```sh
npm install --ignore-scripts --save-exact @anarchitects/method-pack-relational@0.0.2 @anarchitects/modeling-metamodel@0.2.1
```

Check the manifest for `method-pack-relational@0.0.2`, format version `1`
and `foundation-relational@1.0.0` on contract `1`. The definition, example
and runtime requirements are unchanged. [Validate the example](#validate-the-example)
with either distribution.

## Install Relational 0.0.1

Relational 0.0.1 is available as a [portable ZIP](#portable-zip-for-rust-or-javascript)
and an [npm wrapper](#npm-wrapper-for-javascript). Choose one. Both contain
the same manifest, definition and example. Select `foundation-relational@1.0.0`,
contract `1`, in the `method` dimension of your profile.

Use Rust metamodel 0.1.1 with core 0.0.2 or npm metamodel 0.2.1 with
core 0.1.1. Both support
`foundation:member-group` and `foundation:target-member-group` version `1`.

### Portable ZIP for Rust or JavaScript

Download [method-pack-relational-0.0.1.zip](https://github.com/anarchitects/anarchitecture-modeling/releases/download/method-pack-relational%400.0.1/method-pack-relational-0.0.1.zip)
and compare its SHA-256 with the [release checksums](https://github.com/anarchitects/anarchitecture-modeling/releases/download/method-pack-relational%400.0.1/SHA256SUMS).
From the download directory, verify the expected digest before extracting.

```sh
printf '%s  %s\n' a19c27ce446348730158278568ec05b3795a5b7c322fefd8401bed1129b9ff81 method-pack-relational-0.0.1.zip | shasum -a 256 -c - &&
  unzip -q method-pack-relational-0.0.1.zip -d relational
```

In `relational/manifest.json`, check format version `1`, artifact
`method-pack-relational@0.0.1` and the pack ID, version and contract above.
The definition is `pack.json` and the snapshot is `examples/customer-orders.json`.

### npm wrapper for JavaScript

Install the [0.0.1 wrapper](https://www.npmjs.com/package/@anarchitects/method-pack-relational/v/0.0.1)
and runtime in a Node 24 project.

```sh
npm install --ignore-scripts --save-exact @anarchitects/method-pack-relational@0.0.1 @anarchitects/modeling-metamodel@0.2.1
```

The package root exports the definition. Use `/manifest` for the manifest
and `/example` or `/examples/customer-orders` for the snapshot.

## Follow an order line

Sales profile 1 contains Customer, Order and OrderLine. Profile 2 adds Store. Region identifiers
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

For Sales profile 1, use the default three rules. For Sales profile 2,
use the 0.0.3 example and pass `--sales-2`.
Choose the profile independently of the input document.

For the ZIP, run these commands inside the extracted `relational` directory
with Node 24.

```sh
npm init -y
npm install --ignore-scripts --save-exact @anarchitects/modeling-metamodel@0.2.4
```

Save the following as `validate.mjs` in your project directory. The first
two imports use the ZIP files. For npm, substitute the imports below the
example. The host selects the exact pin and trusted rules independently.

```js
import pack from './pack.json' with { type: 'json' };
import snapshot from './examples/customer-orders.json' with { type: 'json' };
import assert from 'node:assert/strict';
import { validateModel } from '@anarchitects/modeling-metamodel';

const sales2 = process.argv.includes('--sales-2');
const pin = {
  id: 'foundation-relational',
  version: sales2 ? '1.1.0' : '1.0.0',
  contractVersion: '1',
};
const register = (id, operator) => ({
  pack: pin,
  rule: { id, version: '1.0.0', operator: { id: operator, version: '1' } },
});
const { model, profile, constraints, extensions } = snapshot;
assert.deepEqual(
  profile,
  {
    id: 'relational-sales',
    version: sales2 ? '2' : '1',
    selections: [{ dimension: 'method', pack: pin }],
  },
  'Sales profile mismatch',
);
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
    ...(sales2
      ? [
          register(
            'rel:optional-pairs-shape',
            'foundation:fixed-target-member-group',
          ),
        ]
      : []),
  ],
});
console.log(result.status, result.semantics);
if (result.status !== 'valid' || result.semantics !== 'complete') {
  console.error(result.diagnostics);
  process.exitCode = 1;
}
```

For the npm wrapper, replace just the first two imports with these.

```js
import pack from '@anarchitects/method-pack-relational' with { type: 'json' };
import snapshot from '@anarchitects/method-pack-relational/example' with { type: 'json' };
```

Run `node validate.mjs` for profile 1 or `node validate.mjs --sales-2` for
profile 2. Expect `valid complete` for the matching profile.
Treat incomplete coverage as insufficient. For a
negative test, reverse the `foundation:target` members on `line-order` in a
copy of the snapshot. Expect `invalid complete` and `validation.target-group`.

For native Rust, pass the original manifest and definition bytes to
[`load_method_packs`](https://docs.rs/anarchitects-modeling-metamodel/0.1.4/anarchitects_modeling_metamodel/fn.load_method_packs.html)
with the reviewed artifact coordinate and semantic pin. Register the rules
for the selected profile when assessing the snapshot. For WASM, await `init()` on each
public `/wasm` entry before validation.

Rust 0.1.0 rejects the operator at load time. The npm 0.2.0 reader reports
partial coverage. For rollback, retain the previous reader, compatible
pack pins and matching documents together. Never drop a rule to admit a model.

## Optional Workbench overview

Look for `workbench.json` in the verified ZIP or the `./workbench` export in
the npm package. The original 0.0.1 release has neither. With the file,
check the artifact against the manifest and the contract 1 presentation
against the full selected profile before projecting the named example.

Sales profile 2 adds a Store card and an optional pickup connector to
profile 1’s three table cards and two foreign-key connectors. Their occurrences bind `rel:card` and `rel:line`
version `1`, with `rel:optional-line` version `1` for pickup. Connector labels come from `rel:physical-name`.
When present, version 1 `displayHints` groups tables and views by
their schema references and qualifies their physical names. The authored
overview contains table cards and leaves the view out. Ordered primary, business,
alternate and referencing roles supply PK, BK, AK and FK badges respectively.
Older companions still supply the original labels without these hints.
Without the file, the example remains usable without a diagram. See the
[shared projection example](https://github.com/anarchitects/anarchitecture-modeling/blob/main/packages/method-pack/README.md#optional-workbench-overview).

### Instance bounds

With a compatible Workbench, supply the verified companion's
`multiplicityRules` separately from the presentation. The `line-order`
reference pairs two columns but contributes one result. Each Order Line
references exactly one Order. Each Order may have zero or more lines.
The three-column line key includes the line number, so its first two
columns alone do not prove uniqueness. A unique key on those two
referencing columns reduces the source maximum to one. The optional
`order-store` reference permits zero or one Store per Order. These
bounds are derived from the declarations. They do not check stored rows.

## Coverage and limits

- Each table and view references a `rel:schema`. Stable IDs, display names
  and `rel:physical-name` have separate purposes. A rename preserves member
  references. Consumers check for blank names, collisions and dialect rules.
- Column types are `rel:integer`, `rel:code` (length 24), `rel:text` (length
  64, 128 or 256) and `rel:decimal` (precision 12 or 18, scale 2 or 4).
  Profile 2 also supports `rel:nullable-integer` and `rel:date`.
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
- A `rel:optional-foreign-key` uses `rel:optional-pairs` with the same
  ownership, arity and key order checks. Each position pairs a nullable
  integer source with a required integer target.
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
and [optional references](https://github.com/anarchitects/anarchitecture-modeling/issues/390) cover this subset only. No SQL standard conformance, independent validation
or certification is claimed. Review distribution rights before publication.
Keep the prior definition and verify affected snapshots against a new
semantic pin before migration.
