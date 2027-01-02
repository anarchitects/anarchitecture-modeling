# Using Modeling Foundation

Modeling Foundation supplies host-neutral data contracts and bounded operations
for semantic models, profiles, diagram views and portable documents. Use
`@anarchitects/modeling-core` for identities and model/view structure; add
`@anarchitects/modeling-metamodel` for composition, semantic validation, notation
bindings, guarded commands, default proposals, history and document encoding.

This guide, the [API reference](api.md), [migration guide](migration.md) and
[executable example](examples/lifecycle.mts) are self-contained. Reading private
governance or a consumer application's repository is not required.

## Installation and compatibility

Metamodel pins an exact core version. The two version numbers can differ.
Keep your application lockfile. A core-only application can omit metamodel.

**Linux ARM64 with glibc and Intel macOS require 0.1.1 or later.**
Use metamodel 0.2.2 for [batch deletion inspection](api.md#match-proposed-edits-to-deletion-dependencies).
Use 0.2.3 for [notation registry validation](api.md#validate-a-notation-registry-before-opening-a-document).
Use 0.2.4 for [fixed type pairs in ordered groups](api.md#validate-a-fixed-pair-of-member-types).
See the [upgrade and rollback steps](migration.md#upgrading-to-metamodel-024).

```sh
npm install --save-exact @anarchitects/modeling-core@0.1.1 @anarchitects/modeling-metamodel@0.2.4
```

The pair includes prebuilt Node-API addons, browser WASM assets and TypeScript
declarations. Both packages depend on `tslib`. Running the examples requires
neither a compiler nor Nx. Use ES modules. No CommonJS build or TypeScript
runtime fallback is supplied.

| Verified host in 0.1.1     | Runtime and prerequisites                                |
| -------------------------- | -------------------------------------------------------- |
| Apple Silicon macOS 27.2.1 | Node 24.24.0, Node-API 10                                |
| Intel macOS 26             | Node 24.24.0, Node-API 10                                |
| Debian 12 ARM64            | Node 24.24.0, Node-API 10, glibc 2.36                    |
| Ubuntu 24.04 x64           | Node 24.24.0, Node-API 10, glibc 2.39                    |
| Alpine 3.24.4 x64          | Node 24.24.0, Node-API 10, musl 1.2.6                    |
| Apple Silicon macOS 27.2.1 | Safari 27.2, ES modules, import map and HTTP-served WASM |

See the [installed-package results](https://github.com/anarchitects/anarchitecture-modeling/issues/252) for
the archive hashes, tools and checks on each host. Linux ARM64 with musl
remains unsupported. The previous 0.1.0 pair has no native fallback for
Intel macOS or Linux ARM64. Review the [upgrade and recovery steps](migration.md#upgrading-to-011)
before changing your deployment.

On Linux, Node must be able to read `/proc/self/maps` to identify its active
loader. If import reports an unknown target, check that access and the
container's architecture and libc. For a missing addon, reinstall the matching
pair and preserve the complete `native/` directories when bundling.

The Node engine range is 24.x. These are the tested combinations. Other
browsers, bundlers, Electron applications, extensions and deployment targets
require their own installed-host checks. Before upgrading a deployed app,
[save its working build, manifest and lock](migration.md#upgrading-from-the-typescript-roots).

### Node

Save this as `catalog.mjs` and run `node catalog.mjs`.

```js
import { createModelId } from '@anarchitects/modeling-core';
import { packReference } from '@anarchitects/modeling-metamodel';

const id = createModelId('001');
const pack = packReference({
  id: 'catalog',
  version: '1',
  contractVersion: '1',
});
console.log(id, pack.id);
```

Expected output is `001 catalog`. The two roots resolve to the same native
modules as their explicit `/native` subpaths. Calls are synchronous. Preserve
each package's complete `native/` directory in the final deployment, including
the `.node` file for the target CPU and C library. An unsupported target or
unloadable addon fails at import. Check the actual runtime, architecture and
libc, restore the package from the lock on a supported host, and restart it.

### Browser

For a standalone example, create a new `public` directory and copy the complete
installed asset directories into it. Keep the generated modules and each
`backend_bg.wasm` together.

```sh
mkdir public
cp -R node_modules/@anarchitects/modeling-core/wasm public/core
cp -R node_modules/@anarchitects/modeling-metamodel/wasm public/metamodel
```

Save the following as `public/index.html`. The import map selects each
package's browser root. A resolver that honors conditional exports selects
the default import, also exposed as `/wasm`.

```html
<!doctype html>
<title>Modeling catalog</title>
<output id="result">Loading…</output>
<script type="importmap">
  {
    "imports": {
      "@anarchitects/modeling-core": "./core/index.mjs",
      "@anarchitects/modeling-metamodel": "./metamodel/index.mjs"
    }
  }
</script>
<script type="module">
  import * as core from '@anarchitects/modeling-core';
  import * as meta from '@anarchitects/modeling-metamodel';

  await Promise.all([core.init(), meta.init()]);
  const id = core.createModelId('001');
  const pack = meta.packReference({
    id: 'catalog',
    version: '1',
    contractVersion: '1',
  });
  document.getElementById('result').textContent = id + ' ' + pack.id;
</script>
```

Serve `public` over HTTP with module JavaScript for `.mjs` and
`application/wasm` for `.wasm`. For example, with Python 3 installed, run
`python3 -m http.server 8000 --bind 127.0.0.1 --directory public` and open
`http://127.0.0.1:8000/`. The page displays `001 catalog`. Stop the local
server with Ctrl+C.

Each package initializes independently. Calling a modeling function too
early throws. Concurrent calls to the same `init()` share a pending load.
If a fetch or compilation fails, surface the error, restore the matching
asset set and retry `init()`. Resume synchronous calls only after it succeeds.
On a version change, deploy modules and binaries together and reload the page.

### TypeScript

Use the exported package roots, `/native`, `/wasm` and `/package.json`
metadata subpaths. Paths under `src/` and `dist/` are private. The Node
declarations resolve to `dist/index.d.ts`. Browser declarations include
`init(): Promise<void>`. The Node checks used TypeScript 6.0.3 with strict
`NodeNext` and `Node16` ESM resolution and full declaration checking.
`Node16` is a compiler mode. The runtime requirement remains Node 24.

For TypeScript consumers, use `.mts`, or `.ts` with a nearest `package.json`
containing `"type": "module"`. A minimal verification configuration is:

```json
{
  "compilerOptions": {
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "target": "ES2022",
    "strict": true,
    "skipLibCheck": false,
    "outDir": "out"
  },
  "include": ["lifecycle.mts"]
}
```

For TypeScript, install a compiler with `npm install --save-dev typescript@6.0.3`, then copy
[lifecycle.mts](examples/lifecycle.mts) alongside that configuration, compile with
the consumer's local `tsc -p tsconfig.json`, then run `node out/lifecycle.mjs`.
The example prints a success message or throws on a violated expectation. It uses
only public package imports and the host's console; no Nx installation, custom
conditions, path aliases or application code are needed to run the emitted file.

The lifecycle example requires both packages; the core README provides a smaller
core-only JavaScript quick start. Installation writes dependencies and a lockfile;
the example itself only creates in-memory objects and prints results.

## Model, identity and views

Identity constructors accept nonblank caller-chosen strings and preserve their
exact bytes. TypeScript brands distinguish model, element, member, relationship,
view and occurrence IDs; they do not allocate globally unique IDs or authenticate
input. Renaming/reordering does not change identity. `ModelRevision` is an opaque
equality token supplied by the caller, not a timestamp or incrementing counter.

`createModel` makes an empty format-2 semantic model. Elements have semantic
containers; members have element owners; relationships connect element references.
Tagged `ModelValue` values distinguish scalars, lists, records and references.
The core reference tag requires a local target of the expected kind and ownership.
Since metamodel 0.0.4, a module can declare a record-valued
property for a target governed elsewhere. The host supplies observations to
verify its identity. See the [external reference example](examples/external-references.mts).

The semantic model contains no layout. A `DiagramView` contains occurrences pointing
at semantic identities, plus bounds/routes and permitted appearance overrides.
Multiple occurrences or views can present the same element without duplicating
semantic ownership. `validateViews` checks those references and geometry contracts;
it does not render a canvas or prove accessibility.

The model's `profile` contains **only `{ id, version }`**. The full selected profile
belongs in `DocumentSnapshot.profile`. Pass only those two fields to `createModel`;
TypeScript structural assignability does not strip extra runtime properties, and
the codec rejects unknown fields in its supported schema.

## Profiles, validation and notation

Consumers supply data-only `ModelingPackDefinition` registries and exact
`{ id, version, contractVersion }` pins. Ordinary modules use contract `1`. Metamodel also supports
`1.1` for additive profiles and `1.2` for modules declaring external references. Profiles select
at most one pack for each of five dimensions: abstraction, method,
processing-architecture, provenance and target. Composition verifies dependencies,
conflicts and definition collisions; array order does not grant override priority.
There is no automatic fetching, dynamic code loading, semver-range resolution or
implicit upgrade to a newer pack. Contract `1.1` additive profiles can attach properties and constraints to explicitly
bound types. The [example](examples/additive-profiles.mts) shows two modules
sharing one classification.

Use `validateModel` and inspect **status, structure, semantic coverage, diagnostics
and provenance**. `valid`, `invalid` and `unsupported` are different outcomes;
partial/not-run coverage cannot be treated as successful validation. The built-in
member-group operator checks bounded role/reference/ownership structure. A named
rule registration is not an arbitrary executable callback. Unknown rules and
opaque extensions do not acquire validated semantics by being registered.

`assessDocument` adds view, notation-binding and lifecycle checks to semantic
validation. An exact notation definition can resolve shape/token data and permitted
overrides, but `pending-host-verification` remains the accessibility assessment.
The host supplies a trusted theme and must verify actual rendering and interaction.

## Changes, defaults and live history

The example covers an explicit default proposal, exact plan retry, a session
default transaction, rename, stale-request rejection, undo/redo and reopen retry.

- `proposeDefaultPlan` makes one bounded pass over the supplied rule batch. It
  compares baseline/current/proposed values, preserves authored values and
  overrides, and reports conflicts/retired outputs instead of overwriting them.
  It does not execute expressions, cascade rules or delete retired outputs.
- `applyChangePlan` validates the guarded plan and returns a new state or a
  rejection; exact retained plan content can replay without applying twice.
- `prepareSemanticCommand` and `prepareViewCommand` prepare checkpoint candidates.
  Use `prepareSessionCommand` to coordinate supported edits/defaults/reversals
  with live history. Handle `prepared`, `replayed` and `rejected` separately.
- Inspect deletion impact/reversal before submitting removals. Supply reviewed
  dependencies and resolving operations in the same transaction; no automatic
  cascade, permission grant or arbitrary whole-document replacement follows.
- Full retained command content governs retry, not command ID alone. A fresh
  stale request rejects; reusing an ID with different content is not a retry.

Preparation never commits to shared state. Before adoption, the host authorizes
the actor and atomically rechecks the current revision against `expectedRevision`.
Revisions guard the whole snapshot, including views, receipts and baselines.
Actor/source/provenance strings do not authenticate users or establish an audit
trail. Storage, locking, collaboration and conflict UI belong to the host.

Default live-history policy: **100 transactions / 10,000 command receipts**.
Transaction eviction and `pruneDocumentHistory` remove only live stack eligibility;
they retain durable retry evidence. New receipts fail at capacity rather than
silently evicting it. Reopen starts empty undo/redo stacks, while retained receipts
can still recognize an exact retry. Undo/redo uses guarded inverse operations,
not blind replacement by an old snapshot.

The codec has a smaller **256 command receipts and 256 applied-plan receipts**
budget. The example sets session `maxReceipts` to 256, but that alone is not a
durability guarantee: plans, bytes, depth and other budgets also matter. Stage and
encode a candidate before durable adoption; handle refusal without changing the
current checkpoint. Do not delete receipts to force an encode: that changes retry
semantics and needs a deliberate retention/migration policy.

## Portable document codec and recovery

`encodeDocument` / `decodeDocument` preserve the historical identifier
**`archimatrix-document`**, **envelope version 1**, and **model format 2**.
The name is a compatibility identifier, not a host dependency. Package version,
pack version, metamodel contract version, envelope version, model format and model
revision are separate axes. None implicitly migrates another.

Codec outcomes distinguish unreadable/unrepresentable data (`not-decoded` or
`not-encoded`, reason `corrupt`, `unsupported-format` or `resource-limit`) from
decoded/encoded data classified `valid`, `invalid` or `unsupported`. A structurally
representable document may retain invalid/unsupported meaning for recovery; this
does not authorize editing. Future formats, unknown structural fields, malformed
UTF-8/JSON and unsafe/non-JSON data are refused rather than silently normalized.
Plain JSON opaque extension content is preserved, not executed or understood.
Decoded objects may have null prototypes; use structural/JSON comparisons rather
than prototype identity for supported data.

`decodeDocument` always returns `source`, the **original caller-owned byte array**,
including on refusal. It is not a defensive backup copy. Keep an immutable host
copy if recovery must survive mutation, and do not overwrite a file merely because
parsing succeeded. Encoding may change formatting; byte-for-byte file preservation
requires retaining those original bytes.

| Codec hard limit                             | Default maximum |
| -------------------------------------------- | --------------: |
| UTF-8 bytes                                  |           4 MiB |
| Nesting depth                                |              64 |
| JSON nodes                                   |          50,000 |
| General collection                           |           1,000 |
| String length                                |          65,536 |
| Entities                                     |           1,000 |
| Occurrences                                  |           2,000 |
| Each command/applied-plan receipt collection |             256 |

These are admission caps, not performance guarantees. Callers may lower codec
limits, not raise them beyond supported bounds. Use the exported
`DOCUMENT_CODEC_LIMITS` rather than duplicating constants in application logic.
No file I/O, atomic-save protocol, external-resource fetching, implicit migration
or storage adapter ships with the codec. `DocumentCommitPort` is only an interface.

## Versions and support boundaries

Core and metamodel have independent package versions. Metamodel declares the exact
core version it was prepared and verified with; matching numerical versions are
not a general requirement. Check the installed metamodel manifest rather than assuming matching package versions.

On `0.x`, compatible features and fixes increment **patch**; breaking changes
increment **minor**. These packages remain pre-stable; review compatibility notes before upgrading.
Check each release's API/data compatibility and migration notes; pin versions and
test before upgrading. No broader support matrix, support SLA or automatic
migration service is promised. Report security concerns privately to
**johan@anarchitects.dev**, with the exact version/commit and a sanitized reproduction.

Synthetic examples and proofs do **not** certify ArchiMate, 3NF, Kimball, Data Vault
or Medallion conformance. No licensed standard taxonomy, universal transformation
engine, renderer/editor framework, database adapter or governance enforcement
engine is shipped. Method packs and host applications own those concerns.
Metamodel 0.2.4 supports bounded additive profiles, external reference
properties, member references to relationship roles and ordered target groups. Consumers on 0.0.3 can use the existing local
reference and provenance contracts. See the [API reference](api.md) for the actual supported export surface
and [migration guide](migration.md) for consumer checks and rollback.

Incremental authoring is an [opt-in contract](authoring.md), with a
separate envelope and commit result. Existing strict consumers remain unchanged.
