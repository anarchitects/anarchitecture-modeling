# Preparing Modeling’s Cargo release

Modeling maintains a local adapter for its two semantic crates. It uses the public Nx Release `ReleaseClient` and `VersionActions` APIs on Nx 24.1.1. Nx owns version intent, dependent selection and changelogs. Cargo owns lock resolution and packaging. Plugins assessed Monodon 3.0.0 and found gaps in inherited versions, dependency names and propagation of lock failures. Johan accepted the local route for these two crates. [Modeling decision](https://github.com/anarchitects/anarchitecture-modeling/issues/154#issuecomment-7687514955) · [Plugins disposition](https://github.com/anarchitects/anarchitecture-plugins/issues/696#issuecomment-7735592595)

| Nx project and tag prefix | Distribution identity                     | Preparation                  |
| ------------------------- | ----------------------------------------- | ---------------------------- |
| `modeling-core-rust`      | `modeling-core` on crates.io              | Cargo release driver         |
| `modeling-metamodel-rust` | `modeling-metamodel` on crates.io         | Cargo release driver         |
| `modeling-core`           | `@anarchitects/modeling-core` on npm      | Existing npm release wrapper |
| `modeling-metamodel`      | `@anarchitects/modeling-metamodel` on npm | Existing npm release wrapper |

Each tag takes the form `{projectName}@{version}`. Node and WASM adapters contribute payloads to their owning npm package. The assembly receipt records the semantic versions, builder identities, payload digests and enclosing tarball digest. Metamodel records both semantic crates. The CI producer compares these versions with separately staged crate evidence.

## Preview and apply

Start with a clean checkout, full history, current release tags, the pinned Yarn installation and the workspace Rust toolchain. The release rehearsal used Node 24.24.0, Yarn 4.18.1, Nx 24.1.1 and Homebrew Cargo/rustc 1.100.1. Populate both locked dependency caches in advance. The calculation runs offline against a disposable checkout. Python 3.11 or later is required for the driver.

```sh
cargo fetch --locked
cargo fetch --locked --manifest-path tools/conformance/rust/Cargo.toml
mkdir -p tmp
NX_NO_CLOUD=true node tools/release/distribution-identities.mjs
python3 tools/release/cargo-release.py preview tmp/cargo-first.json first
```

Use `first` only after confirming the crate has no previous distribution. It requests the policy’s initial `0.0.1` from Nx. Use `next` with release tags for subsequent releases. An optional trailing list selects exact Rust Nx project names. Selecting core includes the dependent metamodel patch when core advances. Source versions must match the history Nx resolved.

Inspect the receipt’s source SHA, selected projects, proposed tags and full patch. The patch includes each selected crate’s version and changelog, metamodel’s exact path-and-version dependency, and both the product and conformance lockfiles when affected. Each semantic crate gains its own explicit version on first release. Private adapters keep their workspace version and publication restrictions. Cargo changelog headings omit the rehearsal date so a preview can be applied on a later day.

From the same clean source, apply the reviewed receipt during authorized release preparation.

```sh
python3 tools/release/cargo-release.py apply tmp/cargo-first.json first
git diff
git status --short
```

Apply recalculates in a fresh checkout, validates locked Cargo resolution, compares the full result with the receipt, then applies the patch to the operator’s working tree. New changelogs appear as untracked files for review. A failed lock update or mismatched receipt leaves the source checkout clean. Restore the required inputs and preview to a new receipt before retrying. Review the Cargo and npm source deltas at their respective baselines. [npm source versioning](releases.md#source-versioning-and-release-sequence)

After both first versions are committed, the production workflow runs `preview tmp/cargo-first.json prepared-first`. This read-only mode checks both `0.0.1` versions with Nx, the exact metamodel dependency and the frozen lockfiles before a release tag exists. The resulting receipt has an empty patch. [Production candidate handoff](production-registry-controls.md#handoff-from-207-to-208)

## Rehearsal evidence

The fixture starts from the merged #218 semantic-project rename at `e23a0e6f6dcd95adeca4ab644bb53b238228bce5` and uses local commits and tags inside a disposable repository. Run the following to replay the release matrix, retain the preview patches and failure receipts, check the affected binding candidates and replay interrupted publication on the retained #183 archives. Use a new evidence directory on each run.

```sh
python3 tools/release/prove-cargo-release.py --evidence tmp/205/release-proof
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
