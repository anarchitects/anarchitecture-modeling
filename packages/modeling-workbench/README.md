# Modeling Workbench

Use the same headless Rust authoring and projection contracts in a native
host, in Node or in a browser. A host supplies a trusted profile, document
session and policy. Workbench builds a guarded command and previews its
effects. The host decides whether to persist it.

## Compatibility

Published Workbench 0.0.1 implements contract **1**. The trusted runtime tuple is
`{ contract: 1, workbench: '0.0.1', core: '0.0.2', metamodel: '0.1.1' }`.
These runtime versions refer to the embedded Rust crates.

| Surface              | Dependency pins and entry                                                                                                       |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Rust 1.100.1         | `anarchitects-modeling-workbench` with `anarchitects-modeling-core = "=0.0.2"` and `anarchitects-modeling-metamodel = "=0.1.1"` |
| Node 24, Node-API 10 | `@anarchitects/modeling-workbench` or its `/native` entry                                                                       |
| Browser              | `@anarchitects/modeling-workbench/wasm` with asynchronous `init()`, then synchronous calls                                      |
| Public types         | `@anarchitects/modeling-core@0.1.1` and `@anarchitects/modeling-metamodel@0.2.1`                                                |

The JS entries use the Rust implementation and share the Metamodel document
and command shapes. Use plain JSON data, finite numbers and safe integers.
Unsupported JS values can throw before transport. Check the returned
`ok` discriminant for input and Workbench refusals, then the preparation
`status` for semantic rejection, replay or a candidate. Keep diagnostic
locations, severity and codes. Treat the projection as derived data.
Accessibility and rendering remain with the host.

## Install and check

### Node host

Install Workbench in a Node 24 project on a supported host. It pins the
Core and Metamodel npm packages listed above. Check the native entry at
startup against the **embedded Rust versions**.

```sh
npm install --ignore-scripts --save-exact @anarchitects/modeling-workbench@0.0.1
node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import * as api from '@anarchitects/modeling-workbench/native';

assert.deepEqual(api.runtime(), {
  contract: 1,
  workbench: '0.0.1',
  core: '0.0.2',
  metamodel: '0.1.1',
});
JS
```

