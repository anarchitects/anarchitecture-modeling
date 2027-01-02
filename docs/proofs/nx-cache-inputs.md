# Affected validation and cache reuse

[Modeling #259](https://github.com/anarchitects/anarchitecture-modeling/issues/259)
under [#257](https://github.com/anarchitects/anarchitecture-modeling/issues/257),
31 December 2026. These observations cover the affected validation step in
`ci.yml`. Yarn downloads, later packaging checks and the separate binding
workflow have different cache policies.

## What the hosted runs establish

| GitHub Actions run                                                                                          | Tested revision | Nx time | Reported hits / tasks |
| ----------------------------------------------------------------------------------------------------------- | --------------- | ------: | --------------------: |
| [Trusted main after #255](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/50458469726) | `626d9ada`      |  55.1 s |                0 / 17 |
| [PR #256](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/50459071719)                 | `183fc240`      |  48.9 s |                0 / 17 |
| [PR #334](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/52919123399)                 | `1860ed4a`      |  47.1 s |                0 / 26 |
| [Trusted main after #334](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/52922880767) | `47e165db`      |  56.6 s |                0 / 26 |

**Different inputs in #256.** The PR merge tree equals the squash tree at
`5da5689d`. With Yarn 4.18.1 and Nx 24.1.1, both comparisons select the same
17 tasks. All 12 cacheable tasks include the core Rust README, and seven
also include the metamodel Rust README. In a disposable checkout of
`626d9ada`, the cold run took 26.9 s. Applying only the change to
`docs/package-documentation.md` preserved all 12 hits (5.5 s). Adding just
the actual core Rust README change from #256 changed all 12 hashes and
replayed none (9.6 s). This reproduces a sufficient cause locally. The
historical hashes alone cannot identify every difference on hosted runners.

**Remote replay unavailable for #334.** Both runs compared against
`bd349868` and tested the same Git tree, `6719a676`. Both logs reported
the Nx Cloud organization disabled. A bounded read of the Nx Cloud
pipeline API for the two runs returned HTTP 401 with the same reason.
No current task hashes, batch IDs, cache origins or artifact responses
were available from the API. Equal source trees alone cannot establish
equal task hashes. Neither run demonstrates an upload or extraction failure.
The later 5/7 hits in each job came from a separate local invocation.

## Controlled local comparison

On macOS ARM64 at `47e165db`, use Node 24.24.0, Yarn 4.19.0, Nx 24.2.1,
Python 3.13.18 and Rust 1.100.1. In a disposable checkout with locked
dependencies, keep the same affected selection for every trial so that
skipping a project cannot be mistaken for replay.

```sh
export NX_NO_CLOUD=true NX_DAEMON=false NX_TUI=false
export NX_CACHE_DIRECTORY="$(mktemp -d)"
yarn nx affected -t lint test build typecheck --base=bd349868 --head=47e165db --outputStyle=static
yarn nx show project modeling-core --json
yarn nx show target inputs modeling-core:build --json
yarn nx show projects --affected --files=tools/ci/binding-schedule.test.mjs
```

Inspect the resolved task graph with the same affected command and
`--graph=tasks.json`. Check actual selection separately with `--files`.
For example, the ER guide selected only the ER pack. The CI test and
release test each selected eight projects, and the Yarn lock selected all
twelve. Use the same checkout path and isolate the local cache from all
other tasks. Record task hashes and statuses from the local Nx task history.
Repeat with warm outputs, then move the two package `dist` and `out-tsc`
directories and all three pack `dist/portable` directories outside the
checkout. Compare the restored files by relative path and SHA-256. For
each input trial append one newline, run once and restore the original
file before the next change.

| Trial at the merged baseline            | Local hits / 21 eligible | Nx time | Output comparison                            |
| --------------------------------------- | -----------------------: | ------: | -------------------------------------------- |
| Cold                                    |                        0 |  28.8 s | 130 reference files                          |
| Warm                                    |                       21 |   5.5 s | Identical                                    |
| Removed outputs                         |                       21 |   5.4 s | Identical                                    |
| `docs/ci.md`                            |                       21 |   5.7 s | Identical, zero affected projects separately |
| ER `README.md`                          |                       18 |   6.2 s | ER ZIP changed                               |
| ER `pack.json`                          |                       18 |   6.7 s | ER ZIP changed                               |
| Core Rust `README.md`                   |                        9 |   8.8 s | All three Method Packs replayed              |
| `tools/packaging/workspace-runtime.mjs` |                        0 |  12.9 s | Identical for whitespace                     |
| `yarn.lock`                             |                        0 |  13.5 s | Identical for whitespace                     |
| `.github/workflows/ci.yml`              |                        0 |  13.0 s | Identical for whitespace                     |
| `tools/ci/validate.mjs`                 |                        0 |  13.4 s | Identical for whitespace                     |
| `tools/release/selection.mjs`           |                        0 |  12.0 s | Identical for whitespace                     |
| `tools/ci/binding-schedule.test.mjs`    |                        0 |  12.4 s | Identical                                    |
| `tools/release/policy.test.mjs`         |                        0 |  12.9 s | Identical                                    |
| `tools/publishing/registry.test.mjs`    |                        0 |  12.8 s | Identical                                    |

Each timing is one observation. The two Node addon builds and metamodel
boundary, built-proof and package checks executed fresh. The fresh boundary
check rejected a change to the byte-pinned core `src/index.d.ts`. Failed
or skipped tasks do not count as cache misses.

The resolved core build uses `default`, `^default`, the boundary policy
and direct prerequisite outputs. It writes the package `dist` directory.
The Node version, platform and architecture participate in shared inputs.
Pack builds also include Python, Node and the YAML dependency. Pack tests
include their ZIP, Rust sources and `rustc -Vv`. Preserve these checks,
packaged guides, build glue and lockfiles. Whitespace alone cannot prove
that a script or workflow is irrelevant.

### Dependency outputs

The initial local Rust installation emitted a debug-stripping warning
because `rust-objcopy` could not load its LLVM library. After correcting
the temporary toolchain and rebuilding from a clean native output directory
at the same source revision, only the two packaged `.node` files differed.
Both package builds, both test tasks and `modeling-metamodel:foundation-smoke`
changed hashes and reran. The other 16 eligible tasks replayed (25.7 s).
Removing generated package outputs again restored all 130 files against
the new baseline with 21 hits (5.6 s). This is a local check of the
dependency-output edges. It does not qualify native compilation for replay.

### Standalone test inputs

The `sharedGlobals` globs also capture the six top-level CI test files
and five release test files. At this revision `ci.yml` runs both suites
directly before affected validation. Moving all eleven out of the scratch
checkout, removing generated package outputs and running the same selection
with `--skip-nx-cache` passed all 26 tasks in 12.7 s and reproduced all
130 files. The test files were restored immediately afterwards. This
experiment covers only the Nx tasks. The standalone suites must still run
fresh. Keep publishing test inputs separate in this analysis because the
production review controller explicitly references some of those paths.

## Verification with the two exclusions

`sharedGlobals` now excludes only `tools/ci/*.test.mjs` and
`tools/release/*.test.mjs` within those directories. The resolved inputs
of `modeling-core:build` dropped exactly the eleven files above. Its
`nx:run-commands` executor, cache eligibility, dependency inputs and
`{projectRoot}/dist` output stayed the same.

**Selection.** On Nx 24.2.1, either test alone still lists eight projects
under `nx show projects --affected`. Task-level selection schedules zero
package tasks, including for the original #334 comparison. This saves work
even on a cold runner. Count zero scheduled tasks separately from cache hits.
Combining the release test with ER `pack.json` selected just ER build, lint
and test, exactly as for the pack change alone. Combining the CI test with
`tools/release/selection.mjs` selected all 26 tasks. The workflow continues
to run both standalone suites fresh before affected validation.

**Replay.** To exercise the original tasks regardless of selection, repeat
the local procedure above with the modified `nx.json`, a new empty Nx cache
and a fixed `--files` argument in place of the Git range. Verify the task IDs
and dependency edges against the baseline graph before comparing hashes.

```sh
yarn nx affected -t lint test build typecheck --files=tools/ci/validate.mjs --graph=tasks.json
yarn nx affected -t lint test build typecheck --files=tools/ci/validate.mjs --outputStyle=static
node --test tools/ci/nx-conventions.test.mjs
```

The fixed selection matched the original graph. Changing `nx.json` itself
changed all task hashes once. With the new configuration, all 130 files
matched the corrected toolchain baseline on the cold run and on each
restoration. The five uncached checks still executed on each fixed run.

| Fixed selection after exclusions | Local hits / 21 eligible | Nx time |
| -------------------------------- | -----------------------: | ------: |
| Cold Nx cache                    |                        0 |  14.5 s |
| Warm                             |                       21 |   5.4 s |
| Removed outputs                  |                       21 |   5.6 s |
| CI test only                     |                       21 |   6.0 s |
| Release test only                |                       21 |   5.8 s |
| CI validation script             |                        0 |  14.7 s |
| Release selection script         |                        0 |  15.7 s |
| ER guide                         |                       18 |   8.6 s |
| ER pack source                   |                       18 |   6.0 s |
| Packaging glue                   |                        0 |  13.2 s |
| Yarn lock                        |                        0 |  13.3 s |
| CI workflow                      |                        0 |  13.4 s |
| Publishing test                  |                        0 |  12.3 s |
| Unrelated `docs/ci.md`           |                       21 |   5.8 s |
| Removed outputs after all trials |                       21 |   5.6 s |

Only the two ER trials changed an artifact, the ER ZIP. The regression
fixture checks the workflow order, task selection and actual executions
with a local cache. If a cached task begins reading a standalone test,
restore the affected input before enabling replay for that change.

## Recheck after #338

At `8d0782a` the [#263 comparison](ci-performance.md) repeated the 26-task
selection with a private local cache. In a clean clone with locked dependencies,
set `NX_NO_CLOUD=true`, `NX_DISABLE_REMOTE_CACHE=true`, `NX_DAEMON=false` and
an empty `NX_CACHE_DIRECTORY`. Use the same checkout path for all three runs.

```sh
yarn nx affected -t lint test build typecheck --base=1d6a4fa --head=8d0782a --outputStyle=static
```

Set `NX_PROFILE` to a different temporary JSON file each time. The cold run
took 22.3 s with 21 eligible misses and five fresh tasks. Warm took 4.0 s.
Moving both packages' `dist` and `out-tsc` directories and all three pack
`dist/portable` directories outside the clone gave a 4.1 s replay.
Both repeats recorded nine local restorations, twelve local hits keeping
existing outputs and five fresh executions. All 130 relative file paths and
SHA-256 digests matched on all three runs. Inspect the trace before attributing
every hit to a file transfer.

## Remote follow-up

On 1 January 2027, a clean GitHub-hosted PR runner reused work from
trusted main. Both ran `nx affected -t lint test build typecheck` on Linux
x64 with Node 24.24.0, Yarn 4.19.0, Nx 24.2.1 and Rust 1.100.1. The Git
ranges differed. Both Nx runs recorded caching enabled and distribution off.

| GitHub run                                                                                  | Tested SHA | Nx run       | Access       | Remote hits | Eligible misses | Fresh | Nx API elapsed |
| ------------------------------------------------------------------------------------------- | ---------- | ------------ | ------------ | ----------: | --------------: | ----: | -------------: |
| [Main](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/53160678501)    | `492d918`  | `oiG8edqwwc` | shared-write |           0 |              30 |     6 |         60.1 s |
| [PR #369](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/53160811850) | `13c9572`  | `Onog9M0RHW` | shared-read  |           8 |              15 |     6 |         52.3 s |

Elapsed uses the recorded run start and completion. Neither affected run
had local hits. All eight eligible tasks with matching hashes replayed
remotely. All 15 eligible PR misses had different hashes from main. The
two Node builds, three Metamodel checks and Workbench Rust test ran fresh.
The [Dependabot run](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/53165146160)
reported access off. Fork coverage remains fixture-based.

### Verify the producer and outputs

For each sampled build, Nx Cloud's task detail with `include=cacheOrigin`
linked the PR hit to the main miss above. Both tasks had default configuration,
empty parameters and no batch ID. Downloading each task's artifact from
both runs gave identical compressed bytes and matching SHA-256 digests for
every relative output path.

| Task                   | Nx hash                | Files | Bytes compressed | SHA-256 of both cache archives                                     |
| ---------------------- | ---------------------- | ----: | ---------------: | ------------------------------------------------------------------ |
| `modeling-core:build`  | `18395713685143204653` |    11 |           449190 | `507d572ea547fdfe7ea8056f9d06b4b2d7926ff8a5f6983443a8bf652ed3b31c` |
| `method-pack-er:build` | `7899571791133750800`  |     1 |             9795 | `c48796b090bbc359e9b30ccde2b7a756a617de613415485b96b8f0755cea8866` |

The Core workspace package includes the Linux x64 GNU addon from the
fresh Node producer. The ER output was the 0.0.1 ZIP with SHA-256
`c73b473b703a91b643fbef5027a0a6d5be781938f0567423079e67a9cab0a0ce`.
These comparisons cover the stored artifacts. The hosted jobs also passed
fresh deterministic archive and independent consumer checks. They did
not capture a separate digest inventory of the runner filesystem.

To repeat, use the [historical #41 procedure](../ci-verification.md#trusted-main-output-reused-by-a-pr)
and compare the task ID, parameters, toolchain, hash and origin. Investigate
upload and retrieval only when equivalent eligible work fails to replay.
Keep shared writes on main, PR access read-only and fork and Dependabot
validation credential-free.
