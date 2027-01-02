# CI and Nx Cloud baseline

Review for [issue #5](https://github.com/anarchitects/anarchitecture-modeling/issues/5),
17 November 2026. Johan owns acceptance. Connection and scaffold execution are
verified. The [current #10 acceptance review](ci-verification.md) reconciles the
later package-cache proofs, event trust checks and outstanding acceptance limits;
the original baseline observations below remain historical evidence.

## Performance and recovery

The [#263 comparison](proofs/ci-performance.md) records queue time, runner
minutes, required results and full binding completion separately. Across
#334–338 the median PR job took 151 seconds and the full binding proof
took 549 seconds. Intel macOS finished last among the prerequisites for
assembly in all five runs. Check that chain before adding Ubuntu capacity.

The [January cache check](proofs/nx-cache-inputs.md#remote-follow-up) traced
read-only PR hits to trusted main. Compare eligible hashes and cache origin
before diagnosing misses. Separate fresh tasks and Yarn downloads from Nx
replay. The required job still exceeded 90 seconds with remote hits.

If a check disappears, force full selection as described below. If output
integrity is in doubt, stop using the affected output and reproduce in a
clean checkout with remote caching disabled. Follow the
[recovery checks](proofs/ci-performance.md#recovery) before resuming reuse.

## Selecting checks by change impact

The required `main` job runs on every main push and on PR open, synchronize,
reopen, edit and ready-for-review events. Even a title or body edit checks
the proposed squash message. Authentication, dependency setup, CI tests,
graph policy, commit and release checks, Nx validation and publishing
authorization stay active. A failed check still fails the job.

[`validate.mjs`](../tools/ci/validate.mjs) reports the comparison and its
impact in the job summary. The [required workflow](../.github/workflows/ci.yml)
uses the [verified Nx comparison](nx-conventions.md#affected-selection-and-the-required-check).
The [binding workflow](../.github/workflows/node-bindings.yml) runs a small
Ubuntu job on PRs to compare the actual producer head against its unique
merge base with the event's base SHA. This reads the full Git diff, including
both names of moves, before scheduling the native matrix.

| Changes in the complete comparison        | Required job after Nx validation                                                                                                                                      | PR binding proof                                                                                          |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `prose` only                              | Run publishing tests except the source-version archive fixture, which builds all packages. Omit the paired npm snapshot, independent install and its evidence upload. | Omit native jobs and installed checks.                                                                    |
| `nonbinding` only or mixed with prose     | Run all publishing tests, both snapshot archives, the independent consumer and evidence upload.                                                                       | Omit native jobs and installed checks.                                                                    |
| `full`, including mixed or unknown inputs | Run all snapshot and consumer checks.                                                                                                                                 | Run native cache checks, producers and Cargo rehearsal, then assembly and installed parity with rollback. |

- Prose covers root `README.md` and `CONTRIBUTING.md`, and simple Markdown
  filenames directly under `docs/`, `docs/adr/` and `docs/proofs/`.
- The second row covers data-only Method Packs under `packages/method-pack/`,
  their tooling under `tools/method-packs/` and standalone top-level
  `tools/{ci,release}/*.test.mjs` suites. Nx still checks the affected pack.
- The full path covers both capability trees, including npm and Rust READMEs,
  adapters, shared glue, `docs/consumer/` guides and examples, release metadata,
  shared manifests, locks and workflow changes. A single such input wins.
  Keep new shipped or executable documentation outside the prose paths, or
  update selection and its tests when introducing the input.

Missing, shallow, empty, mismatched or ambiguous comparisons widen the
affected workflow to full coverage. Required CI falls back to Nx `run-many`
when its comparison fails. Missing step outputs never grant a skip.
Preview and production callers bypass PR selection and retain all four
native producers, rehearsal, assembly and installed checks. The separate
published-registry and historical parity workflows retain their own triggers.

To reproduce a selection, use `yarn nx affected -t lint test build typecheck
--files=<path> --graph=tmp/impact.json` and inspect `tasks.tasks`. This
shows the Nx portion only. For a real comparison, set `COMPARISON_BASE` and
`COMPARISON_HEAD` to full commit IDs with the head checked out. Run
`node tools/ci/validate.mjs --bindings` for the PR decision or
`COMPARISON_STATUS=success node tools/ci/validate.mjs` to execute validation.
To disable the optimization, return `full` for every comparison in `impact`
and update its tests. The dependency graph and release mappings stay intact.

### Local comparison for [#262](https://github.com/anarchitects/anarchitecture-modeling/issues/262)

One macOS ARM64 run per case used disposable clones of `1d6a4fa` with the
selector applied, Node 24.24.0, Yarn 4.19.0, Nx 24.2.1, Rust 1.100.1 and
remote caching disabled. Timings start after immutable installation and
cover the required commands from CI tests through the last selected check.
They exclude GitHub setup, queue time, uploads and the native matrix.

| Edit                                            | Elapsed | Standalone tests | Nx affected tasks | Outcome                                                                                                   |
| ----------------------------------------------- | ------: | ---------------: | ----------------: | --------------------------------------------------------------------------------------------------------- |
| `docs/ci.md`                                    |  48.6 s |              181 |                 0 | Prose selected. An invalid PR title still failed lifecycle validation.                                    |
| Both `packages/modeling-*/rust/README.md` files |  91.8 s |              182 |                17 | Full proof selected. Both snapshot archives reproduced byte for byte and the independent consumer passed. |

The original [#256](https://github.com/anarchitects/anarchitecture-modeling/pull/256)
diff also selected the full binding proof. Nx selected tests for both packages
for the core Rust README alone and only metamodel tests for its Rust README.
The metamodel WASM adapter selected just one lint task, which is why the
binding decision must cover adapters independently of the Nx task count.
Each sampled Method Pack change selected the owning pack's three tasks.

## Capability-first binding CI

The [published registry workflow](../.github/workflows/published-consumers.yml)
installs npm 0.1.1 on native Intel macOS, Debian ARM64, Ubuntu x64 and Alpine x64.
The [release record](proofs/published-252/README.md) includes the Apple Silicon
and Safari checks and explains how to replay them.

The earlier [five-host Node verification record](proofs/node-platforms-252/README.md)
links the native jobs and shows how to verify their artifacts and replay the
same pair on Apple Silicon.

When the binding proof is selected, all producers use the same source revision.
Ubuntu x64, Alpine x64, Debian ARM64 and Intel macOS build and exercise both addons on native runners. The Debian job uses Bookworm images on an ARM64 runner so the build and offline install use glibc 2.36. Apple Silicon macOS collects the four receipts per package, stages the semantic crates and builds the fifth addon. Assembly checks each binary’s architecture and packs all five addons alongside WASM and the TypeScript declarations.

On selected pull requests, the same workflow runs the [semantic Cargo proof](proofs/nx-cargo-verification.md#portable-local-cache) independently on macOS ARM64, Ubuntu x64 glibc and Windows x64 MSVC for local restoration and Ubuntu ARM64 for fresh execution. These jobs share no Nx cache or release inputs. Windows coverage applies to the semantic build and example executable only.

For [binding reuse](proofs/nx-cargo-verification.md#binding-reuse), distinguish Cargo's `compiled` or `reused` messages from Nx package cache hits. Node and WASM staging, receipts, candidate assembly and installed checks always run fresh. The private workspace package builds can replay when only the producer revision changes.

### Dependency setup

The required check, Cargo rehearsal and Apple assembly run
[`prepare-dependencies.sh`](../tools/ci/prepare-dependencies.sh) after
Corepack is enabled. Yarn installs immutably while rustup installs the pinned
toolchain and Cargo fetches the workspace lock. Both paths must succeed.
Rehearsal still fetches the conformance lock separately. Assembly requests
`wasm32-unknown-unknown` and verifies the CLI archive before extraction.
Keep install scripts independent of Rust and frozen graph discovery after
the join. To restore serial setup, run the three commands in the helper in
order, retaining the target arguments and both lock checks.

For [#261](https://github.com/anarchitects/anarchitecture-modeling/issues/261)
we sampled the first PR runs and merge pushes for
[#334](https://github.com/anarchitects/anarchitecture-modeling/pull/334),
[#335](https://github.com/anarchitects/anarchitecture-modeling/pull/335) and
[#336](https://github.com/anarchitects/anarchitecture-modeling/pull/336).
These are **before** timings in seconds from runner log timestamps. Use the
same steps on the next PR and push. Compare the whole setup step separately
from job queue time, Nx replay and the fresh builds.

| Setup                 | Samples | Rust install | Cargo fetch | Yarn fetch | Serial setup total |
| --------------------- | ------: | -----------: | ----------: | ---------: | -----------------: |
| Required Ubuntu check |       6 |      6.6–9.8 |   0.30–0.55 |  0.18–0.37 |          10.1–17.2 |
| Ubuntu rehearsal      |       3 |      6.8–8.0 |   0.46–0.71 |    3.0–3.8 |          15.4–18.8 |
| Apple assembly        |       3 |     8.3–10.2 |   0.68–1.42 |    3.4–7.4 |          20.4–33.3 |

Measure from the Rust setup step to the next verification or SHA lookup,
including Yarn resolution and linking. Split at rustup's installed message,
the last crate download and Yarn's fetch/link markers. The required check
restored 55,536,501 bytes in 0.72–2.42 s on all six runs before this window.
Keep its existing OS, architecture and lockfile scoped Yarn download cache.
Cold binding installs have no new cache writer. No toolchains, Cargo homes,
private settings, compiled outputs, consumer homes or release evidence are
added to shared storage.

On macOS ARM64, separate checkouts at `8419a2b` with clean rustup, Cargo and
Yarn directories took 22.6 and 21.1 s serially versus 16.3 and 18.6 s with
overlap. Restoring only Yarn's compressed downloads (50 MiB) took 0.41 s
and yielded 15.7 versus 14.1 s including restore. Each run checked frozen
Cargo metadata and resolved Nx 24.2.1. An offline immutable install succeeded
from the restored downloads. The older lock at `f258d1c` needed a missing
nx-rust 0.0.6 archive and succeeded with a fresh online install. Substituting
the Cargo lock from `944be28` failed setup despite a successful Yarn install.
Restoring the current lock passed with Cargo and Yarn offline.

Avoid extra transfers for the 3.7 MiB local Cargo archives and 7.7 MiB
wasm-bindgen archive. Apple reached checksum success 0.43–0.78 s after the
last crate download. Adding the WASM target fetched the missing standard
library and a changed CLI digest failed verification.

Alpine took 9.8–16.8 s to reach the addon build and 55.7–80.1 s in that
build. The pinned base images shared a layer and transferred about 413 MB
of distinct layers. A local `linux/amd64` build through the Node binary copy
took 47.1 s cold and 0.21 s on the same builder. Substituting the other pinned
base digest invalidated the copy. A fresh hosted runner would still need
the layers. Keep the pinned pulls and fresh addon builds. Revisit if hosted
transfer or install times grow enough to justify an additional cache.

### Cargo rehearsal and candidate ordering

The [Cargo rehearsal](cargo-release.md#rehearsal-evidence) starts on Ubuntu
x64 alongside the four native producers. It uses full history and tags from
the PR head or reusable caller SHA. Fetch both the workspace and conformance
locks before running the offline fixtures in disposable clones. Download
`cargo-release-rehearsal` from the run to inspect the receipts.

Apple Silicon assembly waits for all four producers and a successful rehearsal
upload. It fetches its own workspace lock for frozen tests and graph discovery,
then builds the Apple addon and WASM from the same revision. Only native addon
artifacts cross into assembly. A rehearsal failure blocks the canonical pair,
all four installed checks, preview preparation and production retention.
Fix the failure before retrying the proof. A successful native job alone
cannot qualify a candidate.

To compare schedules for [#258](https://github.com/anarchitects/anarchitecture-modeling/issues/258),
measure creation to first job start, first start to last finish, and the sum
of job durations per OS. Include the PR-only cache matrix and count the
extra Ubuntu setup. Keep reusable calls separate. Compare the rehearsal
finish with the last native producer to see which delayed assembly.
Before the split, [#328](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/52721205204),
[#330](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/52745918313),
[#331](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/52834639211)
and [#332](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/52843059634)
took 625–803 seconds from first start to last finish. The serial rehearsal
step took 130–197 seconds including both fetches.

To roll back, revert the scheduling change and its workflow tests together.
Restore both locked fetches, rehearsal and evidence upload in `assemble`
before the production npm setup. Keep all four native prerequisites.

### Installed binding checks

The four producer hosts install that exact pair with scripts disabled and only Node on the consumer path. Each checks both root imports, the loaded binaries, missing and unsupported targets, declarations, a locked reinstall, public examples, parity and rollback. Use the same archives and record their digests on each host when testing additional Node versions under [#239](https://github.com/anarchitects/anarchitecture-modeling/issues/239). The manual npm preview reuses this workflow and passes its archives directly to the independent consumer. Ordinary CI also builds a private, host-only snapshot for fast packaging and installation checks. For a Mac/Safari replay, select the producer’s PR head and run ID, verify the digests and use the [post-move install commands](proofs/capability-first-migration.md#replay-the-exact-comparison). The [release rehearsal](proofs/binding-release-rehearsal.md#post-move-rehearsal-184) uses those retained bytes. The separately pinned historical parity workflow exercises its own baseline.

## Configuration

- Preserve workspace ID `6afb6fd0765b866d7b93eb5e`, added by merged
  [PR #1](https://github.com/anarchitects/anarchitecture-modeling/pull/1) at
  `fc617f2f16378ce1af32db9a8aaa9402ccf8c06e`. Do not reconnect or create another workspace.
- Nx, `@nx/devkit` and `@nx/js` are pinned to 24.1.1. Yarn 4.18.1 uses
  `nodeLinker: node-modules`. CI uses Node 24 and `yarn install --immutable`.
  Jobs running the workspace graph provision Rust 1.100.1 and run
  `cargo fetch --locked` before frozen discovery by `@anarchitects/nx-rust`.
  CI checks `nx show projects` before graph export because Nx can write a partial graph after plugin errors.
  Reviewed CI logs report Node 24.22.2 and Yarn 4.18.1; local review used Node 24.22.3.
- `.yarn/` is ignored and untracked; installation regenerates local state. Keep
  the root `yarn.lock` and `.yarnrc.yml` tracked for reproducible installs.
- The original connection/scaffold runs below had **zero projects and zero tasks**.
  [Core extraction](core-extraction.md) adds real build/test/lint/typecheck targets
  and records package and local-cache evidence separately.
- CI runs affected lint/test/build/typecheck targets on main pushes and PRs with
  verified history, falling back to all projects if comparison is unavailable.
  The [#10 conventions baseline](nx-conventions.md) specifies graph admission,
  required-check behavior, local infrastructure proofs and the remaining package
  and remote-cache verification. The required check remains `main`.
- `actions/setup-node` caches Yarn downloads, not `node_modules` or Nx task outputs.
  These caches must not be counted as remote task-cache hits.
- Distributed execution remains disabled. Johan/maintainers revisit in #10
  using the [two-library measurement and revisit policy](ci-verification.md#dte-decision-retain-one-runner), measuring
  cold/warm duration, dependency critical path, startup overhead and compute cost.
  No worker count is selected without that evidence.

The immutable install succeeds with Yarn warning YN0086. Local
`yarn explain peer-requirements p267fcd` identifies `@nx/js@24.0.6` not providing
the `nx` peer requested by its `@nx/devkit` descendant. Root Nx is present at the
matching version and graph discovery succeeds. This is not proof of package-task
compatibility; reassess during #10 rather than silently modifying the lockfile.

## CI authentication and trust boundaries

Johan supplied settings evidence showing default workspace-ID access **none**,
logged-in developer access **read-only**, an unprotected-branch CI token with
**read** permission and a protected-branch CI token with **read-write** permission.
The token values are not source files or documentation.

| CI context               | Credential                                                                             | Expected access                                                                 |
| ------------------------ | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Push to `main`           | Environment `nx-cloud-main`, secret `NX_CLOUD_ACCESS_TOKEN`                            | Shared-cache read/write                                                         |
| Same-repository PR       | Repository secret `NX_CLOUD_READ_ONLY_TOKEN`, exposed to Nx as `NX_CLOUD_ACCESS_TOKEN` | Shared-cache read-only; any PR-scoped writes follow Nx Cloud's read-only policy |
| Fork PR or Dependabot PR | No credential; `NX_NO_CLOUD=true`                                                      | Local validation/cache only; self-healing skipped                               |

The `nx-cloud-main` environment has a selected-branch policy allowing only branch
`main`, not tags or PR merge refs. `nx-cloud-pr` contains no write secret. These
environment policies enforce isolation independently of a PR's workflow edits.
Do not move the write token into repository-wide secrets. CI fails explicitly
when a trusted run's expected token is missing. Keep the `pull_request` trigger;
do not execute PR code with elevated `pull_request_target` credentials.

GitHub reported `main` as **unprotected** during this review. The environment's
main-only restriction is configured, but it does not establish review/merge
protection. This was a governance gap at the time of #5. The subsequent
[#6](https://github.com/anarchitects/anarchitecture-modeling/issues/6) revisit
reopened that issue and applied owner-approved main protection and a temporary
tag freeze. See the [current governance evidence](repository-governance.md)
for readback, rejection probes and remaining acceptance. Those settings were
not part of the original #5 change.

`actions` and `contents` permissions remain read-only. Checkout does not persist
its GitHub credential. Environment access does not create deployment records.
See [Nx CI tokens](https://nx.dev/docs/guides/nx-cloud/access-tokens) and
[GitHub environment restrictions](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments).

## Recorded connection evidence

Baseline main: `cbbe9aa41a2b9a53850b563df55b0197784d5d86`. These runs precede the
access-control changes and must not be cited as verification of the new tokens.

| Case                      | GitHub Actions run                                                                              | Nx Cloud run                                       | Result              |
| ------------------------- | ----------------------------------------------------------------------------------------------- | -------------------------------------------------- | ------------------- |
| Merged connection         | [43957152248](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/43957152248) | [vXalPtNDhn](https://cloud.nx.app/runs/vXalPtNDhn) | Success, zero tasks |
| Main after ADR acceptance | [44054540846](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/44054540846) | [bXZ71GpaRI](https://cloud.nx.app/runs/bXZ71GpaRI) | Success, zero tasks |
| ADR acceptance PR         | [44054298216](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/44054298216) | [bBpwEAOdYO](https://cloud.nx.app/runs/bBpwEAOdYO) | Success, zero tasks |

The Nx Cloud Public API `cipes` query for 2026-11-16 through 2026-11-17 returned
eight executions, one complete page (`nextCursor: null`). Following the three
selected executions' run links returned one run each, also complete. Their run
summaries report `cacheEnabled: true`, `isDTE: false`, `isCI: true` and
`tasks.total: 0`. These are recorded API fields, not proof of cache hits, write
permissions, artifact restoration or resolved target inputs/outputs. The PR run
records merge SHA `812f035c04e0d12cb076611e4b89a5442934c6e6`; GitHub's PR head is
`888a025141a6bcf0767fd63a1a8807b39baba0db`.

The three GitHub logs show no tasks run and masked checkout authorization. A
bounded credential-marker scan found no Nx token variables, private-key headers
or GitHub token prefixes. GitHub lists zero uploaded artifacts for these runs;
zero tasks means no task-output restoration was inspected. This review does not
certify the absence of every possible secret or future artifact disclosure.

## Self-healing and remaining acceptance

[PR #27](https://github.com/anarchitects/anarchitecture-modeling/pull/27) adds
`yarn nx fix-ci`. It runs after successful or failed prior steps when the run is
not cancelled and Nx Cloud is enabled. Nx Cloud decides whether there is a
failure to analyze; calling the command is not proof that a fix was generated or
accepted. No auto-apply setting is inferred. Fixes retain normal review and owner
acceptance; self-healing does not authorize merge or release.

Johan accepted the bounded #5 review after PR #27 merged at
`6fbbfa6547a3e66706c818ea89af5aefb0c94973`; #5 is closed. The subsequent
[PR run](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/44056716030)
and [main run](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/44057108811)
passed with separate credentials and masked token entries. Both ran zero tasks.
PR self-healing was enabled with no fixable tasks; main self-healing was skipped
for the long-lived branch. This establishes connection/authentication evidence,
not actual package-cache behavior.

Credential-free fork/Dependabot execution and actual cache-access enforcement
remain #10 checks when meaningful targets exist. The #6 protection work does not
complete these package proofs or accept epic #2.

## Package-task proof handoff to #10

Once real targets exist, record exact commits, Nx project names, resolved target
configuration, commands and CI/Nx Cloud links for:

1. Build/test/lint/typecheck prerequisites, inputs, outputs and inward dependency
   direction. Confirm which targets are deterministic and cacheable.
2. Cold execution, then local reuse; delete only declared generated outputs and
   prove complete restoration. Separately demonstrate remote reuse in a clean
   runner without a populated local Nx cache.
3. Source, dependency, lockfile, toolchain and configuration invalidation;
   positive and negative affected-selection cases, including invalid-history
   fallback. Missing comparisons must not produce a successful empty check.
4. Shared-cache writes from trusted main, restricted PR writes, and anonymous
   denial without exposing tokens. Inspect actual logs/output archives for
   secrets and private material. No empty-graph run substitutes for these cases.
5. Failure/cancellation propagation and a stable required CI outcome. Keep
   publication, other external mutations and fresh-state checks uncached.

## Governance review

Meta's authenticated default branch remained `main` at
`4f0339d86f0ebfa073173ad307cb67c8d6042bdd`; the complete inventory and current
mandatory documents were reviewed in this session. Applicable accepted paths
include `adr/0004-meta-owns-landscape-contracts.md`,
`adr/0012-canonical-public-api-contract-ownership.md`,
`adr/0013-package-initial-release-and-nx-versioning.md`,
`adr/0014-renovate-and-dependabot-dependency-management.md`,
`adr/0015-nx-task-caching-and-distributed-execution.md`,
`adr/0016-sdlc-ownership-and-architecture-authority.md`,
`adr/0017-release-cadence-and-owner-authority.md`,
`adr/0018-upstream-first-exceptions-and-cutover.md`,
`adr/0019-repository-projects-and-organization-overview.md` and
`adr/0021-consumer-applications-and-public-upstream-reuse.md`.
Proposed governance models remain proposals. Local AGENTS.md and accepted ADRs
0001/0002 apply at baseline `cbbe9aa41a2b9a53850b563df55b0197784d5d86`.

This is repository-owned CI work with no public API, runtime dependency, package
version or consumer changes. No new upstream extraction or Blueprint decision is
needed for this scope. Meta registration, license/disclosure review and release
controls remain separate gates. No governance exception is claimed.
