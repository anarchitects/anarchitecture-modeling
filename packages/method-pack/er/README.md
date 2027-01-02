# Logical Entity–Relationship Method Pack

This data-only pack describes a small logical ER dialect. Open
`manifest.json` in the ZIP to find the versioned M3 definition (`pack.json`)
and the synthetic sales snapshot (`examples/customer-order.json`). Hosts supply
the shared Modeling Foundation runtime and a trusted rule registration.

For catalogue display, look for the optional `coverage.json` in the ZIP
or the npm `./coverage` export. Check both pins as described in the
[coverage guide](https://github.com/anarchitects/anarchitecture-modeling/blob/main/packages/method-pack/README.md#catalogue-coverage).

## Reading the model

- An `er:entity` owns `er:attribute` members with a required `text` or
  `integer` domain. Each entity needs an `er:identifier` made of one or more
  distinct attributes of that entity. Order within the group has no meaning.
- Customer (`e1`) uses Region and Customer number together. Order (`e2`)
  uses Order number. Renaming Customer preserves its ID, references and
  identifier. IDs are independent of business keys and physical names.
- A binary `er:association` joins entities. Each end has a required role
  string and a multiplicity counting participants at that end per one
  opposite participant. Each Order has exactly one buyer (`1..1`).
  Each Customer has zero or more orders (`0..*`). Both ends also allow
  `0..1` and `1..*`. Zero means optional and `*` means unbounded.

This dialect checks declarations. A role string can be empty, and attribute
domains are labels. Uniqueness of stored business values, counts of actual
orders, normalization, notation and database design are outside its scope.

## Try the portable archive with native Rust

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

## Optional npm wrapper for Node 24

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

The `logical-sales` profile describes Customer and Order. Their two
card occurrences and the association connector bind `er:card` and `er:line`
version `1`. The connector label `orders` comes from `er:targetRole`.
When present, version 1 `displayHints` selects the two cardinality
properties for endpoint labels. The sample reads `Customer 1..1 — orders → 0..* Order`.
An older companion still supplies its original connector label.
Without the file, the example remains usable without a diagram. See the
[shared projection example](https://github.com/anarchitects/anarchitecture-modeling/blob/main/packages/method-pack/README.md#optional-workbench-overview).

## Compatibility and support

The semantic pin is `foundation-er@1.0.0` on M3 contract `1`, in the
`method` dimension, with no required or conflicting packs. The ZIP and optional npm wrapper share
the artifact version recorded in the format 1 manifest.

Minimum tested runtimes for this definition are Rust metamodel 0.0.3
with core 0.0.2 for byte loading, and npm metamodel and core 0.1.1
for Node-API and WASM. The Node example uses metamodel 0.1.2.
Before using a new operator, upgrade the runtime on every required host,
verify support for the exact operator ID and version, then register the
reviewed rule. Retain the old pack if any host lacks support.

Keep exact pins with saved models. For a pack upgrade, review the definition,
update selections, rule registrations and constraint references together,
then validate a copy before saving. Keep the old artifact for recovery.
A missing pack, missing rule or partial assessment blocks strict use.
Only load trusted, integrity-checked assets. The host owns storage,
authorization, rule approval and upgrades.

Original Modeling Foundation definitions and synthetic data under Apache-2.0.
See LICENSE and NOTICE in the archive. No external standard, certification or
endorsement is claimed. See the [public metamodel guide](https://github.com/anarchitects/anarchitecture-modeling/tree/modeling-metamodel%400.1.2/packages/modeling-metamodel)
and [ER scope](https://github.com/anarchitects/anarchitecture-modeling/issues/271).
Report ordinary issues in that repository and security concerns privately to
[johan@anarchitects.dev](mailto:johan@anarchitects.dev).
