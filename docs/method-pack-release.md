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
Use a ZIP-only candidate for the three GitHub assets. For an established
npm wrapper, also prepare and verify an npm candidate from the same commit
and compare both ZIP hashes. The npm upload uses the [protected Method Pack
workflow](#trusted-npm-publication). New package onboarding stays separate.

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
Record the release, tag, public links and hashes on the issue.

## Trusted npm publication

Use [method-pack-publish.yml](../.github/workflows/method-pack-publish.yml)
for one existing npm wrapper at a time. The runtime publisher and local
stages remain separate. Use the same reviewed main commit for the producer,
tag and publisher. Keep the GitHub ZIP available independently.

### Register the publisher

For each established pack, inspect the package-specific settings in npm.
The GitHub repository must be `anarchitects/anarchitecture-modeling`, the file
`method-pack-publish.yml` and the environment `npm-release`. Check the spelling
and the permission to publish. The workflow never stages a publication.
Use [npm trust](https://docs.npmjs.com/cli/v11/commands/npm-trust/) with owner
authentication. For example, inspect ER with

```sh
package=@anarchitects/method-pack-er
npm trust list "$package"
```

Only for an absent binding, register it and check the result.

```sh
npm trust github "$package" --repo anarchitects/anarchitecture-modeling \
  --file method-pack-publish.yml --environment npm-release --allow-publish
npm trust list "$package"
```

Resolve conflicting bindings with the owner. Never pass an npm token to the
workflow. Authorize the exact candidate separately from configuring trust.

### Approve and publish

After verifying both builds, use the ZIP review block above for GitHub.
For npm, generate a second review template from the verified npm candidate.
Set `run` and `artifact` to the numeric npm producer run and artifact IDs.

```sh
node tools/method-packs/distribute.mjs "$npm_candidate" |
  jq --argjson run "$run" --argjson artifact "$artifact" \
    '. + {authentication:"oidc",producerRun:$run,artifactId:$artifact}'
```

The owner records that exact JSON in a fenced `method-pack-npm` block on the
owning issue. Both blocks may share a comment. After publishing and verifying
the ZIP, dispatch with that issue and the numeric npm authorization comment ID.

```sh
gh workflow run method-pack-publish.yml --ref main \
  -f candidate_run="$run" -f candidate_artifact="$artifact" \
  -f issue="$issue" -f authorization_comment="$comment"
```

Review the successful intake and approve only the matching `npm-release`
deployment. The protected job checks the current approval, history, public
ZIP and tag again. The isolated Nx publisher requires byte-identical repacking
and uploads the wrapper on `latest` using GitHub OIDC. Check the publication
receipt, public tarball, channel and signed provenance against the source
and run. Repeat the guide from a clean install of the exact registry version.

On interruption reconcile the original run and public bytes first. Never
retry an upload based on a timeout. A matching version needs verification
only. A mismatch stops the release. For a confirmed missing version obtain
a fresh recovery decision and dispatch again instead of rerunning a job.
