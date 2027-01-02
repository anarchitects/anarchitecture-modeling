# @anarchitects/modeling-metamodel

Define the concepts and rules of a modeling language, validate models against
them, and prepare guarded edits with undo/redo and portable document storage.

Use it with `@anarchitects/modeling-core` to build domain, data or architecture
modeling tools. You supply the model definitions; the package supplies composition,
validation, comparison and editing mechanisms. It does not include a particular
modeling standard, editor UI or database adapter.

## Check notation before opening a model

Since 0.2.3, pass a successful profile composition to
`validateNotationRegistry({ composition, registry, theme })`. Both the registry
and theme are optional. Inspect `result.diagnostics` when `result.ok` is false
to locate invalid definitions, including unused connectors. See the
[registry example](../../docs/consumer/api.md#validate-a-notation-registry-before-opening-a-document).
The host still verifies rendered contrast and validates individual occurrences.

## Install

Use **Node.js 24** and ES modules for the quick start. TypeScript declarations
are included. The package ships prebuilt Rust bindings. You need neither a
Rust toolchain nor a JavaScript compiler to run the example.

The example imports both packages. Metamodel 0.2.3 requires exactly
`@anarchitects/modeling-core` 0.1.1. The packages are versioned independently.
Keep your application lockfile.
On Linux ARM64 with glibc or Intel macOS, check that the current npm
release is at least 0.1.1. Run these commands in an empty directory.

<!-- quickstart:registry-install -->

```sh
npm init -y
npm install --save-exact @anarchitects/modeling-core @anarchitects/modeling-metamodel
```

## Choose a runtime

- **Node.js** loads the prebuilt Node-API addon synchronously on import.
  The package root and `/native` select the same implementation. Keep the
  entire `native/` directory in the deployed package. No initialization is needed.
  Version 0.1.1 added prebuilt addons for Linux ARM64 with glibc and Intel
  macOS. Version 0.1.0 covers Apple Silicon macOS and Linux x64 with glibc
  or musl. Linux ARM64 with musl remains unsupported.
- **Browser** imports use WebAssembly. Map the package root to the installed
  `wasm/index.mjs` or select the `/wasm` export. Serve the adjacent binary
  over HTTP with `application/wasm`. Call and await `init()` on each package
  before using its synchronous operations. See the
  [complete browser example](../../docs/consumer/README.md#browser), tested
  in Safari 27.2 on Apple Silicon macOS.

The [installation guide](../../docs/consumer/README.md#installation-and-compatibility)
lists the tested versions and exact installation commands. Other browsers,
bundlers and embedded runtimes require their own checks. There is no CommonJS
build or TypeScript runtime fallback. Use `NodeNext` for TypeScript ESM projects.

## Require a definition for every Customer

Save this as `quickstart.mjs`. This synthetic pack defines a Customer type with a
required textual definition. The example first detects the missing definition,
then validates a completed model.

<!-- quickstart:source -->

```js
import { createModel, createElementId } from '@anarchitects/modeling-core';
import { validateModel } from '@anarchitects/modeling-metamodel';

const pin = { id: 'sales', version: '1', contractVersion: '1' };
const pack = {
  ...pin,
  displayName: 'Sales modeling',
  implementation: 'scaffold',
  dimensions: ['method'],
  requires: [],
  conflicts: [],
  constraints: [],
  extensions: [],
  types: [
    {
      kind: 'element',
      id: 'sales:customer',
      constraints: [],
      properties: [
        {
          id: 'sales:definition',
          required: true,
          value: { kind: 'scalar', valueType: 'string' },
        },
      ],
    },
  ],
};
const profile = {
  id: 'sales-profile',
  version: '1',
  selections: [{ dimension: 'method', pack: pin }],
};
const empty = createModel('sales', 'Sales', {
  id: profile.id,
  version: profile.version,
});
const customer = {
  id: createElementId('customer'),
  type: 'sales:customer',
  name: 'Customer',
  container: { kind: 'model', id: empty.id },
  properties: {},
};
const validate = (element) =>
  validateModel({
    model: { ...empty, elements: [element] },
    profile,
    registry: [pack],
  });

const incomplete = validate(customer);
console.log(`Before: ${incomplete.status}`);
console.log(incomplete.diagnostics[0].code);

const complete = validate({
  ...customer,
  properties: {
    'sales:definition': { kind: 'scalar', value: 'A party placing an order' },
  },
});
console.log(`After: ${complete.status}`);
```

Run `node quickstart.mjs`. Expected output:

<!-- quickstart:output -->

```text
Before: invalid
validation.required-property
After: valid
```

The pack's IDs and version pins identify the supplied definitions; they are not
npm package versions. Validation does not add defaults or mutate the model. The
example performs no file I/O or network requests.

## Use a portable Method Pack

The inline `pack` above can also come from a verified `pack.json`. Your host
checks the archive's origin, integrity, manifest and exact pins before
supplying the definition and its dependencies to `composeModelingProfile`.
Use the [same workflow in Node and WASM](../../docs/consumer/api.md#portable-method-packs).
The authoring tool converts YAML to JSON when it builds the pack.

## Choose a workflow

| Task                         | Entry points and guidance                                                                                                                                                         |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Combine modeling definitions | `composeModelingProfile` resolves exact pack selections and reports missing definitions or conflicts.                                                                             |
| Validate a model             | `validateModel` reports semantic validity, assessment coverage and diagnostics with locations.                                                                                    |
| Compare snapshots            | `compareDocumentSnapshots` reports `equivalent`, `different`, `incomplete` or `incompatible`; see the [comparison example](../../docs/consumer/examples/semantic-comparison.mts). |
| Edit with revision guards    | `prepareSemanticCommand`, `prepareViewCommand` and `prepareSessionCommand` produce a proposed candidate, a replay receipt or a rejection.                                         |
| Review generated defaults    | `proposeDefaultPlan` creates a reviewable plan; `applyChangePlan` validates its application. Existing authored values are preserved by conflict checks.                           |
| Undo and redo                | Session commands coordinate semantic changes, views and generated baselines; see the [editing example](../../docs/consumer/examples/lifecycle.mts).                               |
| Save and reopen              | `encodeDocument` and `decodeDocument` handle a versioned byte representation; your application performs storage.                                                                  |

The [additive profile example](../../docs/consumer/examples/additive-profiles.mts)
shows how contract 1.1 works. An independently versioned
profile contributes a classification, local role reference and constraint to
two existing types. Use the exact pack pins when reopening the model.

For a local relationship with corresponding member lists, metamodel has
supported `foundation:endpoint-member-groups` version `1` since 0.1.1. Each
`foundation:source` member must belong to the actual source element and
each `foundation:target` member to the target. Both lists must be ordered
and equally long. See the [pack and registration example](../../docs/consumer/api.md#ordered-relationship-member-groups).
Use a new pack version for this rule. The 0.1.0 reader reports it as unsupported.

In 0.2.0, `foundation:member-reference-role` version `1` can also
require a member's relationship reference to point back to that member in
a specified binding and role. Declare `memberReference` in the pack, bind
the constraint to each applicable member and register its rule. See the
[example and diagnostics](../../docs/consumer/api.md#member-references-to-relationship-roles).
Readers through 0.1.2 cannot enforce this rule.

Contract 1.2 supports typed external reference properties. The host
supplies trusted observations and freshness policy for each assessment. Offline
reopen preserves the reference and reports partial coverage. See the
[external reference example](../../docs/consumer/examples/external-references.mts).

The [consumer guide](../../docs/consumer/README.md) explains these workflows and
limits. The [API reference](../../docs/consumer/api.md) lists supported imports and
result types. Use public package-root imports, not internal file paths.

## Matching an ordered target group

Starting with 0.2.1, use `foundation:target-member-group` version `1` when
membership and order are part of the reference. Give the rule a new identity and use a new
semantic pack pin. Keep the two roles from the [ordered endpoint
example](../../docs/consumer/api.md#ordered-relationship-member-groups).
The relationship instance supplies exactly two parameters.

```ts
const parameters = {
  'foundation:targetConstraint': { kind: 'scalar', value: 'pairs:identity' },
  'foundation:targetRole': { kind: 'scalar', value: 'pairs:columns' },
} as const;
```

The target element must bind `pairs:identity` exactly once in the same
pinned pack using `foundation:member-group` version `1`. Its `pairs:columns`
role must be ordered, distinct and nonempty. If the role contains CompanyId
then OrderId, the target endpoint must list those exact references in that
order. Matching names, a prefix or the same set in reverse order fail.
Each corresponding source member must have the same declared member type
as its target. The operator does not compare arbitrary properties, convert
values or verify the uniqueness of data rows. Restrict eligible member
types in the pack accordingly.

Register both rules. Invalid or ambiguous selection reports
`validation.target-selection`, sequence mismatch reports
`validation.target-group`, and type mismatch reports
`validation.paired-member-type` at the source position. The previous
endpoint operator remains available for independent groups. Retain the
previous pack for Rust 0.1.0 and npm 0.2.0 readers. The former rejects the
new operator during portable loading and the latter reports incomplete
coverage.

### Declaring one compatible pair of types

The workspace adds `foundation:fixed-target-member-group` version `1`
for a source and target whose declared types may differ. Give the
constraint its own rule and exact pack pin. Use the same two parameters
and target selection above. Each ordered role must declare **exactly one**
member type. For example, a pack can allow nullable identifiers at every
source position and required identifiers at every target position. A
second type in either role is an invalid definition. A member of another
type reports `validation.member-type` at its position.

The pack author chooses the compatible pair. No property comparison,
implicit conversion or inference from names occurs. Use the original
operator for heterogeneous groups that require equal types at each
position. Keep prior definitions for readers without the new operator.
The published npm 0.2.3 reader reports partial coverage for a bound rule,
even with the exact registration. Check the embedded runtime separately
when using Workbench.

## Inspect proposed removals

The single-edit form of `inspectDocumentDeletion(snapshot, edit)` reports typed
references. **Batch inspection is available from npm 0.2.2.** Pass the proposed
edit array instead to get each removal's `operationIndex`, coverage and
dependent locations with `candidateIndexes` in the full array. A candidate
can edit the reference owner without actually removing the reference.
The host selects the edits, reviews each location and submits `resolvedBy`
indexes. Reinspect after reordering or changing revisions. Keep partial
coverage and unresolved references visible. Use `reviewDeletion` to check the
review and prepare the guarded command before adopting a candidate.

## Validation, editing and storage

`valid` means the supplied model satisfies the understood definitions. `invalid`
means known requirements fail. `unsupported` means the supplied context cannot
fully assess the model. Check coverage as well as status: preserving an extension
payload does not mean its semantics are understood.

Profiles use exact pack identities and versions, with one selection per dimension.
Supply definitions and registered rules explicitly. Missing or duplicate packs
and conflicting definitions produce diagnostics; there is no automatic fetching,
version upgrade or override precedence.

Strict editing requires valid original and resulting documents, except for the
existing bounded defaults-repair path. Preparation never commits a change.
Your host must authorize the operation, atomically recheck the expected revision,
and persist the candidate with its receipts. Exact retry returns historical
information; it must not reapply an effect. Your host also owns file I/O, recovery,
collaboration and user-facing approval workflows.

The codec uses `archimatrix-document`, envelope `1`, with model format `2`.
Unsupported formats retain the original input bytes for recovery. Keep a separate
backup: the returned byte array is caller-owned. Encoding has size, depth and
receipt limits; check the result before saving. See the [codec limits](../../docs/consumer/README.md#portable-document-codec-and-recovery).

### Incremental authoring

An opt-in API supports selected missing required metadata during
editing, while keeping semantic validation truthful. It uses separate result and
storage contracts. See the [authoring guide](../../docs/consumer/authoring.md)
for policy selection, commands and persistence requirements.

## Troubleshooting and compatibility

| Problem                                | What to check                                                                                                                                 |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Native addon fails to load             | Check Node version, CPU and C library. Restore the complete package from the lockfile on a supported host and restart.                        |
| WASM fails to initialize               | Check module and binary URLs, MIME type and matching versions. Repair the assets and retry `init()` before calling operations.                |
| Import or dependency error             | Use ESM and run `npm ls @anarchitects/modeling-core @anarchitects/modeling-metamodel`; match core to metamodel's declared dependency.         |
| `missing-pack` or incompatible profile | Supply exactly one definition for every selected ID/version/contract, including its dependencies.                                             |
| `unsupported` validation               | Inspect coverage and diagnostics; provide the missing supported definitions or retain the document without editing it.                        |
| An edit is rejected                    | Check semantic diagnostics, expected values, deletion review and the current revision. Strict commands cannot leave required metadata absent. |
| A retry conflicts                      | Keep the original command ID and content for an exact retry; use a new command after reviewing changed intent.                                |
| Encoding or decoding is refused        | Preserve the current checkpoint and original bytes. Inspect the reason and limits; do not discard receipts or unknown fields to force a save. |

No renderer, automatic data migration, universal transformation engine or
executable rule scripting is provided. Readonly types do not freeze caller data.

Review the [release notes](../../docs/consumer/release-notes.md) and
[migration guide](../../docs/consumer/migration.md) when upgrading. Package,
pack/profile and document-format versions are independent; changing one does
not migrate the others. Documentation bundled with an installed package describes
that package; repository documentation may include labeled previews.

## Support and license

Ask questions or report reproducible bugs in the
[issue tracker](https://github.com/anarchitects/anarchitecture-modeling/issues).
Include installed package versions, runtime and a small reproduction. Report
security issues privately to [johan@anarchitects.dev](mailto:johan@anarchitects.dev).

Licensed under [Apache-2.0](../../LICENSE); see [NOTICE](../../NOTICE).
The runtime helper `tslib` is separately licensed under 0BSD. The examples are
synthetic and do not claim conformance to a modeling standard.
See `THIRD-PARTY-NOTICES.txt` and `docs/rust/COPYRIGHT-library.html` in the
published package for bundled dependency notices.
