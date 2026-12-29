# Preparing Modeling’s Cargo release

Modeling maintains a local adapter for its two semantic crates. It uses the public Nx Release `ReleaseClient` and `VersionActions` APIs on Nx 24.1.1. Nx owns version intent, dependent selection and changelogs. Cargo owns lock resolution and packaging. Plugins assessed Monodon 3.0.0 and found gaps in inherited versions, dependency names and propagation of lock failures. Johan accepted the local route for these two crates. [Modeling decision](https://github.com/anarchitects/anarchitecture-modeling/issues/154#issuecomment-7687514955) · [Plugins disposition](https://github.com/anarchitects/anarchitecture-plugins/issues/696#issuecomment-7735592595)

| Nx project                | Current distribution                           | Release tag prefix                      |
| ------------------------- | ---------------------------------------------- | --------------------------------------- |
| `modeling-core-rust`      | `anarchitects-modeling-core` on crates.io      | `anarchitects-modeling-core-rust@`      |
| `modeling-metamodel-rust` | `anarchitects-modeling-metamodel` on crates.io | `anarchitects-modeling-metamodel-rust@` |
| `modeling-core`           | `@anarchitects/modeling-core` on npm           | `modeling-core@`                        |
| `modeling-metamodel`      | `@anarchitects/modeling-metamodel` on npm      | `modeling-metamodel@`                   |

Node and WASM adapters contribute payloads to their owning npm package. The assembly receipt records the semantic versions, builder identities, payload digests and enclosing tarball digest. Metamodel records both semantic crates. The CI producer compares these versions with separately staged crate evidence.

## Branded Cargo transition

On 18 December 2026 Modeling published both branded crates at 0.0.1 under
[#242](https://github.com/anarchitects/anarchitecture-modeling/issues/242).
Metamodel requires `anarchitects-modeling-core = "=0.0.1"`. Private bindings
and the conformance harness use Cargo aliases to keep their internal imports
stable. The [release notes and receipts](proofs/published-242/README.md)
cover public verification, migration, rollback and consumer handoffs.

[ADR 0006](adr/0006-capability-first-project-layout.md#branded-cargo-identities-approved-17-december-2026)
preserves both Nx project names and the original histories. The
[offline rehearsal](proofs/branded-240/README.md) predates publication.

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

### First release outcome

Nx calculated both versions from the unreleased baseline at `294debf3`.
[#246](https://github.com/anarchitects/anarchitecture-modeling/pull/246)
prepared the manifests, guides, lockfiles and changelogs.
[#247](https://github.com/anarchitects/anarchitecture-modeling/pull/247)
fixed clean-runner receipt creation and the branded proof lookups.
The [first-release procedure](production-registry-controls.md#first-branded-cargo-release)
ran on `fd3de60b`. The two independent builds agreed, and core passed
public verification before metamodel was dispatched.

After tagging, `next` resolved both branded versions at 0.0.1 and both
npm versions at 0.1.0. Neither preview selected updates. Use the
[subsequent release runbook](production-registry-controls.md#subsequent-releases)
for any new version. Following the [owner decision](adr/0006-capability-first-project-layout.md#distribution-update-on-18-december-2026),
only the branded crates are distributed. Use the original history for
audit and offline replay only. Consumer adoption and external communications
require separate decisions.

## Next Cargo release prerequisite

The [0.0.1 registry checks](https://github.com/anarchitects/anarchitecture-modeling/issues/209) found short README stubs in both published crates. Those archives remain immutable. The [core](../packages/modeling-core/rust/README.md) and [metamodel](../packages/modeling-metamodel/rust/README.md) guides now live with the Rust sources. Modeling maintainers must complete the first two checks for each affected crate before marking its next candidate ready.

1. Review the [documentation checklist](package-documentation.md#rust-crates). Update dependency pins and versioned API links with the versions calculated by Nx. Replace preview instructions with public installation steps and check imports and links against the final identities.
2. Run `python3 tools/cargo/stage-candidates.py --registry crates-io` on the prepared source. It checks each packed README against the source, runs its example in an independent application with the exact archived dependencies and records the matching output in `evidence.json`. Outside the checkout, open each packaged migration link without signing in and confirm it lands on **Migrate a Rust application**. Check the registry and docs.rs versions, proposed changelog tags and exact core requirement against the Nx receipt. Retain the link checks with the archive and README hashes, toolchain, license, notices and example output. Rebuild and repeat after any change. See the [guide rehearsal](package-documentation.md#packaged-rust-guide-rehearsal-on-19-december-2026).
3. After separately approved publication, inspect each rendered crates.io README, follow its migration link, versioned docs.rs API and tagged changelog, and repeat the example from crates.io with a fresh Cargo home. Compare installed versions, checksums and output with the approved candidate. Retain these live results with the release evidence.

## Preview and apply

Use `next` for the published pair. The `first` and `prepared-first` modes
reject existing release tags for the selected identities. The latter is a
preview-only check for an initial release before tagging.

Start with a clean checkout, full history, current release tags, the pinned Yarn installation and the workspace Rust toolchain. The release rehearsal used Node 24.24.0, Yarn 4.18.1, Nx 24.1.1 and Homebrew Cargo/rustc 1.100.1. Populate both locked dependency caches in advance. The calculation runs offline against a disposable checkout. Python 3.11 or later is required for the driver.

```sh
cargo fetch --locked
cargo fetch --locked --manifest-path tools/conformance/rust/Cargo.toml
mkdir -p tmp
NX_NO_CLOUD=true node tools/release/distribution-identities.mjs
python3 tools/release/cargo-release.py preview tmp/cargo-next.json next
```

Use `first` only after confirming the crate has no previous distribution. It requests the policy’s initial `0.0.1` from Nx. For `next`, each source version must match its latest reachable release tag and that tag's manifest. A matching version under the old name cannot establish a branded release. An optional trailing list selects exact Rust Nx project names. Selecting core includes the dependent metamodel patch when core advances.

After applying manifest versions in the disposable checkout, the driver runs
offline Cargo metadata before Nx regenerates the graph for changelogs.
[Plugin discovery stays frozen](https://github.com/anarchitects/anarchitecture-plugins/issues/696#issuecomment-8178564997).
The driver updates the separate conformance lock as needed, compares external
packages in both locks with the committed source and verifies locked resolution.
Prepared previews require current locks and skip the updates.

Inspect the receipt’s source SHA, selected projects, proposed tags and full patch. The patch includes each selected crate’s version and changelog, metamodel’s exact path-and-version dependency, and both the product and conformance lockfiles when affected. Each semantic crate gains its own explicit version on first release. Private adapters keep their workspace version and publication restrictions. Cargo changelog headings omit the rehearsal date so a preview can be applied on a later day.

If the preview selected changes, apply the reviewed receipt from the same clean source during authorized release preparation. An empty patch needs no application.

```sh
python3 tools/release/cargo-release.py apply tmp/cargo-next.json next
git diff
git status --short
```

Apply recalculates in a fresh checkout, validates locked Cargo resolution, compares the full result with the receipt, then applies the patch to the operator’s working tree. New changelogs appear as untracked files for review. A failed lock update or mismatched receipt leaves the source checkout clean. Restore the required inputs and preview to a new receipt before retrying. Review the Cargo and npm source deltas at their respective baselines. [npm source versioning](releases.md#source-versioning-and-release-sequence)

For the [first production candidate](production-registry-controls.md#handoff-from-207-to-208),
the workflow ran `preview tmp/cargo-first.json prepared-first` before tagging.
It checked the two committed `0.0.1` versions, the exact metamodel dependency
and frozen lockfiles. That mode applies only to first publication.

For subsequent releases the producer runs `preview tmp/cargo-next.json prepared-next`
on the reviewed version commit before tagging. This read-only check compares
both committed manifests with Nx's dry run against reachable branded tags.
It rejects a no-op, missing prior tags, stale source versions and an existing
proposed tag. The [routine controller](production-registry-controls.md#routine-cargo-dispatch)
retains both archives and verifies unchanged core against crates.io.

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
