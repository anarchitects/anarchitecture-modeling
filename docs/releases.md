# Package version policy and release controls

This is the #14 policy/configuration baseline. It does not authorize a release.
Johan accepts these controls as capability owner; #18 wires the publishing
workflow, #20 proves installed archives, #22 accepts the exact disclosure and
distribution candidate, and #23 records separately authorized publication.

## Independent lifecycles

`modeling-core` and `modeling-metamodel` retain their existing npm identities.
Nx Release computes their versions independently from Conventional Commits.
There are no version plans or fixed release groups. Existing releases use
`{projectName}@{version}`. The [branded Cargo identities](cargo-release.md#branded-cargo-transition)
use `anarchitects-{projectName}@{version}` with the same Nx project names.
The first official distribution of **each** new package
is exactly `0.0.1`, with no earlier official prerelease. Package source manifests
track release versions. Both [branded crates](proofs/published-242/README.md)
were first published at `0.0.1` on 18 December 2026.
Nx writes release versions into source
before the release commit is reviewed. The root workspace stays private `0.0.0`.
Package `private: true` and `workspace:*` links are retained in development;
archive preparation changes distribution metadata, never the package version.

Every allowed type has an explicit mapping in `nx.json`:

| Type                                                   | Nx intent                                 |
| ------------------------------------------------------ | ----------------------------------------- |
| `init`                                                 | None; unreleased project development only |
| `feat`                                                 | Minor before zero-major adjustment        |
| `fix`, `perf`, `refactor`, `revert`                    | Patch                                     |
| `docs`, `chore`, `style`, `test`, `e2e`, `build`, `ci` | None unless breaking                      |

Scoped commits must use the exact owning Nx project name. A repository-wide
tooling or documentation change may be unscoped. An unreleased project requires
`init(<exact-project-name>): ...`, without `!` or a breaking-change trailer.
A released project uses ordinary Conventional Commit intent, including at `0.x`.

For each commit and the proposed squash, CI assigns each changed path to its
deepest Nx project root. For example, `modeling-core-rust` owns
`packages/modeling-core/rust/README.md`. A documentation-only change
to that guide now uses `docs(modeling-core-rust)`.
The npm parent still owns `packages/modeling-core/README.md`. A deletion uses
the project at the base revision, and a move checks its old and new paths.
Moving a project with its identity intact therefore keeps the same scope.
For the pre-release semantic Nx rename approved in ADR 0006, one unscoped
`chore` may replace the two exact names in the nine project declarations together.
The check compares both revisions and rejects additional project changes under
this exception. Historical commit scopes are evaluated at their own revisions.
Split changes that require different lifecycle scopes into separate PRs so
each squash message also passes.

For the [#242 source transition](https://github.com/anarchitects/anarchitecture-modeling/issues/242)
only, Johan approved preserving three commits on 17 December 2026.
Use `init(modeling-core-rust)`, `init(modeling-metamodel-rust)` and
`init(node-binding-reference)` in order. The last commit changes only
`fixtures/node-binding-reference/probe.mjs`. The [checker](../tools/release/check-commits.mjs)
validates each commit and pins the base (`97b76720`), project trees, manifests
and locks. Only that series with the specified PR title and merge instructions
can skip the proposed squash check. Merge or rebase to retain all three commits.
That approval was limited to the source transition in #244.

Johan separately approved two preserved commits for the first branded
versions in #242. [PR #246](https://github.com/anarchitects/anarchitecture-modeling/pull/246)
started at `294debf3` and used `init(modeling-core-rust)`
for the core manifest, guide and generated changelog, then
`init(modeling-metamodel-rust)` for the companion changes, both locks,
the release guides and the bounded policy check. The checker verifies the
first tree, final package tree, both lockfiles and exact changed paths.
Each commit must pass the usual scope checks. Only this series may omit
the proposed squash check with the following PR title and body lines.

```text
build: prepare the first branded Cargo releases

Refs #242

Merge or rebase only. Do not squash.
```

The intermediate core version could not resolve with the previous exact
metamodel pin. That approval covered source preparation only. The
[release record](proofs/published-242/README.md#publication-receipts)
links the separate decisions for the tags and publications.

PR title/body edits rerun CI. Enforcement starts after
`db8b76f81144e2e1e3f9c36dca59ffc8dfcd0594`; historical messages are preserved.
The two runtime npm projects carry `lifecycle:released` after their
[first publication](consumer/release-notes.md). Use ordinary Conventional
Commits for these projects. Their package names and release histories stay
the same during the Cargo transition.

The [ER pack](proofs/method-pack-runtime.md) has its own release history
starting at [`method-pack-er@0.0.1`](https://github.com/anarchitects/anarchitecture-modeling/releases/tag/method-pack-er%400.0.1).
Use ordinary Conventional Commits for subsequent changes. Reserve `init`
for packs awaiting their first release. Without explicit
project names, `version.mjs` selects the packages in
`tools/publishing/config.json`. This keeps routine runtime releases independent
of pack releases. Use the [Method Pack procedure](method-pack-release.md)
for independent ZIP releases and optional npm candidates. Local Nx build
and npm staging outputs remain development inputs.

For the two semantic Rust projects, the checker reads the package name from
the commit's Cargo manifest using Python 3.11 or later. It checks the
[corresponding tag history](cargo-release.md#selecting-the-release-history)
reachable from the parent, or from the base for a proposed squash. The tag
must identify the same crate and version in its own manifest. A project
label or an earlier distribution's tag cannot mark a new crate as released.
Use `init(modeling-core-rust)` or `init(modeling-metamodel-rust)` for that
project's unreleased crate. Release candidates still require fresh checks
of registries and other distribution channels.

`adjustSemverBumpsForZeroMajorVersion: true` gives fixes and compatible features
a patch increment on `0.x`; breaking changes increment minor. For `1.x` and
later, features increment minor and breaking changes increment major. A separate
candidate-specific Johan decision is required for transition to exactly `1.0.0`.

Nx uses changed files/affected projects, not commit scopes as a boundary around
compatibility impact (`useCommitScope: false`). `updateDependents: always`
includes the metamodel when core changes even if the preview selected only core;
versions need not match. A dependent patch is only Nx's proposed version: if the
core change breaks the metamodel's public behavior, its compatibility review
must reject that patch and supply correct Conventional Commit intent. Do not
hide a required dependent release by narrowing a project filter.

## Release selection and affected validation

Keep CI and cache inputs broad. A new validator, for example, should rerun
every relevant test even when the delivered code is unchanged. For releases
use the [npm preview](../tools/release/preview.mjs) and
[Cargo driver](../tools/release/cargo-release.py). Both use the same
[selection logic](../tools/release/selection.mjs).

1. Ask Nx for the full proposal for the requested projects and their
   dependents. First releases keep their explicit selection.
2. For each proposed update, check the commits since that distribution's
   own tag. Retain the proposal if any bumping commit touches a potential
   delivery input. This includes the package itself, the semantic code and
   private bindings shipped through npm, and upstream core for metamodel.
   Unknown paths and shared runtime files keep the broad proposal. Both
   sides of a rename count. Evaluate merged commits individually. Ignore a
   GitHub PR merge wrapper only when it has two parents, no breaking trailer,
   the first parent's tree matches the merge base and the result matches
   the second parent's tree.
3. Exclude a project only when the changes can be attributed to other
   deliverables or recognized tooling. Examples include CI checks, release
   scripts, conformance tools and the Method Pack cache input. Changes
   confined to the root YAML tool declaration and its workspace lock entry
   affect YAML-authored packs. A change to a resolved dependency elsewhere
   in the lockfile retains the broad proposal.
4. Ask Nx to recalculate the remaining projects with dependent propagation
   enabled. Retain the published baseline of excluded companions with
   `newVersion: null` for packaging checks. The final receipt determines
   which versions to prepare. The first dry run can print additional proposed
   updates. Application checks its result against the selected preview.

Workbench is a downstream consumer. An exact Workbench scope needs a
Workbench package change and may touch only that package, its portable
transport and its own tools to qualify for exclusion from upstream releases.
When that is the only breaking change in an independent 0.x npm
preview, ask Nx to recalculate with commit scopes enabled. This keeps a
compatible pack feature at patch level. An ambiguous history, edited merge
or shared break keeps the broad proposal. Preview each pack separately.

Breaking changes normally retain every proposed bump. Core can stay at its
published version for a change scoped to `modeling-metamodel` or
`modeling-metamodel-rust` when the commit changes that project and all paths
belong to metamodel. This includes its private portable adapters. The same
commit can update the bundled API guide and the metamodel section of the
runtime baseline. The Node reference check, browser checks and parity replay
are validation inputs. Those proof files may accompany a scoped Metamodel
change without triggering Core. Apply this check to both compatible and breaking changes.
A core baseline change, an edited merge or an unscoped break keeps the
broad proposal.

This checks eligibility. Nx still decides the bump level for each retained
project. A shared change can still increase that level. Review compatibility
and compare actual artifacts before publication. Update the selection tests
when moving a package, adding a shared payload input or changing the graph.

For [#293](https://github.com/anarchitects/anarchitecture-modeling/issues/293)
the control was [#292](https://github.com/anarchitects/anarchitecture-modeling/pull/292)
at `0e1e0a9533113892802103cb12eefdba181a9312`. Nx 24.1.1 proposed new
versions of both runtimes even with `useCommitScope: true` in the npm
experiment. The scoped feature became an indirect patch for core. With
selection, only the metamodel crate advanced from 0.0.2 to 0.0.3 and its npm
package from 0.1.1 to 0.1.2 in a disposable rehearsal. The separate first ER
preview remained 0.0.1. These are preview results. Recheck on the release
revision. Regression coverage lives in the [Nx tests](../tools/release/nx-release.test.mjs)
and [Cargo rehearsal](../tools/release/prove-cargo-release.py).

The [#316](https://github.com/anarchitects/anarchitecture-modeling/pull/316)
rehearsal at `e940ff8` also exercised the stack of GitHub merges from #300.
Nx 24.1.1 attributed #292 to both core distributions and #316 to core on
npm through shared inputs. Core has no metamodel dependency. This case is
closer to shared-file attribution in
[Nx #34211](https://github.com/nrwl/nx/issues/34211) than to the downstream
dependency bump described in regression 3. In a disposable checkout, the
full preview and prepared checks selected metamodel 0.1.0 on Cargo and
0.2.0 on npm, retaining core 0.0.2 and 0.1.1 respectively. Review generated
breaking notes for [stray Git file lists](https://github.com/nrwl/nx/issues/38504)
before committing release changes.

## Dependency requirements

Keep the exact core dependency for the current distributions. Cargo uses
`=0.0.2` in the metamodel manifest. The npm workspace uses `workspace:*`
and [staging](../tools/publishing/prepare.mjs) replaces it with the exact
core version, currently `0.1.1` in the [public consumer lock](../tools/proofs/published/0.1.1/npm-lock.json).
An application lock records a particular resolution. Changing a published
requirement affects what a fresh consumer can resolve. Neither choice
determines which projects Nx considers affected.

For three-component release versions, these bounds apply to both
[Cargo](https://doc.rust-lang.org/cargo/reference/specifying-dependencies.html)
and [npm](https://github.com/npm/node-semver#ranges). The table excludes
prereleases and assumes the listed version as the lower bound.

| Baseline | Exact      | Tilde       | Caret       |
| -------- | ---------- | ----------- | ----------- |
| 0.0.2    | 0.0.2 only | Below 0.1.0 | 0.0.2 only  |
| 0.1.1    | 0.1.1 only | Below 0.2.0 | Below 0.2.0 |
| 1.2.3    | 1.2.3 only | Below 1.3.0 | Below 2.0.0 |

A bare three-component version is exact on npm and implies a caret in
Cargo. At 0.0.x, a tilde would admit the next patch even though Cargo
treats those versions as separate compatibility lines. Applications using
both crates can encounter distinct Rust types if they resolve two versions
of core. Keep callers exchanging typed values on the same core version.

On npm, a range would allow a newer core alongside an older native or WASM
payload compiled with a particular semantic core. Revisit ranges when a
consumer needs independent upgrades and the owner has evidence from mixed
versions, fresh installs and locked upgrades. Review dependent propagation,
archive validation and recovery together. Workspace tool requirements
remain a separate maintenance decision. Method Pack semantic and contract
pins always identify the exact definitions used by the document.

## Source versioning and release sequence

The [first branded Cargo procedure](production-registry-controls.md#first-branded-cargo-release)
was used for #242. For updates to an already published identity, use the
[subsequent release runbook](production-registry-controls.md#subsequent-releases).
The npm version and preview steps below still apply. For routine Cargo
updates, complete the [protected authentication check](production-registry-controls.md#protected-cargo-authentication-check)
and obtain fresh approval for the exact release before tagging or publishing.

This replaces the former permanent-`0.0.0` package-manifest convention under
#14 at Johan's request. It does not change published history, existing tags,
Conventional Commit authority, compatibility gates or publication authorization.
The reconciliation to `0.0.1` is metadata alignment, not another release.

1. Fetch release tags and start from a clean feature branch. Preview with the
   wrapper below. `next` derives versions from Conventional Commits and existing
   tags; `first` is reserved for an actually unreleased `0.0.0` package.
2. Apply the same Nx calculation to source:

   ```sh
   NX_NO_CLOUD=true node tools/release/version.mjs next
   ```

   This runs Nx `releaseVersion` and `releaseChangelog`, including automatically
   selected dependents. Review package manifests, any Yarn lockfile changes and
   package `CHANGELOG.md` files. Workspace dependency protocols are preserved;
   Yarn's `0.0.0-use.local` lock entries are link descriptors, not release versions.
   The command does not stage, commit, tag, push, create GitHub releases or publish.
   If a later step fails, inspect the working diff before retrying; the helper does
   not discard source edits. A rerun requires a clean, unreleased baseline.

3. Commit the generated changes with non-bumping intent (for example
   `chore: prepare package release`) and merge the reviewed release commit.
   Source manifests, generated changelogs and the archive versions must agree.
4. Run `publish.yml` in **preview / next** mode on that exact main commit, before
   creating the new tags. Preparation recalculates the expected versions using
   Nx's dry run and rejects mismatching committed source; it never invents an
   alternate version in a temporary manifest. If main or the intended release
   scope changes, regenerate/review the release files and obtain a new preview.
5. Review the exact archives, record current owner readiness/authorization,
   create only the approved package tags at the preview source SHA through the
   existing tag-control procedure, and publish the retained preview bytes. Never
   recalculate versions after those new tags exist. No permission is granted by
   applying versions, committing source or obtaining passing CI.

For the Rust-backed npm packages, the manual preview runs the binding producer on
Ubuntu and Alpine x64, Debian ARM64, and both Apple Silicon and Intel macOS.
It adopts the two resulting tarballs byte for byte after checking the source
revision, versions, package entries and digests for five native addons and
one WASM binary per package. The independent consumer installs those archives.
The Nx publication check verifies exact repacking. For the first Rust-backed release, #207 recorded
verification of the versioned pair and #208 recorded publication authorization.

CI separately checks **private, host-only packaging snapshots** at the current source
versions, so ordinary feature PRs do not need release-version commits. The
publisher explicitly refuses snapshot reports. Unchanged companion archives can
be included in `supportArtifacts` solely for installed-consumer verification;
only Nx's changed `artifacts` set is authorized and published.

## Preview and verification

Use the installed toolchain (Node 24, Yarn 4.18.1, Nx/@nx/js 24.0.6). The wrapper
always invokes the public Nx `releaseVersion` API with dry-run enabled and Git
commit, stage, tag and push disabled. It writes only the requested evidence JSON.

```sh
# Exact first-version preview; neither package is published by this command.
NX_NO_CLOUD=true node tools/release/preview.mjs /tmp/foundation-first.json first modeling-core modeling-metamodel

# After release tags exist: derive proposed versions from actual commit history.
NX_NO_CLOUD=true node tools/release/preview.mjs /tmp/foundation-next.json next modeling-core modeling-metamodel

node --test tools/release/*.test.mjs
yarn nx graph --file=tmp/ci-project-graph.json
node tools/release/check-commits.mjs tmp/ci-project-graph.json BASE_SHA HEAD_SHA
```

`next` deliberately has no production disk fallback: missing release history
must not silently turn a released package into a first release. The disposable
test fixtures use disk fallback solely to test non-bumping pre-release `init`.
They create synthetic tags only inside temporary repositories without remotes,
invoke installed Nx dry runs, and assert unchanged manifests, commits and tags.
No production tag is a test fixture.

The candidate evidence guard reads a reviewed record:

```sh
node tools/release/verify-candidate.mjs /path/to/restricted-candidate-review.json
```

Its inputs are `sourceSha`, the actual Nx `projectsVersionData`, per-project
`history`, reviewed `impacts`, `authorization` and `artifacts`. See
`tools/release/policy.test.mjs` for synthetic input examples. History records
include versions, registry/tag/other-channel review flags, exact source SHA,
reference and timestamp (at most 24 hours old). Impacts are `none`, `patch`,
`feature` or `breaking`, with a review reference. Authorization binds Johan,
source SHA, every selected version, every archive SHA-256 and any explicit
`1.0.0` stabilization. Manifest, intended tag and artifact versions must agree.

The guard checks evidence consistency and minimum compatibility bumps; it does
not authenticate a JSON assertion, infer API compatibility, retrieve archives or
authorize a release. #18 must obtain Nx output directly, derive archive metadata
and hashes from actual artifacts, validate the review/authorization references,
and call this guard immediately before any external mutation. Do not accept
untrusted PR-supplied approval fields as owner authorization. Recheck mutable
registry/tag history immediately before execution even within the 24-hour window.
The gate currently accepts stable distributions only; a later prerelease workflow
would need explicit policy and tests, without changing the first-release rule.

## Owner-defined control proposal for acceptance

1. Johan records authorization for the exact source, package versions, archive
   hashes and intended tag set, after compatibility and candidate-readiness
   acceptance. Stabilization is explicit and package-specific.
2. PRs and the existing required `main` check protect release configuration.
   Ordinary CI has read-only GitHub permissions and no npm publish credential.
3. Tag creation remains frozen. The [first-release tag plan](first-release-tags.md)
   supplies the proposed executor, exact-name payloads and restoration sequence
   for #22 review and separately authorized #23 execution. Replace only the required creation restriction with
   narrowly authorized owner/bot access; preserve tag update/deletion protection.
   Do not grant blanket tag bypass merely to test a release.
4. The owner or controlled automation may create capability tags only within
   the recorded authorization. Proposed Git commands are disabled by default in
   Nx config; direct CLI overrides do not confer authorization. The existing
   server-side freeze is the active enforcement boundary today.
5. Fresh history/identity/readiness checks, tagging and publication are uncached.
   Reuse cacheable build/test/lint/typecheck tasks, but inspect the actual archives.
   Publish core before its dependent metamodel. Stop on mismatch or partial
   failure and obtain the owner's recovery decision; no automatic rollback,
   republishing, tag rewriting or version improvisation.

Accepting #14 selects this policy baseline; it does not approve a release
candidate or activate new tag permissions. #18 owns the operational workflow and
any corresponding authorized control transition. The guarded workflow and staged
artifact procedure are documented in [publishing.md](publishing.md); their presence
does not authorize publication or change the live tag freeze.

## Initial history and evidence

On 17 November 2026, against main
`db8b76f81144e2e1e3f9c36dca59ffc8dfcd0594`, complete authenticated GitHub tag and
release listings were empty. npm metadata queries to `https://registry.npmjs.org`
for both package names returned 404. This establishes no visible distribution in
those queries; it does not establish npm scope control or exclude hidden/deleted
history or distribution through other channels. Those questions require fresh
owner-reviewed evidence before first publication; never turn a network/authentication
failure into an empty release history.

The #14 PR records installed-Nx scenario results and a real-workspace first
version preview. No existing version, lockfile or production tag is rewritten.
This policy follows the session's verified accepted versioning, caching and
release-authority decisions; no public runtime contract changes.

## Documentation readiness

Apply the [package documentation gate](package-documentation.md) to each affected
candidate. Missing, stale, wrong-package or materially unusable documentation blocks
that package's readiness. Verify the actual packed README/resources and executable
examples. Record version-specific notes and repeat checks after documentation
changes. Follow the [Cargo README checks](cargo-release.md#next-cargo-release-prerequisite)
for native crates. Verify registry pages and installed examples again after
separately authorized publication.

## Rust distribution and post-move rehearsal

The [Rust distribution feasibility decision](proofs/rust-distribution-feasibility.md) records the original feasibility work. Use the [verified post-move matrix](proofs/capability-first-migration.md#post-move-candidate-verification-183) for the candidate inputs to production preparation.

The [binding release and recovery rehearsal](proofs/binding-release-rehearsal.md#post-move-rehearsal-184) records the npm version preview, all four candidate identities, partial-publication recovery and the prerequisites for publishing the combined artifacts.

Use the [Cargo release operator guide](cargo-release.md) for the two semantic crates, their independent Nx version histories and the verified preview/apply procedure.
