# Logical Entity–Relationship Method Pack

This unreleased, data-only pack describes a small logical ER dialect. Open
`manifest.json` in the ZIP to find the versioned M3 definition (`pack.json`)
and the synthetic sales snapshot (`examples/customer-order.json`). Hosts supply
the shared Modeling Foundation runtime and a trusted rule registration.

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

Run these commands from the repository root with Python 3, unzip and the
repository Rust toolchain. The first command is also available as
`yarn nx run method-pack-er:build`. This route needs no JavaScript toolchain.

```sh
archive=$(python3 tools/method-packs/archive.py build packages/method-pack/er)
demo=$(mktemp -d)
unzip -q "$archive" -d "$demo"
cargo run --locked --manifest-path tools/conformance/rust/Cargo.toml -- \
  --method-pack "$demo" method-pack-er@0.0.0 packages/method-pack/er/tests/consumer.json
```

Expect `method-pack-er@0.0.0 examples/customer-order.json: valid complete`.
The last argument is the caller's reviewed pin and rule policy. The Rust
example consumer reads the extracted files, projects the definition into
`PackDefinition`, composes the selected profile and assesses the snapshot.
The published Rust metamodel accepts typed inputs. File loading and JSON
projection are host responsibilities.

## Optional npm wrapper for Node 24

The wrapper carries the same files plus npm metadata. Its root export is
the definition. Use `./manifest` for the index and `./examples/customer-order`
or `./example` for the snapshot. Start again from the repository root.

```sh
yarn nx run method-pack-er:npm-stage
demo=$(mktemp -d)
npm pack ./packages/method-pack/er/dist/npm --ignore-scripts --pack-destination "$demo"
cd "$demo"
npm init -y
npm install --ignore-scripts --save-exact ./*.tgz @anarchitects/modeling-metamodel@0.1.1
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

## Compatibility and support

The semantic pin is `foundation-er@1.0.0` on M3 contract `1`, in the
`method` dimension, with no required or conflicting packs. The ZIP and optional npm wrapper share
artifact version `0.0.0` during development. The manifest format version is 1.
Keep exact pins with saved models. For a pack upgrade, review the definition,
update selections, rule registrations and constraint references together,
then validate a copy before saving. Keep the old artifact for recovery.
A missing pack, missing rule or partial assessment blocks strict use.
Only load trusted, integrity-checked assets. The host owns storage,
authorization, rule approval and upgrades.

Original Modeling Foundation definitions and synthetic data under Apache-2.0.
See LICENSE and NOTICE in the archive. No external standard, certification or
endorsement is claimed. See the [public metamodel guide](https://github.com/anarchitects/anarchitecture-modeling/tree/modeling-metamodel%400.1.1/packages/modeling-metamodel)
and [ER scope](https://github.com/anarchitects/anarchitecture-modeling/issues/271).
Report ordinary issues in that repository and security concerns privately to
[johan@anarchitects.dev](mailto:johan@anarchitects.dev).
