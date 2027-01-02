# Modeling data products for Bitol ODPS v1.1.0

This independent Method Pack models a subset of Bitol's
[Open Data Product Standard](https://bitol.io/odps/) (ODPS).
It covers product identity, ownership, ports and contract dependencies.
The Open Data Product Initiative's similarly named specification is outside
this scope.

For catalogue display, look for the optional `coverage.json` in the ZIP
or the npm `./coverage` export. Check both pins as described in the
[coverage guide](https://github.com/anarchitects/anarchitecture-modeling/blob/main/packages/method-pack/README.md#catalogue-coverage).

## Trace a dispatch batch

The snapshot in `examples/dispatch.json` contains two products. Start with
Dispatch planning's `batches-out` port to find the product it depends on.

| Follow                              | What it tells you                                                                                                                                               |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `batches-out` → `dispatch-batches`  | Dispatch publishes packing batches under contract version `2.1.0`.                                                                                              |
| `batches-out` → `orders-in`         | The batches depend on the input named Orders to pack.                                                                                                           |
| `orders-in` → `orders-out`          | The source port belongs to Order capture (product ID `sales`). Its owner is the Sales lead.                                                                     |
| `orders-out` → `orders-vendor-feed` | The input uses contract version `1.0.0` from the [ODCS example](https://github.com/anarchitects/anarchitecture-modeling/releases/tag/method-pack-odcs%400.0.1). |

A contract element records the ODCS ID as its element ID, the specification
version as `odps:api-version` and the contract version as `odps:version`.
The consuming input references the supplying output by stable ID. A port
rename preserves the dependency. Reading the same contract for the input
port and the output's `inputContracts` entry avoids duplicate version fields.
Product versions change independently.

The ZIP uses manifest format 1. Its only definition is `pack.json`, pinned
to `foundation-odps@1.0.0`, M3 contract `1`, dimension `method`. The npm
wrapper exposes the definition at its root and the snapshot at
`./examples/dispatch` and `./example`. Neither form requires the ODCS pack.

## Open the product topology

The optional `workbench.json` (npm `./workbench`) selects
`dispatch-products@1` with `foundation-odps@1.0.0`. Follow the
[format 2 procedure](https://github.com/anarchitects/anarchitecture-modeling/blob/main/packages/method-pack/README.md#document-and-topology-defaults)
using Workbench 0.0.1. Dispatch remains the default example. The 0.0.2
distribution has no companion.

Open `examples/sales-analytics.json` (npm `./examples/sales-analytics`)
for the retail case. Place only Order capture and Sales Analytics as
components. Attach inputs on the left and outputs on the right using
their owner references. The `orders-in` source points to `orders-out`,
so the arrow runs from Order capture's output to Sales Analytics' input.
Use the full member references for selection, even after a port rename.

Select `orders-out` to see the local contract `orders-vendor-feed@1.0.0`.
The input reaches that declaration through its source. Select `summary-out`
to inspect its dependency on `orders-in` and local contract
`sales-summary@1.0.1`. The product itself is version `1.2.0`. Keep its
status, team and owner in the details. This is a declared dependency.
It supplies no operational lineage or proof of external availability.

If a host independently resolves a contract, show that evidence separately.
Changing the local version to `9.0.0` leaves an unverified declaration.
Keep broken references and diagnostics visible without drawing a connection
to a substitute port.

## Check the model

Verify the ZIP identity, version and digest before unpacking it in an empty
directory. Use Node 24 with the following public packages.

```sh
npm init -y
npm install --ignore-scripts --save-exact @anarchitects/modeling-core@0.1.1 @anarchitects/modeling-metamodel@0.2.1
```

Save this as `validate.mjs` next to `pack.json` and run `node validate.mjs`.

```js
import assert from 'node:assert/strict';
import pack from './pack.json' with { type: 'json' };
import snapshot from './examples/dispatch.json' with { type: 'json' };
import { validateModel } from '@anarchitects/modeling-metamodel';

const pin = { id: 'foundation-odps', version: '1.0.0', contractVersion: '1' };
const { model, profile, constraints, extensions } = snapshot;
assert.deepEqual(profile.selections, [{ dimension: 'method', pack: pin }]);
const result = validateModel({
  model,
  profile,
  constraints,
  extensions,
  registry: [pack],
  rules: [
    {
      pack: pin,
      rule: {
        id: 'odps:owned-members',
        version: '1.0.0',
        operator: { id: 'foundation:member-group', version: '1' },
      },
    },
  ],
});
console.log(result.status, result.semantics);
if (result.status !== 'valid' || result.semantics !== 'complete') {
  console.error(result.diagnostics);
  process.exitCode = 1;
}
```

Expect `valid complete`. Change the `odps:contract` target on `orders-out`
to `sales`. The identified product cannot serve as a contract. Expect
`invalid complete` and `validation.reference-target`. Omitting the rule
registration leaves coverage partial.

For Rust, use metamodel 0.1.1 with core 0.0.2. Call
[`load_method_packs`](https://docs.rs/anarchitects-modeling-metamodel/0.1.1/anarchitects_modeling_metamodel/fn.load_method_packs.html)
with the exact selection and reviewed manifest and definition bytes.
Assess the model with the loaded pack and the same trusted registration.

## Validation boundaries

- Each product declares a version, team and status (`draft`, `active` or
  `deprecated`). Its mandatory binding selects at least one owned output
  and one owned team member with role `owner`. The binding checks type,
  distinctness and ownership within each role. It need not enumerate every
  member. These are local modeling choices. The [product information guide](https://github.com/bitol-io/open-data-product-standard/blob/04995037fc003ead1da27f65a40a09eb0664b591/docs/product-information.md)
  calls for an output even though the released schema permits omission.
- Each input must point to a local output. Each output references a local
  contract and lists zero or more input references. The pack checks that
  references exist and target the right types. It does not enforce port
  name and version uniqueness, same-product input membership, different
  suppliers or acyclic dependencies. Hosts should check these as needed.
- Complete model coverage cannot establish that an external contract exists,
  is compatible or is enforced. Match the exact ID, contract version and ODCS
  version against independently supplied records. No catalog lookup, data
  access, owner authentication or policy evaluation runs here.
- The snapshot uses Modeling Foundation's document format. General ODPS
  import and export, management ports, SBOM, context and extension fields
  are outside this profile.

## Sources and rights

The reference is the released [Bitol ODPS v1.1.0](https://github.com/bitol-io/open-data-product-standard/releases/tag/v1.1.0)
and its [JSON Schema](https://github.com/bitol-io/open-data-product-standard/blob/04995037fc003ead1da27f65a40a09eb0664b591/schema/odps-json-schema-v1.1.0.json).
The standard is [Apache-2.0](https://github.com/bitol-io/open-data-product-standard/blob/04995037fc003ead1da27f65a40a09eb0664b591/LICENSE).
The guide, definitions and synthetic example are original Apache-2.0 materials.
The names identify the standards. No upstream schema, examples or logos are
included. No affiliation, endorsement or certification is claimed.

### Cite the standards

- Bitol (2025). [Open Data Product Standard (ODPS)](https://bitol-io.github.io/open-data-product-standard). LF AI & Data Foundation. [ODPS2025 BibTeX](https://github.com/bitol-io/open-data-product-standard/blob/04995037fc003ead1da27f65a40a09eb0664b591/README.md#citation)
- Bitol (2025). [Open Data Contract Standard (ODCS)](https://bitol-io.github.io/open-data-contract-standard). LF AI & Data Foundation. [ODCS2025 BibTeX](https://github.com/bitol-io/open-data-contract-standard/blob/f0bdad95346905d500be5ef4b2c2d9b1d95223b7/README.md#citation)

The year follows Bitol's citation entries. The example uses ODPS v1.1.0
and references ODCS v3.2.0.