Node supports macOS ARM64 and x64, Linux x64 glibc and musl, and Linux ARM64
glibc. For Rust, follow the [native guide](https://docs.rs/crate/anarchitects-modeling-workbench/0.0.1).

### Angular browser host

Run the npm install command above in an Angular app that uses `node_modules`.
For `@angular/build:application`, append this object to the build target's
[`options.assets`](https://angular.dev/reference/configs/workspace-config#assets-configuration)
in `angular.json`. Copy only the browser modules and binary together. The
loader resolves `backend_bg.wasm` relative to its own module URL.

```json
{
  "glob": "**/*.{mjs,wasm}",
  "input": "node_modules/@anarchitects/modeling-workbench/wasm",
  "output": "workbench/"
}
```

Call this helper in the browser after the app starts. Use the document base
so that `<base href="/studio/">` loads `/studio/workbench/index.mjs`, even on
a nested route. Keep the trailing slash. The type query uses the public
declarations while the dynamic import loads the copied entry at runtime.

```ts
export async function loadWorkbench() {
  const url = new URL('workbench/index.mjs', document.baseURI);
  const api = (await import(
    /* @vite-ignore */ url.href
  )) as typeof import('@anarchitects/modeling-workbench/wasm');
  await api.init();
  const pins = api.runtime();
  if (
    pins.contract !== 1 ||
    pins.workbench !== '0.0.1' ||
    pins.core !== '0.0.2' ||
    pins.metamodel !== '0.1.1'
  ) {
    throw new Error('Workbench runtime mismatch');
  }
  return api;
}
```

On either host, stop before opening a session or submitting commands if
initialization or a pin check fails. Check the installed versions and
redeploy matching assets together. Never adopt the reported versions as
the expected pins. A connected server must check its own runtime independently.

**Verify both browser builds.** For a host mounted at `/studio/`, set
`build.options.baseHref` to `"/studio/"`. Run `ng serve` and then
`ng build --configuration production`. Serve the built browser directory
over HTTP at the same path. Check both deployments.

1. Call `await loadWorkbench()` and confirm it returns the checked API.
2. In the Network panel, check that `/studio/workbench/index.mjs` and its
   sibling modules load as JavaScript and `/studio/workbench/backend_bg.wasm`
   returns HTTP 200 with `Content-Type: application/wasm`. An HTML fallback
   indicates a path or server configuration error.
3. Check that the browser requests no `.node` addons and that none appear
   anywhere in the built browser directory.

## Build from source

The current workspace embeds Rust Metamodel **0.1.4** and uses npm Metamodel
**0.2.4** for public types. The published pins above still apply to Workbench
0.0.1 from the registry. Keep the host and client on the same trusted tuple.
A mismatched context is refused with `runtime-mismatch`. Reopen a saved
session under the host's verified context without rewriting its document.
When running the creation or deletion example against a **locally built**
Workbench, pass `--workspace` to select the local tuple explicitly.

Use the repository's Yarn 4.19.0 install, pinned Rust toolchain, Python 3.13,
the `wasm32-unknown-unknown` target and wasm-bindgen CLI 0.2.130. Set
`WASM_BINDGEN` if the CLI is outside PATH. The first run needs the published
Core and Metamodel crates and npm packages, the locked Cargo archives and Rust
license documents.

```sh
yarn install --immutable
cargo fetch --locked
yarn nx run modeling-workbench:workbench-pack
yarn nx run modeling-workbench:workbench-check
# Also exercise a real Safari session on macOS
yarn nx run modeling-workbench:browser-check
```

The check targets build their own inputs. The individual producers are
`modeling-workbench-node:node-build` and `modeling-workbench-wasm:wasm-build`.
A local archive carries the host addon and browser entry. PR CI collects
macOS arm64 and x64, Linux x64 glibc and musl, and Linux arm64 glibc into one
archive and runs installed checks on each host. Check the receipt for the
actual included targets. Unsupported Node hosts fail explicitly.

In a clean consumer directory, set `ARTIFACTS` to the absolute path of
`dist/workbench` and run the relevant install.

```sh
npm install --ignore-scripts "$ARTIFACTS/anarchitects-modeling-workbench-0.0.1.tgz"
# For a Rust consumer
tar -xzf "$ARTIFACTS/anarchitects-modeling-workbench-0.0.1.crate"
cargo add --path ./anarchitects-modeling-workbench-0.0.1
```

See the [Rust host flow](https://github.com/anarchitects/anarchitecture-modeling/blob/modeling-workbench@0.0.1/packages/modeling-workbench/rust/README.md)
for `Workbench::open`, `Authoring::prepare` and `Workbench::reconcile`.
For a browser, serve the installed WASM files together, including
`backend_bg.wasm` as `application/wasm`. Calls before initialization throw.
Concurrent calls share initialization and a rejected fetch can be retried.

## Integration example

Pass the checked API to `preview`. A Blueprint browser client can use
`const api = await loadWorkbench()` from the Angular example. An Archimatrix
Node extension host can use the native import above without `init()`. Keep
the expected runtime tuple, model, profile, pack versions, rules, notation,
theme and capabilities in trusted host configuration. Never take these
settings from the incoming document.

```js
function preview(api, context, session, target, name, identity) {
  function call(request) {
    const result = api.execute(context, session, request);
    if (!result.ok) throw new Error(result.error.code);
    return result.value;
  }
  const rename = call({ kind: 'rename', target, value: name });
  const command = call({
    kind: 'command',
    ...identity, // stable id, actor, source and fresh nextRevision
    intent: { kind: 'edit', edits: [rename], deletionReviews: [] },
  });
  return { command, result: call({ kind: 'prepare', command }) };
}
```

- **Local editing** keeps drafts separate until the local host authorizes and
  atomically saves the prepared candidate at its expected revision. Use
  `project` with optional versioned presentation data for palette, entities,
  fields, ports and views. Keep selection, hover and drag previews outside the
  document. A final `place` edit changes durable view state.
- **Connected editing** sends the unchanged command and exact context pins.
  The server authenticates independently, checks permission and pins, prepares
  against its own current session, then compares the revision and commits in
  one transaction. Ignore client candidates and authorization assertions.
  A replay returns the retained receipt and current canonical session.
- **Recovery** calls `execute(context, canonical, { kind: 'reconcile', command })`
  on a trusted response. On success use that canonical session, including any
  later revisions. Retry the identical command after a lost response. Refresh
  on stale state or receipt conflict. Review the edit before issuing a new
  command. Undo and redo require new guarded commands for live transactions.

The [synthetic client and host](https://github.com/anarchitects/anarchitecture-modeling/tree/modeling-workbench@0.0.1/tools/workbench)
exercise both profiles with unchanged artifacts. The in-memory store,
authorization stub and injected failures demonstrate the handoff only.
Products own durable storage, audit, access controls, rendering and their
own acceptance tests. No offline synchronization or automatic rebase is
provided. Publication, Blueprint adoption and installed extension acceptance
remain separate decisions.

## Relationship multiplicities

The workspace projection adds `multiplicities`. Published Workbench 0.0.1
predates this output. Use a matching runtime and public entry point.
With a trusted context and session, pass the rules from the verified
Method Pack companion separately from any presentation.

```js
function endpoints(execute, context, session, companion) {
  const result = execute(
    { ...context, multiplicityRules: companion?.multiplicityRules ?? [] },
    session,
    { kind: 'project' },
  );
  if (!result.ok) throw new Error(result.error.code);
  return result.value.multiplicities;
}
```

Join each result by its full `relationship` reference. There is one result
per semantic relationship, independent of the number of column pairs,
ports, diagrams or occurrences. **Source** counts source instances per one
target instance. **Target** counts target instances per one source instance.

Each end has `min` and `max`. Read each bound's `provenance` independently.

| Provenance    | Meaning                                                      | Example                                               |
| ------------- | ------------------------------------------------------------ | ----------------------------------------------------- |
| `declared`    | Explicit relationship property                               | Customer per Order has minimum 1 and maximum 1        |
| `derived`     | Follows from an assessed reference and the pack's key policy | An optional pickup order references zero or one store |
| `unspecified` | No supported evidence for this bound                         | A Date role in a sales star                           |

A known minimum is 0 or 1. A known maximum is 1 or the string
`"unbounded"`. An unspecified bound has no `value`. For example, an ER
Customer can have any number of orders, so the target maximum is
`{ provenance: 'declared', value: 'unbounded' }`. In contrast, the Sales
star's Promised delivery date has `{ provenance: 'unspecified' }` at both
bounds of both ends. One bound key member cannot establish participation.

Only supply rules approved for the exact selected pack. A mismatched
pin, duplicate selector or unsupported rule fails projection with
`invalid-input`. When a companion has no rules, leave the bounds
unspecified. Never transplant rules from a newer pin. Projection changes
no saved selections, commands or semantic data. A host may choose its own
labels, symbols and fallback styling. Those choices supply no evidence.

## Create an element with required members

A palette action starts a draft. An ER entity needs an identifier, and a
Relational table needs a key. Save the element, its members and the group
binding together so undo can reverse them in one transaction.

The current [creation example](https://github.com/anarchitects/anarchitecture-modeling/blob/main/tools/workbench/atomic-creation.mjs)
and [deletion example](https://github.com/anarchitects/anarchitecture-modeling/blob/main/tools/workbench/guarded-deletion.mjs)
use batch inspection, available since Metamodel 0.2.2. For Metamodel 0.2.1
use the [original creation example and install commands](https://github.com/anarchitects/anarchitecture-modeling/blob/3b2c64aef7a3e6bfed4920af3995bdd4fb1d4452/packages/modeling-workbench/README.md#create-an-element-with-required-members).

To try the new API on a supported Node 24 host, start at the repository root
after the build prerequisites above. The example uses the package root of
a locally packed Metamodel and the published Workbench. The creation client
loads the installed WASM file in Node and sends commands to the native host.

```sh
yarn nx run modeling-metamodel:build
demo=$(mktemp -d)
yarn workspace @anarchitects/modeling-metamodel pack --out "$demo/metamodel.tgz"
cp tools/workbench/atomic-creation.mjs tools/workbench/guarded-deletion.mjs "$demo/"
cd "$demo"
npm init -y
npm install --ignore-scripts --save-exact ./metamodel.tgz \
  @anarchitects/modeling-workbench@0.0.1 @anarchitects/modeling-core@0.1.1 \
  @anarchitects/method-pack-er@0.0.1 @anarchitects/method-pack-relational@0.0.1
node atomic-creation.mjs
```

Both runs first show why an incomplete draft fails, then create and undo
a Depot. The script trusts only these pinned Sales fixtures and their rules.
For user documents, supply the independently verified context described above.

1. **Read the palette.** Select the element tool and its mandatory constraint.
   The constraint pin identifies the binding. Use each role's `memberTypes`,
   minimum cardinality and ordering to prompt for members. The member tool's
   `fields` describe required inputs. These two forms each use one mandatory
   group. A blank group or unknown draft member keeps the form open.
2. **Allocate stable IDs before wiring references.** Use model-qualified
   references in the member owners, properties and groups. In ER the new
   integer attribute fills `er:parts` on `er:identifier`. In Relational the
   table references a new schema. Its columns are created in number, region
   order, but `rel:primary` binds region first. Optional roles get empty groups.
3. **Prepare one edit intent.** Create the prerequisite schema if needed,
   then the element, members and constraint. A bare element yields
   `validation.missing-constraint`. An omitted required field yields
   `validation.required-property`. Use the diagnostic's entity ID and path
   to highlight the input. Send the unchanged JSON command after a successful
   WASM preview. The example also compares rejected previews with native
   preparation. Only the authoritative host can accept a candidate.
4. **Inspect undo against the accepted session.** The inverse removes the
   group, members and elements. Review every removal, even when it has zero
   dependents. The example only accepts complete coverage and matches each
   reference to its removing operation in the inverse. Undo restores the
   original snapshot contents with a fresh revision and retains the receipts.

### When drafts depend on each other

Collect all required targets before submission. A Dimensional role's
`dim:via` needs a `dim:reference` relationship. An ODPS input's `odps:source`
needs an output, which can itself list inputs in `odps:inputs` and needs an
`odps:contract` reference. Keep unresolved links visible in the form. Reserve
IDs across the drafts and submit only a complete set of edits that Foundation
can stage and validate together. If preparation fails, keep the drafts for
correction. The two examples do not establish that arbitrary cycles are valid.

The examples share the existing command and projection APIs. Choosing which
objects to create, supplying values and resolving missing targets depend on
the host's workflow. Keep those choices in the form and semantic validation
in Foundation. These cases do not require a separate public draft builder.

## Review a deletion and its reversal

In the project created above, run `node guarded-deletion.mjs`. It uses the
native public entries and the published ER 0.0.1 Sales example.

**Inspect before deciding.** Workbench `inspect` on a proposed Customer
removal reports two attribute owners, the association source and the
identifier subject. The example adds a bound Customer card, giving the host
a fifth dependent. `available` only tells you that the host has the required
capabilities. Show the impact and let the user cancel, retain and redirect
references, or explicitly remove dependents. Never infer consent from inspection.

**Inspect the final order again.** Here the host keeps Order and the view.
It chooses six removals. Each needs its own `deletionReviews` entry, even
when `dependents` is empty. Keep the exact inspected `location`. Its path
addresses the original snapshot at this revision. Both `operationIndex` and
the indexes in `resolvedBy` refer to the final, zero-based edit list.

| Index | Removal                 | How its dependents are resolved                                               |
| ----- | ----------------------- | ----------------------------------------------------------------------------- |
| 0     | Customer card           | Operation 0 also removes the matching notation binding.                       |
| 1     | Association             | No dependents.                                                                |
| 2     | Identifier constraint   | No dependents.                                                                |
| 3, 4  | Customer number, Region | Operation 2 removes both references from the identifier.                      |
| 5     | Customer                | Map each owner, source, subject and card location to its own operation above. |

**Match proposed edits.** Metamodel's `inspectDocumentDeletion(snapshot, edits)`
returns each removal with its coverage and dependents. Each dependent pairs
the original location with `candidateIndexes`. For Customer, the five lists
are `[4]`, `[3]`, `[1]`, `[2]` and `[0]`. The example accepts a single match
only for the removals the host has already chosen. If a location has no
match or several candidates, ask the user to revise or confirm the edits.
For `partial` coverage, stop and consult the extension owner about opaque data.

**Check the review, then prepare.** Submit only selected indexes in
`resolvedBy`. A host can retain a dependent by proposing a replacement or a
property edit. `reviewDeletion(snapshot, edits, reviews)` checks the locations
and resolver indexes. A candidate can still leave a dangling reference, so
always run Workbench `prepare` and check its result. Adopt a prepared candidate
only after authorization and a revision check.

**Reinspect undo and redo.** Use the live session and the original transaction
ID with Workbench `inspect`. Metamodel's `inspectDocumentReversal` supplies
the ordered `execution.edits` when ready. Build reviews for any removals and
issue a fresh command. Here undo recreates the objects and card. Restored
records can occupy new array positions, so redo rejects the original review
even though the IDs match. Recompute it against the restored session.
