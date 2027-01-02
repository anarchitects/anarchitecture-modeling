# Migrating a workspace consumer

Use this guide when replacing workspace/source imports with published packages
or upgrading an application that stores Foundation documents. See the
[consumer guide](README.md) for supported runtime and document contracts.

## Establish a reversible baseline

Record the application's current revision, Foundation imports, pack/profile pins,
lockfile, document formats and representative supported/invalid/unsupported
fixtures. Preserve recovery copies of files and retained retry receipts. Inventory
source aliases, `@archimatrix/source` custom conditions, workspace dependencies,
TypeScript references and build/packaging steps that currently supply Foundation.

Keep method packs, UI/rendering, host lifecycle, persistence, authorization,
collaboration and product integrations in their owning application. This migration
changes package resolution; it does not transfer those responsibilities or license
standard-specific material for redistribution.

## Replace resolution with exact artifacts

1. Select a reviewed core/metamodel release pair. Verify metamodel's exact core
   dependency, package integrity/provenance and license/notice contents. Lock both
   direct versions without ranges where the application imports both.
2. Replace `workspace:*`, `file:`, `link:` and sibling source references for these
   two packages with the released dependencies. Do not create a private shared
   package, synchronized fork or cross-repository source alias as an intermediate
   integration contract.
3. Import named symbols from `@anarchitects/modeling-core` and
   `@anarchitects/modeling-metamodel`. Replace deep `src/*`, `dist/*` and internal
   helper imports with the existing public contract, or request a deliberate
   upstream API change if no public equivalent exists. The exported
   `package.json` subpath is metadata only.
4. Remove Foundation-specific `@archimatrix/source` conditions, `paths` aliases
   and project references. Inspect other packages before removing shared settings
   they still need. Confirm ordinary ESM and strict NodeNext declaration resolution
   reaches installed artifacts without a source fallback.
5. Update the application's build, test, lint and packaging graph to consume the
   installed dependencies. Check required runtime dependencies are shipped by the
   application's distribution process. Nx is not required in the runtime.

