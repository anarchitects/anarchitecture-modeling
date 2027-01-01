# Modeling Workbench

Use the same headless Rust authoring and projection contracts in a native
host, in Node or in a browser. A host supplies a trusted profile, document
session and policy. Workbench builds a guarded command and previews its
effects. The host decides whether to persist it.

## Compatibility

Workbench 0.0.1 implements contract **1**. The trusted runtime tuple is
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

In a new Node 24 project on one of the supported hosts below, run

```sh
npm install --ignore-scripts --save-exact @anarchitects/modeling-workbench@0.0.1
node --input-type=module -e "import { runtime } from '@anarchitects/modeling-workbench'; console.log(runtime())"
```

Compare the printed tuple with the one above before using the package. For
Rust, follow the [native guide](https://docs.rs/crate/anarchitects-modeling-workbench/0.0.1).
Node supports macOS ARM64 and x64, Linux x64 glibc and musl, and Linux ARM64
glibc. The browser entry loads WebAssembly independently of Node.

## Build from source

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

For a Blueprint browser client, use the WASM import below. An Archimatrix
Node extension host can use the root import and omit initialization. Keep
the expected runtime tuple in trusted host configuration. Select the exact
model, profile, pack versions, rules, notation, theme and capabilities there.
Do not establish trust by copying the incoming document or calling
`runtime()` and accepting whatever version it reports.

```js
import { execute, init } from '@anarchitects/modeling-workbench/wasm';
await init();

function preview(context, session, target, name, identity) {
  function call(request) {
    const result = execute(context, session, request);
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

## Create an element with required members

A palette action starts a draft. An ER entity needs an identifier, and a
Relational table needs a key. Save the element, its members and the group
binding together so undo can reverse them in one transaction.

Save [atomic-creation.mjs](https://github.com/anarchitects/anarchitecture-modeling/blob/main/tools/workbench/atomic-creation.mjs)
in a clean Node 24 project on a supported host. The example uses only public
package entries. It runs the WASM client and Node-API host in one process
and supplies the installed WASM file during initialization.

```sh
npm install --ignore-scripts --save-exact \
  @anarchitects/modeling-workbench@0.0.1 @anarchitects/modeling-metamodel@0.2.1 \
  @anarchitects/modeling-core@0.1.1 @anarchitects/method-pack-er@0.0.1 \
  @anarchitects/method-pack-relational@0.0.1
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
