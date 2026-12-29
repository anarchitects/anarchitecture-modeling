# Release a portable Method Pack

The primary download is a versioned ZIP. An optional npm tarball contains
the same files plus a generated package manifest. The workspace package
and local `npm-stage` stay private. Each method needs its own scope,
rights review and [release authorization](releases.md).

## Select one project

For the first [ER release](https://github.com/anarchitects/anarchitecture-modeling/releases/tag/method-pack-er%400.0.1),
Nx selected `method-pack-er@0.0.1`. Its semantic
pin is `foundation-er@1.0.0`, M3 contract `1`, ZIP manifest format `1`.
The [ER guide](../packages/method-pack/er/README.md) covers the dialect,
minimum runtime versions and migration. New operators require compatible
runtime releases before a pack can depend on them.

Start with complete Git history and current tags. Review every prior
distribution channel. Use `first` only with empty history and a 0.0.0
source, then `next` for subsequent releases. Check that the preview selects
only the intended project. Apply once on a clean branch, review the private
manifest and Nx changelog and merge the source changes through normal review.
The example below previews a subsequent ER release.

```sh
export NX_NO_CLOUD=true NX_DAEMON=false
project=method-pack-er
mode=next
work=$(mktemp -d)
node tools/release/preview.mjs --changelogs "$work/preview.json" "$mode" "$project"
```

Stop if the preview returns `newVersion: null`. For a reviewed version
change, run the following once before preparing the candidate.

```sh
node tools/release/version.mjs "$mode" "$project"
```

Update [distribution.json](../packages/method-pack/er/distribution.json)
for the selected method. Record original sources, rights, scope, notes and
the reviewed compatibility impact (`none`, `patch`, `feature` or `breaking`).
Check examples and the guide for third-party or confidential content.
Verify Apache-2.0 clearance, contributor rights and the canonical LICENSE
and NOTICE. The builder checks metadata and file bytes. The owner determines
whether those rights cover the actual contents.

## Reproduce the reviewed bytes

Dispatch [Prepare a portable Method Pack](../.github/workflows/method-pack-candidate.yml)
on merged main. It has read access, uses no publishing credentials and retains
the candidate for seven days. Record the run, SHA and artifact link. Use a
clean checkout of that SHA with the workflow toolchain and immutable Yarn
install for independent verification. Omit `--npm` from both commands for ZIP
only. Use a fresh destination outside the checkout for each preparation.

```sh
python3 -B tools/method-packs/release.py prepare "$mode" "$project" "$work/candidate" --npm
# Point this at the downloaded workflow artifact after extraction
candidate="$work/candidate"
python3 -B tools/method-packs/release.py verify "$mode" "$project" "$candidate" --npm
node tools/method-packs/distribute.mjs "$candidate"
```

Preparation checks the Nx result against source and builds twice in separate
directories. Verify compares the entire set to a clean rebuild before running
consumers. Review the ZIP, `provenance.json` (source, Nx versions, semantic
pin, file inventory, hashes and notes), `SHA256SUMS` and optional tarball.
The Cargo application uses locked crates.io releases and the public byte loader.
Node-API and WASM check the same definitions from the ZIP or an offline install
of the verified wrapper. The authoring and local mutation tests remain in
[the normal pack targets](../packages/method-pack/README.md#build-and-verify).

## Attach and recover

The last command prints an owner review **template**. Check registry history,
existing releases and tags immediately before use. If npm is selected, check
name availability, scope publishing rights and the package's trusted publisher
configuration separately. A public 404 establishes none of those rights.
The current runtime publisher excludes Method Packs. Keep npm publication
disabled until the pack's own onboarding and authorized publishing path are
verified. ZIP distribution can proceed independently with a ZIP-only candidate.

After acceptance, the owner records the exact JSON in one fenced
`method-pack-release` block on the owning issue. Follow the
[tag controls](first-release-tags.md) for the authorized tag at the approved
source SHA. Restore the freeze. Create one draft for that existing tag using
the reviewed release notes. The attachment tool never creates tags, makes
drafts public or publishes to a registry.

```sh
issue=291
# Set comment to the numeric ID of the owner's authorization comment
node tools/method-packs/distribute.mjs "$candidate" "$issue" "$comment"
# For the authorized draft only
node tools/method-packs/distribute.mjs "$candidate" "$issue" "$comment" --attach
node tools/method-packs/distribute.mjs "$candidate" "$issue" "$comment"
```

The check retrieves the current owner record, validates the tag target,
compares prior tags with the reviewed Nx baseline, and downloads existing
assets. A complete matching set gives an empty missing list. On interruption,
retain the original bytes and record the failure. Run the read-only check,
obtain the owner's recovery decision and retry only missing draft assets.
A tagged rebuild uses the retained preview at the same SHA. Never recompute
a new version for a retry. Duplicates, extra files, changed bytes, a moved
tag or an incomplete public release stop the operation. Do not overwrite or
delete assets. Escalate a conflict to the owner for a corrected release.

Before making the draft public, confirm an empty missing list. After publication,
download from the public release page without credentials and repeat `verify`.
Record the release, tag, public links and hashes on the issue. For npm, compare
registry integrity and downloaded bytes with the same approved tarball. Skip
any matching published version. After an authorized registry publication,
repeat the Node example using the exact registry coordinate in a fresh directory
and verify provenance against the approved workflow and source.
