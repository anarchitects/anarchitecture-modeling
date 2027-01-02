# Portable Method Packs

Each cleared method lives in `packages/method-pack/<slug>/` and owns its
definition, examples, validation cases, provenance and release history.
This directory groups independent Nx projects. The shared runtime belongs
to modeling-metamodel. A host needs only the selected artifacts and compatible
runtime. Start with the [ER walkthrough](er/README.md) or the
[dimensional retail constellation](dimensional/README.md#read-the-retail-constellation).

The [Relational example](relational/README.md) pairs composite and business
keys across Customer, Order and OrderLine. Compare the same snapshot in
[JSON](relational/examples/customer-orders.json) and
[YAML](relational/examples/customer-orders.yaml). Its foreign keys use
`foundation:target-member-group@1` to check the selected key in order
and match the column types at each position.

The [ODCS example](odcs/README.md) models a typed order-line feed with a
zero-null rule, a latency objective and a named owner. Compare its
[JSON](odcs/examples/order-lines.json) and [YAML](odcs/examples/order-lines.yaml)
snapshots with the [ODCS document](odcs/tests/order-lines.odcs.json).
The [schema check](../../docs/proofs/odcs-pack-readiness.md) uses the
separate interchange document.

The [Bitol ODPS example](odps/README.md) follows the input of Dispatch
planning to the output of Order capture. Compare the [JSON](odps/examples/dispatch.json)
and [YAML](odps/examples/dispatch.yaml) snapshots. The [reference check](../../docs/proofs/odps-pack-readiness.md)
uses the published ODCS ZIP separately from model assessment.

## Implementation and independent review

Implement original definitions and tests within the selected scope while
seeking expert feedback. Record sources, rights and limitations. Resolve
specific restrictions on source access, reuse, names, brands and assets
before the affected use. Check distribution rights before publication.

Describe support through the features demonstrated by a particular version.
For independent validation, record the reviewer, scope, findings and their
resolution. Claim certification or endorsement only with evidence from the
issuer covering that artifact and version. A pack review does not certify
a consuming application or its generated results.

## What consumers receive

The primary artifact is `dist/portable/method-pack-<slug>-<artifactVersion>.zip`.
The deterministic ZIP uses plain UTF-8 data, stable entry order and fixed
timestamps. It contains no package manager metadata, scripts or bindings.

| File                             | Meaning                                                                                                                                                                                          |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `manifest.json`                  | Generated index with format `modeling-method-pack`, formatVersion 1, artifact ID and version, exact semantic pack pin, definition path, required and conflicting pins, example paths and license |
| `pack.json`                      | The single M3 `ModelingPackDefinition`, including declarative constraints and operator references                                                                                                |
| `examples/*.json`                | Named `DocumentSnapshot` examples selecting the exact semantic pin                                                                                                                               |
| `coverage.json` (optional)       | Exact artifact and pack pin, scope, limitations and applicable standard version for catalogue display                                                                                            |
| `workbench.json` (optional)      | Exact artifact and examples, profile-pinned presentation and either a bound diagram or document and topology defaults                                                                            |
| `README.md`, `LICENSE`, `NOTICE` | Method scope, provenance, usage, limitations and applicable terms                                                                                                                                |

Version the data artifact with Nx Release. A semantic change also needs
a new pack version and updated references. Keep the metamodel contract
version, document format and archive format independent. A metadata-only
artifact update can preserve the semantic pin.

Verify the source and integrity of the archive before unpacking it. Compare
its identity and supported format with the intended selection. Supply the
reviewed definitions, exact profile selections and approved rules to the
[public metamodel](../modeling-metamodel/README.md). Check diagnostics and
complete semantic coverage before accepting a model. The manifest never
grants trust or authorizes fetching a dependency. The current native example
consumer checks self-contained packs with no sibling dependencies.

## Catalogue coverage

A catalogue can show what a pack models before opening a document. Read
`coverage.json` at the root of a verified ZIP or the identical `./coverage`
export from its verified npm wrapper. For a release ZIP, check the file's
size and SHA-256 against `provenance.json` under `files`. A listed file that
is missing or altered fails verification.

The first artifacts with coverage are ER 0.1.0, Dimensional 0.0.2,
Relational 0.0.2, ODCS 0.0.3 and ODPS 0.0.2.

The format 1 manifest stays unchanged. If the companion is absent, show
“Scope unavailable” or link to that artifact's guide. The published 0.0.1
packs and ODCS 0.0.2 predate this file. Never borrow a summary from a newer
release. For example, ODCS 0.0.1 selected `foundation-odcs@1.0.0`, which
allowed integer and string properties. The [current summary](odcs/coverage.json)
also lists number because it targets `foundation-odcs@1.1.0`.

### Read a summary

After checking the installed package against your approved release, run
this example in Node 24. With a ZIP, apply the same checks to the adjacent
`manifest.json` and `coverage.json`.

```js
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const load = createRequire(import.meta.url);
function readCoverage(name) {
  const { exports } = load(name + '/package.json');
  if (!Object.hasOwn(exports, './coverage')) return null;
  const manifest = load(name + '/manifest');
  const summary = load(name + '/coverage');
  assert.equal(summary.formatVersion, 1);
  assert.deepEqual(summary.artifact, manifest.artifact);
  assert.deepEqual(summary.pack, manifest.pack);
  return summary;
}

console.log(readCoverage('@anarchitects/method-pack-odcs'));
```

Withhold the summary on an unsupported format or mismatched pin. Render
`scope` and each entry in `limitations` as plain text. An optional `standard`
identifies the reference by `name` and `version`. Modeling a subset of a
standard establishes neither interchange support nor certification. These
descriptions never grant capabilities, select rules or determine validation
coverage.

### Write a summary

Place `coverage.json` beside the definition. Use file `formatVersion` 1 and
copy the exact `pack` pin (ID, version and contract version) from the
consumer policy. Write a short scope and at least one concrete limitation.
Include `standard` only for a versioned standard. Review these statements
against the guide and cases when the pack changes. The builder rejects a
stale pin and supplies `artifact` from Nx Release. Leave it out of source.

See the [ER](er/coverage.json), [Relational](relational/coverage.json),
[Dimensional](dimensional/coverage.json), [ODCS](odcs/coverage.json) and
[ODPS](odps/coverage.json) examples.

## Optional Workbench overview

The [ER](er/workbench.json), [Relational](relational/workbench.json) and
[Dimensional](dimensional/workbench.json) examples use the same
[Workbench contract](../modeling-workbench/src/index.d.ts).
ER 0.1.0 and Relational 0.0.2 include the overviews. The original 0.0.1
archives predate them. Those releases select
`foundation-er@1.0.0` and `foundation-relational@1.0.0`, M3 contract `1`.

The [ER 0.1.1 example](er/README.md#split-shipments-in-sales-profile-2)
selects `foundation-er@1.1.0` for calendar dates, decimal amounts and
positive quantity declarations. Both trusted rules use
`foundation:member-group@1`. Published Workbench 0.0.1 supports this profile.

The [Relational 0.0.3 example](relational/README.md#sales-profile-2)
selects `foundation-relational@1.1.0` for pickup orders. It requires Rust
Metamodel 0.1.4 or npm Metamodel 0.2.4. For projection use Workbench npm 0.1.0
with embedded Rust Workbench 0.0.2 and Metamodel 0.1.4. Published Workbench 0.0.1 can still
project Sales profile 1.

The [Dimensional example](dimensional/README.md#project-the-retail-views)
selects `foundation-dimensional@1.2.0`. Use the companion's named retail
snapshot, even though `./example` still loads the smaller order-line star.
One companion can bind several views of the same snapshot. The released
Dimensional 0.0.2 wrapper predates this companion.

### Discover and verify

1. Select the artifact ID, version, digest and full profile independently.
   Verify the ZIP and its release checksums before extraction. Look for
   `workbench.json` at the ZIP root. For a release, verify its size and
   SHA-256 against the matching entry in `provenance.json` under `files`.
   A listed but missing or altered file is an integrity failure.
2. With a verified npm installation, check the package's `./package.json`
   export map for `./workbench`. That export resolves to the same JSON.
   Neither distribution adds a field to the closed format 1 manifest.
   Without this optional file, use the semantic snapshot directly.
3. For file format `1`, match the generated `artifact` with the approved
   manifest coordinate. Require `example` to name a file in
   `manifest.examples`. Match `presentation.profile` with the approved
   example profile, including its ID, version, ordered selections, pack
   versions and contract versions. Require presentation contract `1`.
   Reject mismatches before applying the example. Never resolve a newer
   pack or notation automatically.
4. For companion format `2`, check the same artifact and presentation
   pins for every file in `examples`. Use the default view instructions
   below. An unsupported companion can be set aside with a visible
   warning. Never infer a different semantic selection.

### Document and topology defaults

[ODCS](odcs/README.md#open-the-contract-document) and
[ODPS](odps/README.md#open-the-product-topology) use companion format
`2` with Workbench contract `1` and ZIP manifest format `1`. The current
Workbench already projects owners, properties, typed references, labels
and diagnostics. Companion format `1` requires a diagram occurrence.
Both methods have zero semantic relationships in their examples. Format
`2` describes how to present the existing entities without creating
occurrences, synthetic relationships or a second set of contract values.

The source file has four keys. The builder adds `artifact`.

- `formatVersion` is `2`.
- `examples` lists distinct manifest paths sharing one exact profile.
  Use the selected example's own model ID and revision.
- `presentation` is a contract 1 Workbench presentation with a label and
  meaning for every type in one Method Pack.
- `defaultView` gives the `kind` and ordered `sections`. Each section
  selects a unique type ID in that profile, assigns a role and lists
  every property once with its label. Join by the full projected type.
  Preserve entity names, IDs, constraints and indicators alongside fields.

Pass only `presentation` to the Workbench project request. Keep the
snapshot and session intact. For a verified projection, a host can select
rows for each section as follows.

```js
// Use the trusted context and current session with Workbench 0.0.1.
const result = execute(context, session, {
  kind: 'project',
  presentation: companion.presentation,
});
if (!result.ok) throw result.error;
const groups = sections(result.value, companion);

function sections(scene, companion) {
  return companion.defaultView.sections.map((section) => {
    const { target, label } = scene.palette.find(
      (entry) => entry.target.id === section.type,
    );
    const rows = scene.entities.filter(
      ({ type }) =>
        type.kind === target.kind &&
        type.id === target.id &&
        type.pack.id === target.pack.id &&
        type.pack.version === target.pack.version &&
        type.pack.contractVersion === target.pack.contractVersion,
    );
    return { ...section, label, rows };
  });
}
```

In a `document`, show `summary` first and navigate to `detail` and `grid`
sections. In a `topology`, only `component` rows become nodes. Attach
`input` and `output` members through `links.owner`. Keep `detail` rows
available on selection. A field reads `row.properties[field.property]`.
Use projected field definitions for edits. Resolve every reference by
kind, model ID and ID against the current projection.

| Field link      | Meaning                                                                                                                                   |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `navigate`      | Open the referenced element or member in its section.                                                                                     |
| `source`        | The input references its provider. Draw flow from the referenced output to this input.                                                    |
| `local-version` | Display the target ID and its required string field named by `versionProperty`. Open the local detail. External verification is separate. |
| `dependencies`  | Show the output's list of input references in declared order. Do not turn them into additional supply edges.                              |

On a checkpoint refusal, preserve the draft. Map semantic diagnostics
by `location.entity` and the property in `location.path`. Keep unplaced
diagnostics visible. Show stale command refusals and refresh the projection
from the accepted revision. For semantic diffs, join entity kind and ID
and highlight the changed name or property. Never show a previous
connection as current after a failed assessment. The host owns forms,
layout, navigation, external access and accessibility.

### Project the sales examples

For ER 0.1.1 and Relational 0.0.3 (Sales profile 2), use Node 24 with
`@anarchitects/modeling-workbench@0.1.0`, npm Metamodel 0.2.4 and Core 0.1.1.
[Verify the embedded versions](../modeling-workbench/README.md#compatibility). The host supplies its trusted Workbench context
including the model ID, profile, definitions, approved rules, capabilities,
runtime and theme. The examples use host tokens `paper` and `ink`.
The [executable check](../../tools/method-packs/workbench.mjs) builds this
context from each pack's reviewed test policy and runs both bindings.

For a new diagram session, take the selected snapshot and the verified
format 1 file as `overview`. Omit `overview` for the plain projection. Use the same
call for both packs.

```js
import { execute } from '@anarchitects/modeling-workbench';

function projectExample(context, snapshot, overview) {
  const input = overview
    ? {
        ...snapshot,
        views: overview.views,
        notationBindings: overview.notationBindings,
      }
    : snapshot;
  return execute(
    {
      ...context,
      notations: overview?.notations ?? [],
      multiplicityRules: overview?.multiplicityRules ?? [],
    },
    {
      checkpoint: { snapshot: input, commands: [] },
      history: { undo: [], redo: [] },
    },
    overview
      ? { kind: 'project', presentation: overview.presentation }
      : { kind: 'project' },
  );
}
```

Check `ok` before using the projected `value`. Each type has a label and
meaning. ER 0.1.0 displays two entity cards and one association labeled `orders`.
Relational 0.0.2 displays three table cards and two connectors labeled
`order_customer` and `line_order`. The unmodified snapshots project type IDs,
no meanings and no appearances.

Each `notations` entry is a Metamodel `NotationDefinition`. The example's
`views` and `notationBindings` use the public snapshot fields. The binding
selects a notation by pack pin, ID and exact notation version. A missing
version produces a checkpoint refusal with `notation.missing-definition`.
Report the refusal. A host may separately project the untouched example
without the file. Never discard bindings from an existing document to
force a successful projection.

### Instance multiplicities

An optional `multiplicityRules` array in `workbench.json` supplies trusted
projection rules independently of `presentation` and `displayHints`.
Each version 1 rule selects one relationship by full type reference,
including its exact semantic pack pin. Supply verified rules through
`Context.multiplicityRules` to a Workbench supporting this field.
Older readers and companions may lack this capability. Preserve saved
pins and treat unavailable evidence as unspecified.

- The [ER companion](er/workbench.json) uses `kind: "declared"`.
  `sourceProperty` and `targetProperty` select distinct string fields
  holding `0..1`, `1..1`, `0..*` or `1..*`. A missing or uninterpretable
  value leaves that end unspecified. A label selector alone carries no
  instance semantics.
- The [Relational companion](relational/workbench.json) uses
  `kind: "reference"`. `pairs` selects an assessed target-member-group
  or fixed-target-member-group binding. `keys` and `uniqueRoles` identify
  the key constraint and all its unique roles. Only a single matching
  binding to a designated unique target role supports this inference.
  `nullableProperty` selects a boolean on the referencing members.
  The source can occur zero or more times per target, with a maximum
  of one when its tuple contains a complete nonempty source key in any
  order. The target maximum is one. The target minimum is zero if any
  source member allows nulls, one if all disallow them, and unspecified
  when the available evidence cannot decide.
- The [Dimensional example](dimensional/examples/retail.json) has two
  Sales references to Date. Order date and Promised delivery date each
  pair a role with one key member. Neither declares how many dates a sale
  needs or how many sales may share a date. All four bounds on each
  relationship remain unspecified. A future pack could introduce explicit
  per-relationship properties and a pinned declaration rule. Adding a
  diagram default or counting key members cannot establish this.

The [Workbench guide](../modeling-workbench/README.md#relationship-multiplicities)
shows the public projection. The model stores no projected bounds.

### Portable display hints

A format 1 overview can include a sibling of `presentation` named
`displayHints`. Version `1` has three arrays. Empty arrays are valid.
See the [Relational](relational/workbench.json) and [ER](er/workbench.json)
files for the complete data.

- `namespaces` identifies an element `type` and its string `nameProperty`.
  Each entry in `members` selects an element type, its own `nameProperty`
  and a required `referenceProperty` targeting exactly that namespace type.
  Group by the resolved reference. Use the two names for display only.
  A type belongs to at most one namespace rule. Nesting is unsupported.
- `memberBadges` selects an element or relationship `type`, its
  `constraint` and an ordered `role`. For each bound member, show the
  suggested plain-text `badge` with its position in that group. A column
  can participate in several roles. Preserve the order of each role
  independently of column order.
- `cardinalities` selects a relationship `type` and distinct string
  properties `sourceProperty` and `targetProperty`. Label each end from
  that end's value. Keep the existing connector label.

Check the artifact and profile as above. All selectors are local to the
single exact method pack in the profile. The [validator](../../tools/method-packs/display-hints.mjs)
checks every selector against that definition, including types absent from
the current view. It runs during ZIP creation, npm staging and before the
example renders. An invalid selector or unsupported version must produce
a diagnostic before using any hints. With an older overview lacking
`displayHints`, keep the ordinary projected labels and occurrences.
Do not guess a namespace, badge or cardinality from an ID or prose.

The [plain-text example](../../tools/method-packs/render-overview.mjs)
uses the same function for both methods. In a repository checkout, extend
the projection example above with the verified pack and overview.

```js
import { renderOverview } from './tools/method-packs/render-overview.mjs';

const result = projectExample(context, snapshot, overview);
if (!result.ok) throw new Error(JSON.stringify(result.error));
console.log(renderOverview(result.value, pack, overview));
```

For a document without a saved diagram, project its own snapshot with
`{ kind: 'project', presentation: overview.presentation }` and use the same
renderer. It groups tables and views under their schemas. With a saved
diagram, select its actual occurrences and retain their identities and
notation bindings. Never inject the example layout into an existing model.
Hints grant no edit permissions and create no relationships. The host
chooses layout, localization, formatting, colors, widgets and interaction.

Run `yarn nx run-many -t binding-check -p method-pack-relational method-pack-er`
to exercise both installed binding paths. The [Relational test](relational/tests/cases.mjs)
creates two tables named Order in distinct schemas with a two-column
foreign key. The text host shows `archive.orders — line_order → sales.orders`
and marks the source columns `PK1 FK1` and `PK2 FK2`. The [ER test](er/tests/cases.mjs)
shows `Customer 1..1 — orders → 0..* Order`.

### Author another diagram overview

Add one optional `workbench.json` beside `pack.json`. Follow an existing example
and omit `artifact` in source. The builder inserts the Nx artifact identity.
Start from a declared snapshot with empty views and bindings. Supply a
`Presentation` for its exact profile, type references with labels and
meanings, notation definitions and at least one bound occurrence.
A relationship's optional `labelProperty` names a declared string property.
Bounds are sample view coordinates. The host owns rendering, layout policy,
theme values and accessibility verification. For custom tokens, supply
sample host `themes` in `tests/consumer.json`. The installed proof compares
projections across themes. Keep executable code out of the data archive.

## Add a method

1. Confirm the approved scope, naming rights, source provenance and license
   for the method. The current builder supports the repository's Apache-2.0
   assets. Resolve different terms before using it. Keep private or restricted
   sources out of the archive.
2. Use a lowercase hyphenated slug. Follow the [ER project](er/project.json)
   with name `method-pack-<slug>`, the three project tags and empty target
   entries for `build`, `test`, `npm-stage` and `binding-check`. These inherit
   the shared commands, inputs, outputs and caching from [nx.json](../../nx.json).
   Register the exact project in `release.projects` for independent versions.
   The graph check rejects reverse and sibling dependencies.
3. Keep a [minimal private workspace manifest](er/package.json) for Nx
   Release at `@anarchitects/method-pack-<slug>` with initial version `0.0.0`.
   Refresh the Yarn lockfile and use `init(method-pack-<slug>)` until release.
   The builder derives the artifact coordinate from this workspace metadata.
4. Commit [one canonical pack.json](#author-a-definition), add at least
   one `examples/<name>.json` and a README
   covering the method, rights, limitations and runnable examples. Use
   lowercase hyphenated example names. The optional npm wrapper exposes
   each by name and aliases the first in lexical order as `./example`.
   Add [catalogue coverage](#catalogue-coverage) for a reviewed summary.
5. Supply a separate [consumer policy](er/tests/consumer.json) with the
   expected semantic pin and exact approved rule references. Keep these
   tests outside the ZIP. In [tests/cases.mjs](er/tests/cases.mjs), export
   `cases({pack, examples, policy}, previousPack, corpus)` with v1 conformance
   cases and `change(pack, examples)` to mutate a disposable fixture and
   return a new semantic version. The harness updates the fixture pins.
   Exercise acceptance, invalid models, unsupported rules, comparison and
   round-trip, including a change supported by unchanged runtime binaries.
   For a diagram with display hints, export `checkView` as in the
   [Relational checks](relational/tests/cases.mjs).
   For companion format 2, also export `checkView` as in the
   [ODPS checks](odps/tests/cases.mjs). Assert the projected sections and
   references and return the example's guarded edit requests. The installed
   proof exercises those edits on both bindings, including stale revisions,
   save and reopen, semantic comparison and broken reference diagnostics.
6. Run the targets below for that project. Keep method-specific vocabulary
   and cases local. A scenario that needs a new operator belongs in a
   separate metamodel compatibility review.
7. For distribution, add [pack-specific provenance and release notes](er/distribution.json).
   Follow the [Method Pack release procedure](../../docs/method-pack-release.md)
   to prepare the versioned ZIP and optionally the matching npm wrapper.

## Author a definition

All workspace packs use `pack.json` for the M3 definition. Authors can use
YAML and convert it with the shared compiler. The standalone builder also
accepts a single `pack.yaml` or `pack.yml` source instead of JSON. Never
maintain two definitions. A small YAML input can declare one element type
without rules.

```yaml
id: catalog
version: '1.0.0'
contractVersion: '1'
displayName: Catalog
implementation: scaffold
dimensions: [method]
requires: []
conflicts: []
extensions: []
types:
  - kind: element
    id: catalog:item
    properties: []
    constraints: []
constraints: []
```

Use one UTF-8 YAML 1.2 mapping up to 4 MiB. Quote versions, multiplicities
and strings that resemble numbers, booleans or null. Use explicit `null`,
unique string keys and finite numbers in their canonical JSON spelling
within the safe integer range. For example, use `1` for a number and `'1'`
for a version. The build rejects duplicate keys, merge keys, anchors,
aliases, explicit tags, directives, empty values and lossy numbers.

The YAML build uses Node 24 and the workspace's pinned `yaml` development
dependency. From the repository root, convert a draft outside the project
and review the JSON before saving it as `pack.json`.

```sh
node tools/method-packs/yaml.mjs < draft.yaml > draft.json
```

### Show an example in both formats

Compare [order-line.json](dimensional/examples/order-line.json) with
[order-line.yaml](dimensional/examples/order-line.yaml). Both describe the
same snapshot. An optional `.yaml` or `.yml` example needs a matching
`.json` file with the same base name. The builder rejects differences in
values, types or array order. Object key order and comments are immaterial.
Only the JSON snapshot enters the ZIP and npm wrapper. Keep the independent
consumer policy in JSON.

## Load an unpacked ZIP in Rust

The [standalone consumer](../../tools/method-packs/native-consumer.rs)
uses only the two public crates. Its inputs are the unpacked directory,
expected artifact ID and version, semantic ID, version, contract and
dimension. Obtain those expectations independently of the archive.
The byte loader first shipped in [anarchitects-modeling-metamodel](../modeling-metamodel/rust/README.md#load-a-portable-method-pack)
0.0.3. The dimensional pack requires the member reference operator from
Rust metamodel 0.1.0 with core 0.0.2 or npm metamodel 0.2.0 with core 0.1.1.
For Relational Sales profile 1 use Rust Metamodel 0.1.1 or npm Metamodel
0.2.1. For profile 2 use Rust 0.1.4 or npm 0.2.4 with the same Core pins.
Prepare a `MethodPackSource` per unique
selected pin and call `load_method_packs(&profile, &sources)`. Supply each
dependency explicitly. Inspect diagnostics on failure. On success use
the returned packs and separately approved rules for model assessment.
The [runtime proof](../../docs/proofs/method-pack-runtime.md) covers
compatibility with the published runtimes.

## Build and verify

```sh
yarn nx run method-pack-er:build
yarn nx run method-pack-er:test
yarn nx run method-pack-er:binding-check
yarn nx run-many -t test binding-check --projects=method-pack-dimensional
yarn nx run-many -t test binding-check --projects=method-pack-relational
yarn nx run-many -t test binding-check --projects=method-pack-odcs
yarn nx run-many -t test binding-check --projects=method-pack-odps
```

The [builder](../../tools/method-packs/archive.py) uses the Python standard
library for JSON sources and ZIP handling. The cacheable test opens the
portable artifact in a standalone Cargo application and assesses examples
with the workspace Rust consumer. The fresh binding check loads the ZIP
with the locked public crates, runs `npm-stage`,
installs local tarballs, checks byte equality with the ZIP, and runs Node-API
and Node-hosted WASM with the pinned public runtime. Only `npm-stage`
creates `dist/npm/package.json`. Its files come from the already-built ZIP.

See the [runtime proof](../../docs/proofs/method-pack-runtime.md) and
[release controls](../../docs/releases.md). Registration and local builds
do not enable publishing or imply endorsement.
