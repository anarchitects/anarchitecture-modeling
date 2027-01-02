# Logical Entity–Relationship Method Pack

This data-only pack describes a small logical ER dialect. Open
`manifest.json` in the ZIP to find the versioned M3 definition (`pack.json`)
and the synthetic sales snapshot (`examples/customer-order.json`). Hosts supply
the shared Modeling Foundation runtime and trusted rule registrations.

For catalogue display, look for the optional `coverage.json` in the ZIP
or the npm `./coverage` export. Check both pins as described in the
[coverage guide](https://github.com/anarchitects/anarchitecture-modeling/blob/main/packages/method-pack/README.md#catalogue-coverage).

## Reading the model

- Each `er:entity` needs an `er:identifier` made of one or more distinct
  `er:attribute` members of that entity. Order within the group has no
  meaning. Every attribute declares an `er:domain`.
- Customer (`e1`) uses Region and Customer number together. Order (`e2`)
  uses Order number. Renaming Customer preserves its ID, references and
  identifier. IDs are independent of business keys and physical names.
- A binary `er:association` joins entities. Each end has a required role
  string and a multiplicity counting participants at that end per one
  opposite participant. Each Order has exactly one buyer (`1..1`).
  Each Customer has zero or more orders (`0..*`). Both ends also allow
  `0..1` and `1..*`. Zero means optional and `*` means unbounded.

## Split shipments in Sales profile 2

`logical-sales@2` selects `foundation-er@1.1.0` on M3 contract `1`. Nx
selects the distribution version separately. The Customer and Order example
now follows an order line through multiple shipments.

| Member                 | Type           | Domain    | Meaning                                                        |
| ---------------------- | -------------- | --------- | -------------------------------------------------------------- |
| Region                 | `er:attribute` | `text`    | Part of the Customer identifier                                |
| Order number           | `er:attribute` | `integer` | Order identifier                                               |
| Promised delivery date | `er:attribute` | `date`    | Calendar day without time or time zone                         |
| Line amount            | `er:attribute` | `decimal` | Decimal amount without prescribed currency, precision or scale |
| Shipped quantity       | `er:quantity`  | `integer` | Units allocated to this shipment line                          |

An optional `er:positive` declaration means the named quantity must be
greater than zero. Its single `er:operand` refers to exactly one
`er:quantity` owned by the subject entity. This member type admits only
`integer` and `decimal`. It keeps ordinary attributes, including numeric
identifiers, out of the operand role. Ordered quantity has no such
declaration. A quantity alone implies no lower bound.

In the Workbench projection, find the `er:positive` group on
`shipment-line` and follow its member reference to `shipped` in model
`sales`. Renaming the member preserves this reference. A missing target,
the Order Line's `ordered` quantity or the Shipment Line's own integer
identifier makes the declaration invalid.

The validator checks this structure. It never evaluates business records
for positivity, calendar validity, uniqueness or counts. Role strings may
be empty. Normalization and physical design are outside this dialect.

**Same order is deferred.** Each Shipment Line belongs to one Shipment
and allocates one Order Line. Both lead to an Order. The two paths
`Shipment Line → Shipment → Order` and `Shipment Line → Order Line → Order`
must reach the same order in the business scenario. Multiplicities alone
cannot guarantee that identity. This pack has no path equality declaration
or expression evaluator. Report this rule as unsupported.

### Install Sales profile 2

Download the [0.1.1 release](https://github.com/anarchitects/anarchitecture-modeling/releases/tag/method-pack-er%400.1.1).
Compare the checksum file with the release record. From the directory
containing the release assets, run

```sh
shasum -a 256 -c SHA256SUMS &&
  unzip -q method-pack-er-0.1.1.zip -d er
```

For the same data in a Node 24 project, install the exact wrapper and
runtime. Add Workbench for projection and guarded edits.

```sh
npm install --ignore-scripts --save-exact @anarchitects/method-pack-er@0.1.1 @anarchitects/modeling-metamodel@0.2.4
npm install --ignore-scripts --save-exact @anarchitects/modeling-workbench@0.1.0
```

### Validate the shipment example

Use the verified definition and snapshot together. From the extracted
archive root, install `@anarchitects/modeling-metamodel@0.2.4` in the
parent Node 24 project. Save the following as `shipments.mjs` next to
`pack.json`. Run `node shipments.mjs` and expect `valid complete`.
Both reviewed rules use the existing member-group operator.

```js
import pack from './pack.json' with { type: 'json' };
import snapshot from './examples/customer-order.json' with { type: 'json' };
import { assessDocument } from '@anarchitects/modeling-metamodel';

const pin = { id: 'foundation-er', version: '1.1.0', contractVersion: '1' };
const validationRules = ['er:identifier-shape', 'er:positive-shape'].map(
  (id) => ({
    pack: pin,
    rule: {
      id,
      version: '1.0.0',
      operator: { id: 'foundation:member-group', version: '1' },
    },
  }),
);
const result = assessDocument(
  { snapshot, commands: [] },
  {
    packs: [pack],
    validationRules,
    defaultRules: [],
    theme: { id: 'plain', tokens: {} },
    notations: [],
  },
);
console.log(result.status, result.semantics.semantics);
```

Omitting the positive rule leaves this example with partial coverage.
Require a valid, complete assessment before editing. The tested readers
are Rust Metamodel 0.1.4 with Core 0.0.2 and npm Metamodel 0.2.4 with
Core 0.1.1. Published Workbench 0.0.1 can project and prepare edits on
both Node-API and WASM with its original embedded runtime.

## Read Sales profile 1 with ER 0.1.0

Keep the original artifact, profile and identifier rule for
`logical-sales@1` with `foundation-er@1.0.0`. That definition supports
`text` and `integer` attributes. The following two examples use the
[0.1.0 release](https://github.com/anarchitects/anarchitecture-modeling/releases/tag/method-pack-er%400.1.0).

### Try the portable archive with native Rust

Start in a directory containing the reviewed release files. Check the digest
of `SHA256SUMS` against the release record before checking the files. Use
Rust with edition 2024 support. No Node installation or source checkout is
needed. The example loads the selected definition and checks composition.

```sh
shasum -a 256 -c SHA256SUMS
unzip -q method-pack-er-0.1.0.zip -d er
cargo new --edition 2024 er-demo
cd er-demo
cargo add anarchitects-modeling-core@=0.0.2 anarchitects-modeling-metamodel@=0.0.3
```

Replace `src/main.rs` with this program and run `cargo run` from `er-demo`.

```rust
use anarchitects_modeling_core::ModelProfile;
use anarchitects_modeling_metamodel::{
    Dimension, MethodPackSource, PackReference, ProfileDefinition, Selection,
    load_method_packs,
};
use std::fs;

fn main() {
    let pin = PackReference {
        id: "foundation-er".into(),
        version: "1.0.0".into(),
        contract_version: "1".into(),
    };
    let profile = ProfileDefinition {
        identity: ModelProfile { id: "logical-sales".into(), version: "1".into() },
        selections: vec![Selection { dimension: Dimension::Method, pack: pin.clone() }],
    };
    let source = MethodPackSource {
        artifact_id: "method-pack-er",
        artifact_version: "0.1.0",
        pin: &pin,
        manifest: &fs::read("../er/manifest.json").unwrap(),
        definition: &fs::read("../er/pack.json").unwrap(),
    };
    let loaded = load_method_packs(&profile, &[source]).expect("load reviewed ER pack");
    assert_eq!(loaded.packs[0].pin, pin);
    println!("Loaded {} types", loaded.packs[0].types.len());
}
```

Expect `Loaded 3 types`. Assessing a snapshot also requires a trusted rule
registration. The host chooses the pin and operator policy independently.

### Optional npm wrapper for Node 24

The npm wrapper exports the same definition at its root. Use
`./manifest` for the index and
`./examples/customer-order` or `./example` for the snapshot.

```sh
mkdir sales-demo
cd sales-demo
npm init -y
npm install --ignore-scripts --save-exact @anarchitects/method-pack-er@0.1.0 @anarchitects/modeling-metamodel@0.1.2
```

Save this as `sales.mjs` there and run `node sales.mjs`. Expect `valid complete`.

```js
import pack from '@anarchitects/method-pack-er' with { type: 'json' };
import snapshot from '@anarchitects/method-pack-er/example' with { type: 'json' };
import { validateModel } from '@anarchitects/modeling-metamodel';

// Only admit the reviewed pack, selection and rule.
const pin = { id: 'foundation-er', version: '1.0.0', contractVersion: '1' };
const rule = {
  id: 'er:identifier-shape',
  version: '1.0.0',
  operator: { id: 'foundation:member-group', version: '1' },
};
const { model, profile, constraints, extensions } = snapshot;
const result = validateModel({
  model,
  profile,
  constraints,
  extensions,
  registry: [pack],
  rules: [{ pack: pin, rule }],
});
console.log(result.status, result.semantics);
if (result.status !== 'valid' || result.semantics !== 'complete') {
  console.error(result.diagnostics);
  process.exitCode = 1;
}
```

## Optional Workbench overview

Look for `workbench.json` in the verified ZIP or the `./workbench` export in
the npm package. The original 0.0.1 release has neither. With the file,
check the artifact against the manifest and the contract 1 presentation
against the full selected profile before projecting the named example.

The overview focuses on Customer and Order in both profiles. Their two
card occurrences and the association connector bind `er:card` and `er:line`
version `1`. The connector label `orders` comes from `er:targetRole`.
When present, version 1 `displayHints` selects the two cardinality
properties for endpoint labels. The sample reads `Customer 1..1 — orders → 0..* Order`.
An older companion still supplies its original connector label.
For profile 2, the full scene also exposes the shipment entities, their
members and associations independently of this two-card view.
Without the file, the example remains usable without a diagram. See the
[shared projection example](https://github.com/anarchitects/anarchitecture-modeling/blob/main/packages/method-pack/README.md#optional-workbench-overview).

### Instance bounds

With Workbench npm 0.1.0 or Rust 0.0.2, supply the verified
companion's `multiplicityRules` through the trusted context. On `r1`,
the source is one Customer per Order. The target is zero or more Orders
per Customer. Both ends are declared. Changing the diagram label leaves
them unchanged. Published Workbench 0.0.1 can still project the model
without the new bounds.

## Compatibility and support

Both definitions use the `method` dimension with no required or conflicting
packs. The ZIP and optional npm wrapper share the artifact version recorded
in the format 1 manifest.

Minimum tested runtimes for profile 1 are Rust metamodel 0.0.3
with core 0.0.2 for byte loading, and npm metamodel and core 0.1.1
for Node-API and WASM. The Node example uses metamodel 0.1.2.
Before using a new operator, upgrade the runtime on every required host,
verify support for the exact operator ID and version, then register the
reviewed rule. Retain the old pack if any host lacks support.

Keep exact pins with saved models. For a pack upgrade, review the definition,
update the profile identity, selections, constraint references, trusted
rules and companion pins together, then validate a copy before saving.
Preserve stable IDs. Review the intended domain before reclassifying a
text field as a date or an integer as a quantity. Keep the old artifact for recovery.
A missing pack, missing rule or partial assessment blocks strict use.
Only load trusted, integrity-checked assets. The host owns storage,
authorization, rule approval and upgrades.

Original Modeling Foundation definitions and synthetic data under Apache-2.0.
See LICENSE and NOTICE in the archive. No external standard, certification or
endorsement is claimed. See the [public metamodel guide](https://github.com/anarchitects/anarchitecture-modeling/tree/modeling-metamodel%400.1.2/packages/modeling-metamodel)
and [ER scope](https://github.com/anarchitects/anarchitecture-modeling/issues/271).
Report ordinary issues in that repository and security concerns privately to
[johan@anarchitects.dev](mailto:johan@anarchitects.dev).