Moving between these package entries does not itself change envelope 1/model
format 2 or profile pins. Do not rename the `archimatrix-document` identifier,
upgrade packs automatically or discard unknown content as part of installation.
The core/metamodel APIs remain subject to the [0.x policy](README.md#versions-and-support-boundaries).

## Verify the actual application

Run the consumer's own clean install, typecheck, build, tests and final artifact
checks using its resolved tools/targets. Record exact commands and versions.
The [portable lifecycle example](examples/lifecycle.mts) is a useful package probe;
it cannot replace application regression evidence.

| Concern           | Required consumer evidence                                                                                                                             |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Resolution        | No sibling source conditions/aliases; only expected packed runtime dependencies                                                                        |
| Behavior          | Stable IDs/references, exact profile conflicts, diagnostics/coverage, independent layouts, authored values, guarded edits/defaults and deletion review |
| Retry/history     | Exact retry before/after reopen; mismatched/stale requests reject; bounded undo/redo and receipt retention remain deliberate                           |
| Files/recovery    | Known document round trips; invalid, unsupported, future and corrupt inputs preserve originals; no implicit migration                                  |
| Commit authority  | Permission check plus atomic revision comparison; no adoption after conflict, encode failure or persistence failure                                    |
| Host distribution | Actual extension/app bundle includes needed packages; lifecycle, native/UI interaction and persistence regressions still pass                          |

Accept the new application path before retiring its old implementation and build
references. Check host-specific packaging and lifecycle behavior separately; the
portable example cannot prove that a native extension, server or browser host
works. Avoid shipping two competing Foundation implementations during transition.

## Upgrading to metamodel 0.2.4

Keep Core 0.1.1 with npm Metamodel 0.2.4, or Core 0.0.2 with Rust
Metamodel 0.1.4. Existing packs need no changes. Before adopting
[fixed type pairs](api.md#validate-a-fixed-pair-of-member-types), verify
every reader, including any runtime embedded in Workbench. Use a new
pack pin for the new rule. On rollback, restore the previous lockfile,
pack definitions and compatible checkpoints. With this rule, npm 0.2.3
reports partial coverage and Rust 0.1.3 rejects the operator at load time.

## Upgrading to metamodel 0.2.3

Keep Core 0.1.1 and install Metamodel 0.2.3. Rust consumers can use
Metamodel 0.1.3 with Core 0.0.2. After composition, optionally
[check notation definitions](api.md#validate-a-notation-registry-before-opening-a-document)
before offering a diagram. Keep the existing occurrence checks and renderer
contrast checks. Saved profiles, document formats and Workbench runtime
pins need no changes. To roll back, remove calls to the new check and
restore the previous lockfile.

## Upgrading to metamodel 0.2.2

Keep core at 0.1.1 and save your current lockfile before
[installing 0.2.2](README.md#installation-and-compatibility). Existing
single-edit calls, pack pins and saved documents remain compatible.
For [batch inspection](api.md#match-proposed-edits-to-deletion-dependencies),
pass the full ordered edit list. Recompute the review after a reorder or
revision change. Check unresolved references and ambiguous matches on each
runtime you deploy.

To roll back, restore the previous application and lockfile together.
Use the single-edit API on 0.2.1. Discard pending reviews and inspect the
current snapshot again before preparing a deletion.

## Upgrading to metamodel 0.2.1

Keep core at 0.1.1. Save your lockfile, pack and documents before
installing `@anarchitects/modeling-metamodel@0.2.1`.
Existing rules and document formats are unchanged. To adopt
[ordered target validation](api.md#matching-an-ordered-target-group),
use a new semantic pack pin. Verify a complete match, reversed targets
and a pair of different member types on each runtime you deploy.

On rollback, restore the previous lockfile, pack and matching documents
together. Keep documents using the new operator read-only on older hosts.
The npm 0.2.0 reader reports partial coverage and the Rust 0.1.0 portable
loader rejects the operator.

## Upgrading to metamodel 0.2.0

Keep core at 0.1.1. Save your current application and lockfile, then
install `@anarchitects/modeling-metamodel@0.2.0` and
rerun your saved documents on each runtime you deploy. Existing imports,
pack pins and document formats still work.

To enforce [relationship role membership](api.md#member-references-to-relationship-roles),
declare `memberReference` under a new pack version, bind the constraint
to each applicable member and register its rule. Test both a valid
reference and one pointing at another role on the same pair of endpoints.
Require complete coverage before allowing writes.

Readers through 0.1.2 cannot enforce the rule. For rollback, retain the
previous pack and matching documents alongside the application lockfile.
Restore them together. Keep documents using the new pin read-only until
a compatible reader is available.

## Upgrading to metamodel 0.1.2

From the 0.1.1 pair, keep core pinned to 0.1.1. Save your current build and
lockfile, then install `@anarchitects/modeling-metamodel@0.1.2`
in a separate build. Run `npm ls @anarchitects/modeling-core`
and check that every caller resolves core 0.1.1.

Keep the same imports, document formats and semantic pack pins. If you use
[portable Method Packs](api.md#portable-method-packs), test composition and
validation with the definitions your application trusts. Reopen copies of
saved documents before allowing writes. To roll back, restore the 0.1.1
build and lockfile together.

## Upgrading to 0.1.1

1. Save your working application, manifest, lockfile, pack versions and
   copies of strict checkpoints and drafts. Confirm you can restore this
   build on the target host.
2. Check [platform coverage and availability](README.md#installation-and-compatibility)
   and install the matching 0.1.1 pair in a separate build. Keep the public
   imports and the entire `native/` directory in each package. On Linux ARM64,
   use a glibc image. Alpine on ARM64 uses musl and has no matching addon.
3. Run `npm ci` on the deployment host and test imports, reopening and
   command retries with the saved copies before allowing writes. Existing
   packs need no change. To adopt the [ordered member rule](api.md#ordered-relationship-member-groups),
   version the pack separately and update every reader that must validate it.

To roll back, stop writes and restore the saved build and pack versions.
The published 0.1.0 pair has no native addon for Linux ARM64 or Intel macOS.
On those hosts, restore a known working application for that host. If you
previously used the TypeScript runtime, follow the
[0.0.4 recovery steps](#restore-the-004-application).

## Upgrading from the TypeScript roots

`@anarchitects/modeling-core@0.0.4` and `@anarchitects/modeling-metamodel@0.0.4`
are the last published pair with TypeScript runtime implementations.

### Upgrade to the Rust-backed 0.1.0 pair

1. Save a restorable copy of the working 0.0.4 application, including
   `package.json`, `package-lock.json`, any required configuration and its
   complete deployment assets. Keep an independent backup of the original
   document bytes and the inputs needed to retry the last command.
   Verify that a clean install from that lock works.
2. Check the [verified hosts](README.md#installation-and-compatibility).
   Install the exact pair in a separate application build.

   ```sh
   npm install --save-exact @anarchitects/modeling-core@0.1.0 @anarchitects/modeling-metamodel@0.1.0
   npm ls @anarchitects/modeling-core @anarchitects/modeling-metamodel
   ```

3. Keep the existing named root imports. In [Node](README.md#node), preserve
   the prebuilt addon and test the final artifact on the deployment host.
   In a [browser](README.md#browser), deploy the matching modules and WASM
   files together. Await each package's `init()` before enabling commands.
   Reject a failed load and give the user a retry after the assets are repaired.
4. Save the new manifest and lock together. Use `npm ci` in a clean build
   and test a copy of each representative checkpoint. Confirm the revision,
   assessment, retained receipt and exact command retry. Exercise both strict
   documents and any authoring drafts before allowing writes.

The release changes the runtime requirements. There is no TypeScript
implementation to fall back to on an unsupported host. Existing model
format 2, strict envelope 1 and the separate authoring envelope 1 retain
their meanings. Keep the application's existing pack and policy pins.

### Restore the 0.0.4 application

Stop new writes and preserve the current files before reverting. Restore
the previous application code, configuration, **both** saved npm files and
the previous deployed assets together. Run `npm ci` at that restored
revision, then restart the host or reload the browser. Installing an older
package on top of the new application can leave incompatible initialization
calls, cached modules or transitive dependencies.

Use copies of checkpoints written by 0.1.0 to check recovery.

- For strict data, call `decodeDocument` with the original context.
  Reopen the session and retry the original command. Expect `replayed`
  and the original receipt without a second edit.
- For a draft, the strict reader returns `unsupported-format`. Use
  `decodeAuthoringDocument` with the original authoring context and policy.
  The tested incomplete draft reopened as `incomplete` and the import
  retry returned `authoring-replayed`.
- Check the saved revision, receipt identity and original bytes. Live undo
  and redo history starts empty after reopening. If the reader refuses the
  data or coverage is insufficient, keep the bytes intact and stay read-only.

The verified rollback used the 0.0.4 pair and a saved lock. The 0.0.2 and
0.0.3 readers replayed the tested strict checkpoint but refused the tested
draft. Consumers starting from earlier versions need their own recovery
test before adopting 0.1.0.

## Compatibility and rollback

Keep the previous accepted application artifact and dependency lockfile available.
On regression, stop new writes if necessary and restore that accepted application
and exact dependency set. Run its known-fixture and file-recovery checks before
resuming edits. Downgrading npm packages alone does not roll back document data,
pack versions or receipts.

If any proposed change alters serialized content or retry semantics, require an
explicit migration decision, reversible strategy and old/new reader evidence
before writes begin. Prefer recoverable read-only handling for content the old
reader cannot safely edit. Do not erase unknown fields, reinterpret unsupported
data or silently drop receipts to make a downgrade pass. Preserve original bytes
outside the mutable decode result and coordinate backups/restore with the host.

Accept package compatibility, application behavior and local-source cleanup
separately. Successful Foundation tests or a merged migration PR are not evidence
of a deployed application release or permission to publish one.

## Opt-in incremental authoring

No migration is required for strict consumers. Adopt the distinct authoring API
and envelope explicitly; old readers reject its format and preserve original
bytes. Even completed authoring documents do not downgrade automatically.
See [the authoring guide](authoring.md) for the import revision, policy binding,
replay semantics and host-owned authorization/atomic commit requirements.

## Adopting additive profiles and external references

Existing contract-1 documents need no migration. Metamodel 0.0.3 readers can recover
the tested contract-1.1 and contract-1.2 checkpoints and their original bytes,
but report unsupported semantics and reject strict edits. Upgrade readers that
must edit these documents before enabling the new pins.

- To enrich existing types, select the exact contract-1.1 additive pack and the
  modules it binds. Supply any newly required values before adopting the new
  profile. See the [additive profile example](examples/additive-profiles.mts).
- To store an external reference, select a new version of its declaring module
  with contract `1.2`. Populate the declared property with the external
  authority and stable identifier. A foreign local model ID is still invalid.
  Supply trusted observations and freshness policy again when reopening the
  checkpoint. Missing evidence permits recovery with partial coverage.
  See the [external reference example](examples/external-references.mts).

Keep the previous checkpoint and pack pins for rollback. Restoring the previous
application requires a checkpoint that its reader can safely edit. Changing the
pin alone discards the meaning of the new properties.
