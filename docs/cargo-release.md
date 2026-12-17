# Preparing Modeling’s Cargo release

Modeling maintains a local adapter for its two semantic crates. It uses the public Nx Release `ReleaseClient` and `VersionActions` APIs on Nx 24.1.1. Nx owns version intent, dependent selection and changelogs. Cargo owns lock resolution and packaging. Plugins assessed Monodon 3.0.0 and found gaps in inherited versions, dependency names and propagation of lock failures. Johan accepted the local route for these two crates. [Modeling decision](https://github.com/anarchitects/anarchitecture-modeling/issues/154#issuecomment-7687514955) · [Plugins disposition](https://github.com/anarchitects/anarchitecture-plugins/issues/696#issuecomment-7735592595)

| Nx project and tag prefix | Distribution identity                     | Preparation                  |
| ------------------------- | ----------------------------------------- | ---------------------------- |
| `modeling-core-rust`      | `modeling-core` on crates.io              | Cargo release driver         |
| `modeling-metamodel-rust` | `modeling-metamodel` on crates.io         | Cargo release driver         |
| `modeling-core`           | `@anarchitects/modeling-core` on npm      | Existing npm release wrapper |
| `modeling-metamodel`      | `@anarchitects/modeling-metamodel` on npm | Existing npm release wrapper |

These published identities use `{projectName}@{version}`. Node and WASM adapters contribute payloads to their owning npm package. The assembly receipt records the semantic versions, builder identities, payload digests and enclosing tarball digest. Metamodel records both semantic crates. The CI producer compares these versions with separately staged crate evidence.

## Branded Cargo transition

[ADR 0006](adr/0006-capability-first-project-layout.md#branded-cargo-identities-approved-17-december-2026)
records Johan's #240 decision. The [offline rehearsal](proofs/branded-240/README.md)
uses unpublished archives. [#242](https://github.com/anarchitects/anarchitecture-modeling/issues/242)
tracks implementation. The release driver reads the crate names from Cargo
metadata. **Both branded manifests are prepared at 0.0.1 and remain
unpublished.** Metamodel requires branded core at exactly that version. Private
bindings and the conformance harness use Cargo aliases to keep their internal
imports stable. The [published pair](../README.md#native-rust) remains available.

| Existing Nx owner         | New crates.io package             | New Rust import                   | First version |
| ------------------------- | --------------------------------- | --------------------------------- | ------------- |
| `modeling-core-rust`      | `anarchitects-modeling-core`      | `anarchitects_modeling_core`      | `0.0.1`       |
| `modeling-metamodel-rust` | `anarchitects-modeling-metamodel` | `anarchitects_modeling_metamodel` | `0.0.1`       |

### Selecting the release history

The [identity check](../tools/release/distribution-identities.mjs) matches
each semantic manifest to its Nx root and rejects a mixed pair. Review the
`distributions` in the preview receipt alongside the source revision, tag
list and patch. The [Cargo driver](../tools/release/cargo-version.mjs)
uses a separate Nx Release configuration for the selected pair.

| Manifest pair | Tag pattern                            | Changelog under each Rust root |
| ------------- | -------------------------------------- | ------------------------------ |
| Original      | `{projectName}@{version}`              | `CHANGELOG.md`                 |
| Branded       | `anarchitects-{projectName}@{version}` | `CHANGELOG.anarchitects.md`    |

The first branded notes start after the #241 merge at `a7032943`. Both
original Rust tags remain at `a01e503120a8d1aa76431a17e8b3507bab79a0b8`.
Keep their changelogs, [#208 receipts](https://github.com/anarchitects/anarchitecture-modeling/issues/208#issuecomment-7766757661)
and the npm 0.1.0 histories intact.

### Remaining release steps

1. **Review the prepared pair.** Johan confirmed no prior official distribution
   for either branded identity. From `294debf3`, Nx calculated 0.0.1 for each
   crate and pinned metamodel to branded core `=0.0.1`. Review the
   [two commits together](releases.md#independent-lifecycles), including
   the generated changelogs and both locks. The npm packages stay at 0.1.0.
2. **Check the merged source.** Run `prepared-first` before tagging. Require
   an empty patch and the two branded tags in the receipt. The
   [Cargo-only controller](production-registry-controls.md#first-branded-cargo-release)
   accepts only this pair. Both first-release modes reject existing tags
   for the selected identities.
3. **Rebuild and qualify.**
   Repeat the [README checks](#next-cargo-release-prerequisite) and clean
   consumer and binding proofs against the final source and bytes. Reassess
   npm version impact separately before distributing any rebuilt payload.
4. **Recheck ownership and authorize separately.** Verify both intended names,
   all prior channels, new tag protections, first-publish eligibility for
   `vrxj81` and protected credentials. Stop for unexpected ownership or history.
   Obtain fresh readiness and publication decisions for the exact versions,
   tags and digests under the [operator runbook](production-registry-controls.md#first-branded-cargo-release).
   Publish branded core first. Verify owner, index, checksum and installation
   before metamodel. A partial attempt requires readback before any further
   write. Configure and verify routine trust for each new identity.
5. **Notify consumers after verification.** Publish a release note with both
   names, the exact dependency, imports, rollback instructions and registry
   receipts. Update the public guide and send the relevant evidence to the
   maintainers in the [handoff index](proofs/published-209/README.md#consumer-handoff-index)
   through separately approved communications. Record delivery links on the
   release issue. Preserve old versions and receipts. Any deprecation or yank
   needs a separate Modeling decision. Consumers own their upgrades.

## Next Cargo release prerequisite

The [0.0.1 registry checks](https://github.com/anarchitects/anarchitecture-modeling/issues/209) found short README stubs in both published crates. Those archives remain immutable. The [core](../packages/modeling-core/rust/README.md) and [metamodel](../packages/modeling-metamodel/rust/README.md) guides now live with the Rust sources. Modeling maintainers must complete the first two checks for each affected crate before marking its next candidate ready.

1. Review the [documentation checklist](package-documentation.md#rust-crates). Update dependency pins and versioned API links with the versions calculated by Nx. Replace preview instructions with public installation steps and check imports and links against the final identities.
2. Run `tools/cargo/stage-candidates.py` on the prepared source. It checks each packed README against the source, runs its example in an independent application with the exact archived dependencies and records the matching output in `evidence.json`. Review the toolchain, license, notices and output alongside the archive hashes. Rebuild and repeat after any change.
3. After separately approved publication, verify the rendered crates.io README, versioned docs.rs API and public links, and repeat the example from the public registry. Retain the results with the release evidence.

## Preview and apply

On a clean checkout of the complete preparation, verify the versions before
building the production candidate. This preview must leave source unchanged.

```sh
python3 tools/release/cargo-release.py preview tmp/cargo-prepared.json prepared-first
```

The `first` preview and apply commands below describe the earlier preparation
from the 0.0.0 baseline. Both unprefixed crates have published
versions. For those identities use `next` and follow the
[subsequent release runbook](production-registry-controls.md#subsequent-releases)
before preparing production artifacts.

Start with a clean checkout, full history, current release tags, the pinned Yarn installation and the workspace Rust toolchain. The release rehearsal used Node 24.24.0, Yarn 4.18.1, Nx 24.1.1 and Homebrew Cargo/rustc 1.100.1. Populate both locked dependency caches in advance. The calculation runs offline against a disposable checkout. Python 3.11 or later is required for the driver.

```sh
cargo fetch --locked
cargo fetch --locked --manifest-path tools/conformance/rust/Cargo.toml
mkdir -p tmp
NX_NO_CLOUD=true node tools/release/distribution-identities.mjs
python3 tools/release/cargo-release.py preview tmp/cargo-first.json first
```

Use `first` only after confirming the crate has no previous distribution. It requests the policy’s initial `0.0.1` from Nx. For `next`, each source version must match its latest reachable release tag and that tag's manifest. A matching version under the old name cannot establish a branded release. An optional trailing list selects exact Rust Nx project names. Selecting core includes the dependent metamodel patch when core advances.

Inspect the receipt’s source SHA, selected projects, proposed tags and full patch. The patch includes each selected crate’s version and changelog, metamodel’s exact path-and-version dependency, and both the product and conformance lockfiles when affected. Each semantic crate gains its own explicit version on first release. Private adapters keep their workspace version and publication restrictions. Cargo changelog headings omit the rehearsal date so a preview can be applied on a later day.

From the same clean source, apply the reviewed receipt during authorized release preparation.

```sh
python3 tools/release/cargo-release.py apply tmp/cargo-first.json first
git diff
git status --short
```

Apply recalculates in a fresh checkout, validates locked Cargo resolution, compares the full result with the receipt, then applies the patch to the operator’s working tree. New changelogs appear as untracked files for review. A failed lock update or mismatched receipt leaves the source checkout clean. Restore the required inputs and preview to a new receipt before retrying. Review the Cargo and npm source deltas at their respective baselines. [npm source versioning](releases.md#source-versioning-and-release-sequence)

For the [first production candidate](production-registry-controls.md#handoff-from-207-to-208),
the workflow ran `preview tmp/cargo-first.json prepared-first` before tagging.
It checked the two committed `0.0.1` versions, the exact metamodel dependency
and frozen lockfiles. That mode applies only to first publication.

## Rehearsal evidence

The [release rehearsal](../tools/release/prove-cargo-release.py) uses two
disposable repositories. The #242 case starts from the #241 merge, imports
the four original release tags and simulates branded manifests at 0.0.0.
It checks the initial 0.0.1 pair, refusal of the old tags for `next`, refusal
of a repeated first release, a no-op and independent subsequent fixes.
It exercises version and lock resolution only. Archive and binding qualification
must run on the eventual source.

The historical matrix below starts from #218 at
`e23a0e6f6dcd95adeca4ab644bb53b238228bce5`. The first command runs both
release rehearsals. Use a new evidence directory each time. The remaining
commands check binding selection and replay recovery on retained #183 archives.

```sh
python3 tools/release/prove-cargo-release.py --evidence tmp/242/release-proof
NX_NO_CLOUD=true node tools/binding-candidates/graph-check.mjs
python3 tools/release/rehearse-binding-recovery.py --post-move tmp/183/producer/npm-binding-candidates tmp/183/cargo/registry
```

| Case                                   | Observed Cargo version result                                            | npm and binding evidence                                                                                   |
| -------------------------------------- | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| Historical baseline                    | Both first releases preview and apply at `0.0.1`                         | Both npm entries independently preview and apply at `0.0.5` from their `0.0.4` tags                        |
| Semantic core fix, selecting only core | Core and metamodel advance to `0.0.2`, with metamodel requiring `=0.0.2` | Both npm binding candidates rebuild                                                                        |
| Semantic metamodel fix                 | Metamodel advances to `0.0.2`, core remains at `0.0.1`                   | Metamodel’s npm binding candidate rebuilds                                                                 |
| Private binding change                 | Neither crate advances                                                   | The owning npm candidate rebuilds for a private binding input. A private `init` alone supplies no npm bump |
| No change                              | Empty patch and tag list                                                 | The npm documentation-only fixture selects no release                                                      |

Cargo packaged core `0.0.1` with metamodel `0.0.2` twice, verifying identical bytes, exact dependency and the archived core checksum in metamodel’s lockfile. The fixture rejects a misplaced Nx project, a modified preview receipt and an unresolvable harness lock. After the lock input is corrected, retry applies the expected two patches. The separate four-archive recovery test verifies retained bytes after a lost acknowledgement and writes zero archives on a complete retry. [Recovery results](proofs/binding-release-rehearsal.md#post-move-rehearsal-184)

The demonstrated packaging target is Cargo’s local candidate registry. Registry control and protected publisher setup belong to #206, verification of the exact production archives to #207, and authorization to publish them to #208. [Release epic](https://github.com/anarchitects/anarchitecture-modeling/issues/204)

The [production registry controls](production-registry-controls.md) record the live identity checks, first-publish prerequisites and dedicated Cargo environment design for #206.
