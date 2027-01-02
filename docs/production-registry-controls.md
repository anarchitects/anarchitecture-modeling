# Registry and publisher controls

[The first four Rust-backed releases](https://github.com/anarchitects/anarchitecture-modeling/issues/208#issuecomment-7766757661)
included the two unprefixed crates and the npm 0.1.0 pair. The [verification record](proofs/published-209/README.md#verification-decision)
links the reviewed archive identities, installation results and recovery limits.
The [first four-archive release](#first-release-record) remains historical evidence.

## Subsequent Workbench releases

After 0.0.1, the paired Workbench route uses trusted publishing only.
Keep Rust and npm histories independent. This route requires Nx to select
both projects. If only one changes, stop before creating tags.

1. With full tags, run `node tools/release/workbench-next.mjs preview PROJECT`
   for `modeling-workbench-rust` and `modeling-workbench` separately. Use
   `apply` on clean branches in that order. Align the embedded **crate**
   version in the runtime and tests. Verify both with `prepared` after
   merging. The two distributions can have different versions.
2. On main dispatch `production-candidate.yml` with `workbench` enabled.
   Verify the successful five-host run, retained `workbench-proof`, both
   digests, exact dependencies and Safari as in the original procedure.
3. Use separate owner records on #312 as below with operation
   `workbench-next` and authentication `oidc`. Readiness must also supply
   `bindings` keyed by both published package names. Each has provider
   `github`, repository `anarchitects/anarchitecture-modeling`, workflow
   `publish.yml` and environment `cargo-release` or `npm-release` respectively.
4. Only after owner acceptance use the protected creation window for
   each exact ledger tag and restore the freeze immediately. Dispatch
   `publish.yml` on main once per coordinate with the run, artifact and
   decision IDs. Bind each fresh authorization to its dispatch before
   environment approval. Verify the crate and its publisher before npm.
   Reconcile uncertain outcomes against registry bytes and provenance.
   Never resubmit matching bytes. The bootstrap path is retired.

### Recover Workbench npm 0.1.0

[Run 53338270869](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/53338270869)
stopped before upload. The registry configuration supplied a token placeholder.
Workbench now uses the registry in the checked manifest and an OIDC-only job.

Keep both tags at `7392a5f51c70643167cff9503d71de1be6b707c9`. Verify
the published crate and reconcile npm against the retained ledger from
producer `53333267343`, artifact `18479129306`. Only the direct correction
with the exact files in `productionSource` is eligible. Keep the original
source and current readiness record on #312. Record fresh owner authorization
for npm alone with `recoveryOfRun` set to `53338270869` and `controllerSha`
set to the reviewed correction on main. Bind a new dispatch as above.
Verify provenance against the controller and tarball bytes against the original
ledger. Once main advances this recovery is unavailable.

## Workbench first release

The first Workbench releases used the protected publishers. The following
steps record the historical bootstrap procedure. The private
workspace and binding crates cannot be published directly. Keep the two
projects separate from the established Core and Metamodel release groups.

1. With full tag history, use `node tools/release/workbench-first.mjs preview PROJECT`
   for `modeling-workbench-rust` and `modeling-workbench` separately. Use
   `apply` on clean branches in that order. Review the Nx-generated 0.0.1
   manifests, changelogs, lockfile, examples, runtime tuple and dependency pins.
   Merge the two scoped PRs before building the production candidate.
2. On `main` dispatch [production-candidate.yml](../.github/workflows/production-candidate.yml)
   with `workbench` enabled. Require a successful run, including all installed
   hosts. Download its immutable `workbench-proof` artifact. Record the run ID,
   artifact ID, expiry, source SHA and SHA-256 of `ledger.json`. Check the
   Rust and npm archive digests against the ledger. Test the same files from
   `dist/workbench` with `node tools/workbench/check.mjs --safari` on macOS ARM64.
   Local single-host bundles and PR runs are ineligible.
3. On [#312](https://github.com/anarchitects/anarchitecture-modeling/issues/312)
   use separate owner-authored records within 24 hours, as for the
   [branded crates](#record-and-dispatch). Both specify `operation` as
   `workbench-first`, `sourceSha`, `ledgerSha256`, numeric `producerRun` and
   numeric `artifactId`. In `foundation-production-readiness` record
   `decision` as `ready` and `otherChannelsReviewed` with `modeling-workbench-rust`
   and `modeling-workbench` both true after checking first-distribution history,
   rights, disclosure, host results and compatibility.
4. Obtain exact owner authorization before the [protected tag window](first-release-tags.md)
   for only `anarchitects-modeling-workbench-rust@0.0.1` and
   `modeling-workbench@0.0.1`. Restore the freeze immediately and check both
   references against the approved commit. For each dispatch, use a fresh
   `foundation-production-authorization` record with `readinessCommentId`,
   `authentication` set to `bootstrap`, and the ordered `remaining` names.
   Initially these are `anarchitects-modeling-workbench` and
   `@anarchitects/modeling-workbench`. Set `coordinate` to the first missing
   name. Only a verified published crate allows the npm upload.
5. On `main` dispatch [publish.yml](../.github/workflows/publish.yml) with
   `workbench-first`, `bootstrap`, that coordinate, both IDs for the retained
   artifact and both comment IDs. Bind numeric `runId` to this authorization
   before the owner reviews the protected deployment. Use one short-lived
   credential at a time, scoped as narrowly as supported. Use
   `CARGO_BOOTSTRAP_TOKEN` in `cargo-release`, then follow the
   [npm bootstrap controls](release-authentication.md#first-publication-credential)
   for `NPM_BOOTSTRAP_TOKEN` in `npm-release`. Remove and revoke each after
   the attempt. Save the receipt, check public bytes, pins, owners, npm
   provenance and documentation, then configure trusted publishers for
   subsequent releases. On ambiguous writes reconcile first. Never rerun
   an upload. A complete matching set requires zero writes.

## First branded Cargo release

Both branded 0.0.1 crates were published on 18 December 2026.
[Release receipts and public verification](proofs/published-242/README.md#publication-receipts)
identify the two deployments. The procedure below records the first publication.
Use [subsequent releases](#subsequent-releases) for any further version.

Johan confirmed the GitHub Actions trusted publisher for **each** new crate
on 18 December. Both settings specify `anarchitects/anarchitecture-modeling`,
`publish.yml` and `cargo-release`. These settings were owner-verified.
The API returned HTTP 403 for the settings lookup. Each first publication used a separate
bootstrap credential. Both environment secrets were removed after use and
Johan confirmed both tokens were revoked.

Neither first deployment exercised OIDC. For later versions use
[routine Cargo dispatch](#routine-cargo-dispatch). The steps below describe
the historical procedure only.

The `cargo-first` operation covers only the first 0.0.1 of
`anarchitects-modeling-core` followed by `anarchitects-modeling-metamodel`.
Use [#242](https://github.com/anarchitects/anarchitecture-modeling/issues/242)
for both owner decisions. After publication the owner removed the original
crates from crates.io. Keep their tags and receipts for audit. Use only the
[branded pair](proofs/published-242/README.md) for new Cargo installations.
The npm releases and consumer pins did not change.

### Prepare and review

1. Confirm first-release eligibility, including both registry spellings and
   other distribution channels. Follow the [Cargo guide](cargo-release.md#preview-and-apply)
   to prepare both versions with Nx. Review the exact core pin, both locks,
   changelogs, public README instructions and versioned links. Merge the reviewed
   source before building. The 0.0.0 preview cannot be staged for production.
2. Before tagging, run [Prepare branded Cargo release candidates](../.github/workflows/production-candidate.yml)
   on `main`. Its read-only binding jobs produce separate compatibility evidence.
   The [retention step](../tools/publishing/cargo-candidate.mjs) checks the
   `prepared-first` receipt, twice-built crates.io archives, README results,
   index records and name availability. Download `foundation-branded-cargo`.
   Keep the run ID, artifact ID, actual expiry and SHA-256 of `ledger.json`.
   The artifact holds the two crates and hashed evidence. No npm tarball enters
   the release set.
3. Qualify those exact bytes and record the consumer, host, upgrade, type
   isolation and rollback results. Recheck ownership, tag protections and
   the `cargo-release` environment. Johan must accept readiness and separately
   authorize the exact tags and publications. Apply only the approved tag window,
   restore the freeze immediately and confirm both branded tags point at
   the reviewed source. The controller does not create tags.

### Record and dispatch

Use two distinct Johan-authored comments on #242. Each needs one JSON object
in a fenced block with the indicated language. Both must be current within
24 hours, with authorization at or after readiness. Both objects include
`operation` set to `cargo-first`, `sourceSha`, `ledgerSha256`, numeric
`producerRun` and numeric `artifactId`.

- In `foundation-production-readiness`, set `decision` to `ready`. Record
  `otherChannelsReviewed` with exactly `modeling-core-rust` and
  `modeling-metamodel-rust` set to true after verifying each history.
- In `foundation-production-authorization`, include numeric `readinessCommentId`,
  `authentication` set to `{"cargo":"bootstrap"}`, the selected crate name
  as `coordinate` and the ordered array of all missing crate names as
  `remaining`. Select the first missing crate. Bind the new numeric `runId`
  to this record before approving the deployment.

Check the records and retained files locally with the downloaded artifact
as `bundle`. The workflow separately verifies the producer and live state.

```sh
node tools/publishing/check-production-review.mjs "$bundle/ledger.json" "$bundle" \
  "$readiness_id" "$authorization_id" cargo-first
```

For each approved dispatch, follow the [bootstrap controls](#protected-release-environments)
for a short-lived first-publication credential. In [publish.yml](../.github/workflows/publish.yml)
choose `main`, `cargo-first`, `bootstrap`, the exact coordinate, producer run,
artifact and both comment IDs. The intake job has no publishing credential.
The npm toolchain and publisher jobs are excluded. Review each deployment
individually. The protected job checks the run binding, current main,
environment, owner records, evidence, tags and live registry prefix again.
It can send one approved crate. Retain the `production-publication-receipt`
and remove and revoke the bootstrap credential after the attempt.

Verify the first crate's owner, index and downloaded digest before authorizing
metamodel. After any ambiguous write, stop and reconcile by reading the
registry. Use a fresh authorization and dispatch for the verified missing
set. A complete pair with `remaining` set to `[]` permits verification with
zero writes. Never rerun a failed deployment. If source or controller changes,
or the candidate expires, stop for a new review. The #208 recovery exception
does not apply. Verify public documentation and clean installs after publication.

## Subsequent releases

Use `cargo-next` for subsequent branded versions. The historical
[four-archive verifier](../tools/publishing/production-candidate.mjs) and
`production` operation require the original first-release records. The
[recovery exception](../tools/publishing/check-production-review.mjs) applies
only to the interrupted first release. Never reuse these approvals, override
the history checks or create replacement tags for published versions.

### Protected Cargo authentication check

Before the first routine upload, run this check from the reviewed
[publish.yml](../.github/workflows/publish.yml) on `main`. It requests a
real, temporary publishing credential. It cannot download a candidate or
invoke the transfer step. Obtain permission for the protected check first.

1. As owner, open Trusted Publishing in each crate's settings. Check the
   provider, repository, workflow and environment against both entries
   below. Stop on any difference or missing access. A successful exchange
   alone cannot establish that both individual bindings are correct.
2. On [#250](https://github.com/anarchitects/anarchitecture-modeling/issues/250),
   Johan records the verified settings and approves this check using a fresh
   fenced block like the one below. Replace the source with the full current
   commit. Initially omit `runId`.

```foundation-cargo-auth-check
{
  "operation": "cargo-auth-check",
  "authentication": "oidc",
  "sourceSha": "<current main SHA>",
  "bindings": {
    "anarchitects-modeling-core": {
      "provider": "github",
      "repository": "anarchitects/anarchitecture-modeling",
      "workflow": "publish.yml",
      "environment": "cargo-release"
    },
    "anarchitects-modeling-metamodel": {
      "provider": "github",
      "repository": "anarchitects/anarchitecture-modeling",
      "workflow": "publish.yml",
      "environment": "cargo-release"
    }
  }
}
```

3. Johan dispatches `cargo-auth-check` with `oidc` and the numeric
   `authorization_comment`. No artifact or readiness record is needed.
   Add numeric `runId` to that comment before reviewing the `cargo-release`
   deployment. The owner check expires after 24 hours. Never rerun a failed job.
4. Confirm the exchange and post-job revocation both succeeded. Retain the
   run URL, SHA, review reference and outcome. Never copy credentials,
   JWTs or step outputs. If either step fails, stop and reconcile with the
   owner. The [pinned action](https://github.com/rust-lang/crates-io-auth-action/tree/3268eb413133e2960fa4ae0e963ca76380c54cd9)
   masks the short-lived token and requests revocation during cleanup.

### 1. Determine the release set

Start from clean, reviewed source with full tag history and the pinned
toolchains and dependencies in the [Cargo guide](cargo-release.md#preview-and-apply).
Use a new receipt directory. Run the existing read-only previews before
editing any manifest or creating any tag.

```sh
out=$(mktemp -d)
export NX_NO_CLOUD=true NX_DAEMON=false
node tools/release/distribution-identities.mjs
python3 tools/release/cargo-release.py preview "$out/cargo-next.json" next
node tools/release/preview.mjs --changelogs "$out/npm-next.json" next modeling-core modeling-metamodel
```

Compare Nx's current and proposed versions, dependency changes and changelogs
with registry history and compatibility impact. A core change can require a
metamodel release. Check embedded semantic versions and each affected npm
payload even when only a binding changed. The four adapter crates stay
private. An unchanged proposal needs no release. At `4c997a0e` both previews
resolved the published 0.0.1 crates and 0.1.0 npm pair and selected no updates.

### 2. Prepare and rehearse

- Review the [version policy](releases.md#independent-lifecycles) and
  [crate documentation prerequisites](cargo-release.md#next-cargo-release-prerequisite).
  For an authorized preparation, apply the reviewed Cargo receipt using
  `python3 tools/release/cargo-release.py apply "$out/cargo-next.json" next`
  and follow the [npm source-version procedure](releases.md#source-versioning-and-release-sequence)
  for npm changes. Each tool expects its own clean baseline. If the baseline
  changes, preview again and review the new result. Merge the reviewed
  manifest, dependency, lock and changelog changes before packaging.
- Before any tag or write, review and test the controller against
  existing registry histories, the actual release set and unchanged companions.
  Bind it to fresh issue records and the intended controller and producer
  revisions. Verify trusted publishing for each existing crate and npm
  package, including repository, workflow and protected environment. The
  Cargo bootstrap credential was for first publication only. Stop if the
  routine binding or owner authority cannot be confirmed.
- Rehearse a clean run, an interrupted write and a complete retry with zero
  writes. Check that wrong digests, stale decisions, unapproved versions and
  missing dependencies fail before transfer.

### 3. Verify and authorize the exact candidate

Build from one immutable reviewed revision without publishing credentials.
Retain the producer run and artifact IDs, expiry, version evidence, prior
histories and channels, approved destinations, all archive digests, npm
integrities, payload digests, dependency pins, licenses and notices in the
review record. Reproduce the final bytes with the same toolchain. Inspect
each packed README and execute its examples. Install the exact archives
outside the workspace and repeat the [host and recovery matrix](proofs/published-209/recovery.md).
Check rollback with the last supported pair and its saved application lock.
The #209 pins describe this release only. Keep them intact and bind new
proofs to the new ledger, versions, expected invocations and checkpoints.

Obtain Johan's fresh readiness decision and separate authorization for the
exact tags, artifacts, operations and channels. Recheck protections, record
expiry and registry state immediately before execution. Create only approved
tags at the reviewed source, restore the tag freeze immediately and verify it.
Use the protected environment and individual deployment review for each
authorized coordinate.

### Routine Cargo dispatch

1. Before tagging, run [production-candidate.yml](../.github/workflows/production-candidate.yml)
   on the reviewed `main` version commit. It uses `prepared-next` and retains
   both branded archives, Nx data, prior versions and build evidence in
   `foundation-branded-cargo`. Review the ledger and proofs as above. A
   metamodel-only release must reproduce the published core bytes. A new
   core requires a new metamodel with the exact dependency and lock checksum.
2. Use two fresh Johan-authored comments on the same Modeling release issue.
   Follow the [record format](#record-and-dispatch) with these changes.
   Both blocks use `operation` set to `cargo-next`. Readiness includes the
   freshly verified `bindings` map above. Authorization sets
   `authentication` to `{"cargo":"oidc"}` and `selected` to the ordered
   branded crate names with a non-null Nx `newVersion`. Set `remaining` to
   the missing subset in dependency order and `coordinate` to its first
   entry. For a fully verified retry set `remaining` to `[]` and choose a
   selected coordinate. Only the selected projects receive new tags.
3. Check both records and the downloaded artifact before dispatch.

```sh
node tools/publishing/check-production-review.mjs "$bundle/ledger.json" "$bundle" \
  "$readiness_id" "$authorization_id" cargo-next
```

4. After the separate tag approval and freeze restoration, Johan dispatches
   `publish.yml` on `main` with `cargo-next`, `oidc`, the coordinate, candidate
   run and artifact IDs and both comment IDs. Bind numeric `runId` to this
   authorization before reviewing the individual deployment. The source,
   producer and controller must agree. Any change requires fresh evidence.
5. Intake has read-only access. The protected job checks the reviewed bytes,
   tags, registry history, exact dependencies and approval again before
   exchange. A complete matching set skips exchange and upload. Otherwise
   the controller rechecks the decision and transfers one archive, then
   verifies the index, download and GitHub publisher source and run.
   Require a verified receipt and successful credential cleanup before
   authorizing the next coordinate. Never supply a bootstrap or stored token.
6. On ambiguity preserve the receipt. Reconcile the original run and
   bytes, including any pending API or index propagation, before issuing a
   fresh decision for the verified missing set. Never infer absence from a
   timeout. Stop on conflicting digests, provenance, dependencies or tags.

### 4. Publish and reconcile

Process only the approved changes in dependency order, verifying unchanged
dependencies by their existing public digests. For a full set the order is
Cargo core, Cargo metamodel, npm core, npm metamodel. Keep each run-bound
receipt, including failures. Verify registry versions, downloaded bytes,
dependency pins, channels and applicable provenance before moving on.
Follow [interruption recovery](#interruptions-and-readback) and the
[npm attestation procedure](#when-npm-serves-the-tarball-before-its-provenance).
Treat expired artifacts or unexplained differences as a stop. A fresh build
requires fresh review.

After publication, install from the public registries with clean caches,
verify distribution pages and documentation links, repeat the locked
installs and recovery checks, and compare the results with the candidate.
Record the owner disposition, outstanding limits and version-specific
consumer handoffs. Publication does not change downstream applications.

### Cargo verification evidence for #250

On 19 December 2026 Johan rechecked both crates in the owner settings and
confirmed all four fields above for each. Read-only GitHub API checks showed
only the `main` branch, required reviewer `vrxj81`, self-review allowed and
administrator bypass disabled. Public index and download checks matched both
[branded 0.0.1 digests](proofs/published-242/README.md#publication-receipts)
and the exact core pin.

In a disposable clone based on `c3dc079f`, Nx selected only metamodel
`0.0.2` for a rehearsal. Two offline builds agreed and the retained
core matched the public digest. The paired version rehearsal also passed.
With simulated endpoints and synthetic credentials, the pinned action
exercised exchange, masking, refusal and revocation. The
[controller tests](../tools/publishing/cargo-next.test.mjs) simulated
interrupted writes at both coordinates and verified zero duplicate uploads.
The controller also processed the rehearsed archives through intake, inspection,
authorization and transfer with simulated GitHub and registry responses. The
receipt recorded `available-verified` and contained no test credential.

The protected authentication check remains pending on merged `main`.
The first live upload and reconciliation require a separately approved
release. No release version or tag was reserved by these rehearsals.

## First release record

On 15 December 2026 Johan authorized applying the dedicated `cargo-release` environment protections. Modeling owns the release decision. This is the #206 preparation record for the #205 adapter merged at `2ddc2a1a69c04c472b01e8b3d8526a19c9b38741`. Credential provisioning and publication each require separate authorization. [Release epic](https://github.com/anarchitects/anarchitecture-modeling/issues/204)

## Registry readback on 15 December 2026

| Destination                                                                                | Observed state                                                                                                                                                       | Verification and follow-up                                                                                                                                                                                     |
| ------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| crates.io `modeling-core` and `modeling-metamodel`                                         | Both spellings of each name (hyphen and underscore) returned 404 from both the crates.io API and the sparse index. Names are allocated at first publication.         | Recheck both names immediately before first publication.                                                                                                                                                       |
| npm `@anarchitects/modeling-core` and `@anarchitects/modeling-metamodel`, channel `latest` | Both publicly list maintainer `vrxj81`, Apache-2.0, versions `0.0.0-stage` and `0.0.1` through `0.0.4`, and `latest` at `0.0.4`.                                     | Johan checked both package settings and confirmed GitHub Actions, repository `anarchitects/anarchitecture-modeling`, workflow `publish.yml` and environment `npm-release`. Local CLI inspection returned E401. |
| GitHub `npm-release`                                                                       | Main branch only, required reviewer Johan (ID 5003361), self-review allowed, administrator bypass off, zero environment secrets.                                     | Recheck the effective rules for the exact release.                                                                                                                                                             |
| GitHub `cargo-release`                                                                     | Created with Johan’s authorization. At 13:57 UTC, GitHub readback verified the same reviewer, self-review, branch, bypass and zero-secret settings as `npm-release`. | Recheck immediately before separately authorized credential provisioning.                                                                                                                                      |

Repeat the readback from a checkout with Node 24 and authenticated read-only GitHub access. The receipt contains public package metadata and environment protection facts. It reports environment secret counts. An authorization error or incomplete listing stops the check.

```sh
mkdir -p tmp/206
node tools/publishing/registry-readiness.mjs > tmp/206/registry-readback.json
npm trust list @anarchitects/modeling-core --registry=https://registry.npmjs.org
npm trust list @anarchitects/modeling-metamodel --registry=https://registry.npmjs.org
```

Johan confirmed that he created the crates.io account through GitHub sign-in and granted access to the `anarchitects` organization. The crates.io profile confirms the publisher handle is `vrxj81`. Johan verified his email in Account Settings and confirmed that Anarchitects has the right to publish both Rust crates, `modeling-core` and `modeling-metamodel`, under Apache-2.0 and that neither crate has had a prior official distribution. [Cargo account and name requirements](https://doc.rust-lang.org/cargo/reference/publishing.html#before-your-first-publish)

## Protected release environments

The live `cargo-release` environment uses the checked-in reviewer and branch-policy payloads. Only `main` may deploy. Johan must approve, can review his own dispatch, and administrators must follow the same rules. The readback command checks both environments against the same rules used by the existing npm controller. [Environment settings](../.github/governance/npm-release-environment.json) · [Branch policy](../.github/governance/npm-release-main-policy.json)

| Phase                | Identity, permissions and evidence                                                                                                                                                                                                                                                                                                                                                                    |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Prepare and inspect  | Unprivileged jobs build, install and check the exact production archives. Pin source commit, producer run/artifact IDs, versions, registry destinations, SHA-256 for all four archives, npm integrity, embedded crate versions and native/WASM payload digests. Preserve LICENSE, NOTICE and third-party evidence for the actual bytes.                                                               |
| Approve              | Johan accepts the exact production candidate in #207. A separate #208 execution record identifies that acceptance, source, versions, digests, destinations, authentication mode and ordered operations. Re-read GitHub’s owner identity, approval records, protected source, workflow and effective environment before the privileged job can write.                                                  |
| Cargo bootstrap      | For each first crate publication, use the protected `cargo-release` job and a short-lived first-publication token limited to the approved names and operation to the extent supported by the account. Verify scope and expiry before use. Remove the environment secret and revoke the credential after the attempt. The public registry currently requires an API token for the initial publication. |
| Cargo routine        | After each crate exists, its owner configures trusted publishing for `anarchitects/anarchitecture-modeling`, the reviewed release workflow and `cargo-release`. Give only that protected publisher job OIDC write permission. Verify each binding and restrict traditional publishing once the route is established.                                                                                  |
| npm routine          | Use the established identities, `publish.yml`, `npm-release`, the npm registry and `latest`. Confirm both packages allow the intended GitHub trusted publisher. Use the protected Nx publisher for the retained combined tarballs.                                                                                                                                                                    |
| Retain and reconcile | Keep the exact four archives, producer evidence, approval records and per-coordinate registry receipts through verification and recovery. The existing npm candidate transfer has a seven-day retention window. Record the actual artifact expiry. If bytes or evidence expire, produce and review a new candidate before publishing. Retain the final receipt with the release record.               |

The `production` operation in `publish.yml` checks the candidate in a job with read-only permissions. Each dispatch selects one coordinate. The Cargo job has access to the separately provisioned first-publish credential and submits the reviewed archive bytes once through Cargo’s registry API. The npm job uses OIDC and the existing isolated Nx publisher. Only trusted controller code runs in either job. The current staging archives target the local `candidate` registry, including metamodel’s core dependency. The production reader rejects these archives. [Controller](../.github/workflows/publish.yml) · [Cargo registry protocol](https://doc.rust-lang.org/cargo/reference/registry-web-api.html#publish) · [crates.io trusted publishing](https://crates.io/docs/trusted-publishing) · [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/)

## Checking the first four archives locally

The read-only review command fetches current main and the two owner comments from GitHub. Give it a retained ledger and a directory containing the four archives. It derives the filenames from the fixed package names and the reviewed versions. It reads and hashes each archive without installing it. A successful result identifies the four archives for review. The workflow additionally checks the producer run and artifact, committed versions, tags, legal files, payloads, current registry state and effective environment.

```sh
node tools/publishing/check-production-review.mjs "$LEDGER" "$ARCHIVE_DIR" "$READINESS_COMMENT_ID" "$AUTHORIZATION_COMMENT_ID"
```

The ledger includes `sourceSha` and an ordered `archives` array. Each entry supplies `registry`, `name`, `channel`, `version` and `sha256`. Use `https://crates.io` with a null channel for the two crates, followed by `https://registry.npmjs.org` with channel `latest` for the two scoped packages. Keep producer, dependency and host evidence in the same reviewed ledger or reference it by digest. Both owner records bind the SHA-256 of the entire ledger file, including this evidence.

Use the existing publisher’s 24-hour owner record window. The #207 comment contains a fenced JSON record labeled `foundation-production-readiness` with `decision` set to `ready`, `sourceSha` and `ledgerSha256`. The #208 comment uses `foundation-production-authorization` with the same hashes, `readinessCommentId` and `operation` set to `publish-four-archives`. Both decisions must come from the configured owner, and authorization must be at least as recent as readiness. Recovery requires its own missing-set authorization and reconciliation.

## Handoff from #207 to #208

Run **Prepare production release candidates** on `main` to build the review artifact. Its jobs have read-only repository access. Cargo packages the two semantic crates offline for crates.io and verifies that the metamodel lockfile contains the packaged core checksum. The binding jobs assemble the two npm tarballs and exercise the same bytes on Ubuntu and Alpine. The final job checks the committed versions with Nx, reproduces both tarball digests with the publisher toolchain, and reads all four archives with the production inspector. [Preparation workflow](../.github/workflows/production-candidate.yml)

Download `foundation-production-candidate` from the successful run. Its `ledger.json` lists the four filenames, destinations and SHA-256 digests. The `evidence/` directory holds the hashed version reports, build details, production pin, local Cargo index entries and Linux receipts. Use those exact archives for the remaining local host checks. Record the run ID, artifact ID, expiry and ledger digest with the owner decision in #207.

1. **Retain the production inputs.** The #207 producer contract is a successful `workflow_dispatch` from `main` in `.github/workflows/production-candidate.yml` in this repository. Upload one artifact named `foundation-production-candidate` containing `ledger.json` and the four archives at its root. Record its immutable run ID, artifact ID and expiry. #207 owns the producer and the exact host proofs. Use the same official Node 24.24.0 and npm 11.19.1 as the protected publisher when verifying the combined archive hashes.
2. **Supply release evidence.** Include Nx `projectsVersionData` for the four projects. Each archive entry has its sorted prior registry version list in `history`. Both npm entries also contain `priorDistTags`, SHA-512 SRI in `integrity`, and `payloads` mapping each of the three `native/<name>-<platform>.node` paths and `wasm/backend_bg.wasm` to SHA-256. The four tags must resolve to the reviewed source through the separately authorized tag procedure. Each Cargo archive must resolve its dependencies on crates.io. The controller checks the embedded metamodel lock against the core archive digest.
3. **Record the decisions.** Add `producerRun` and `artifactId` to both owner records. Readiness also records `otherChannelsReviewed` for all four Nx names and `impacts` for the npm version policy. The #208 record adds `authentication` of `{"cargo":"bootstrap","npm":"oidc"}`, the selected registry package name in `coordinate`, and the ordered, currently missing package names in `remaining`. When stabilization applies, include the existing package-specific stabilization decision. Keep the durable release record with the retained hashes, eligibility checks and #207 acceptance.
4. **Dispatch and bind the run.** Choose `production` on `main` in `publish.yml`. Supply the producer run, artifact ID, coordinate and both comment IDs. The intake job checks the reviewed bytes, reproduces both tarballs, and verifies the registry state before requesting environment approval. Add the new Actions run ID as a JSON number in the #208 record’s `runId` before approving the deployment. The protected job checks those records again, requires the ledger digest from intake, and refuses a rerun of an earlier attempt.
5. **Verify before advancing.** A dispatch writes at most the selected coordinate. Save its `production-publication-receipt` with #208, including a failed attempt’s last recorded status. The next dispatch must observe the exact prior bytes. Cargo checks the index, downloaded archive and core dependency. npm also verifies the Sigstore signature, GitHub workflow identity, source commit, tarball integrity and publishing run. Preserve prior execution records by using a fresh authorization comment for the next dispatch.

For each separately authorized first publication, the operator supplies a fresh, scoped `CARGO_BOOTSTRAP_TOKEN` to `cargo-release`. Remove the secret and revoke the token after the attempt, including a failed intake. Trusted-publisher enrollment for each crate follows its initial publication.

## Recovering the interrupted #208 release

[Cargo core 0.0.1 was verified](https://github.com/anarchitects/anarchitecture-modeling/issues/208#issuecomment-7764679260). [Metamodel intake stopped](https://github.com/anarchitects/anarchitecture-modeling/issues/208#issuecomment-7764825705) before credential access on a duplicate API read. The controller now checks the version and publisher from the same identified crates.io response used for name discovery. It still checks the sparse index and hashes the downloaded crate independently. An API denial stops inspection.

Normal production still requires the candidate to match current `main`. Only this interrupted release can use the following recovery procedure.

1. Preserve all four tags at `a01e503120a8d1aa76431a17e8b3507bab79a0b8`. Keep producer `49740441292`, artifact `16971753423` and ledger SHA-256 `190c4ad7f6ce27e5bf68778cc69afa1f526ce5d14c2c5eb03a63ae2d22a491fd`. The artifact expires on 23 December 2026 at 07:12:56 UTC. Stop if unavailable or expired.
2. Review the merged controller SHA. Its first parent must be the tagged source. The controller checks GitHub’s commit file list against the exact paths in `check-production-review.mjs` for the controller, tests and this runbook. Any other change, including a workflow, package or lockfile change, stops recovery. Keep this commit at the tip of `main` through the remaining deployments.
3. Reconcile all four coordinates. Confirm current #207 readiness for the original ledger and obtain Johan’s fresh authorization for the verified missing set and exact controller. Both records retain the 24-hour limit. If renewal is needed, use new comments and preserve the original decisions. Merging this change grants no recovery authority.
4. For each dispatch, create a new #208 authorization comment using the existing schema with `operation` set to `recover-remaining-archives`, numeric `recoveryOfRun` set to `49758271999`, and `controllerSha` set to the full merged SHA. Retain the original `sourceSha`, producer, artifact, ledger, authentication and current readiness reference. Set `remaining` to the ordered missing names and `coordinate` to the first one. Start with `modeling-metamodel`, `@anarchitects/modeling-core`, `@anarchitects/modeling-metamodel`. Cargo core cannot be selected.
5. Run the read-only review above. Dispatch **production** on `main` for one coordinate. Bind the new numeric `runId` to its record before Johan reviews the protected deployment. Never rerun a failed attempt. Verify the receipt and registry before advancing. On any failure stop, reconcile and obtain fresh authorization.

The receipt links both commits. The producer, release tags, version evidence and ledger identify the original archive source. npm 11.19.1 attests the actual publishing workflow commit (`controllerSha`) on `main`. Verify that signature, workflow, invocation and tarball digest alongside the original producer and ledger. The controller compares the repacked tarballs with the approved bytes before publication. No workflow identity is overridden. Retain the receipts with #208 and retire this bounded recovery path after reconciliation.

## Interruptions and readback

Execute Cargo core, Cargo metamodel, npm core, then npm metamodel. Verify each published coordinate before proceeding. After an interrupted or ambiguous write, stop, read back every affected coordinate and retain the original approved bytes. A missing read during registry propagation is inconclusive. A checksum, provenance, source, destination or dependency conflict stops the operation. Johan authorizes only the verified missing set on resumption. A complete matching set requires zero writes. [Recovery rehearsal](proofs/binding-release-rehearsal.md#post-move-rehearsal-184)

A transfer receipt is stored separately from candidate input. The following redacted example shows the fields from the offline Cargo exercise. For npm, the receipt also records the payload digests and signed publishing run URL.

```json
{
  "sourceSha": "<reviewed source>",
  "ledgerSha256": "<approved ledger digest>",
  "actor": "vrxj81",
  "run": 100,
  "authorization": "<#208 owner comment>",
  "readiness": "<#207 owner comment>",
  "producerRun": 20,
  "artifactId": 21,
  "name": "modeling-core",
  "version": "0.0.1",
  "registry": "https://crates.io",
  "channel": null,
  "sha256": "<crate digest>",
  "status": "available-verified",
  "at": "<UTC timestamp>"
}
```

For Cargo, compare the public sparse index entry and the downloaded crate against the approved SHA-256. For metamodel, supply the independently approved core version. The command accepts only the two semantic crate identities and uses fixed HTTPS destinations. A successful response proves the bytes and index relationship. Match the retained producer evidence separately for provenance.

```sh
node tools/publishing/cargo-readback.mjs modeling-core "$CORE_VERSION" "$CORE_SHA256"
node tools/publishing/cargo-readback.mjs modeling-metamodel "$META_VERSION" "$META_SHA256" "$CORE_VERSION"
```

### When npm serves the tarball before its provenance

The [first Rust-backed npm release](https://github.com/anarchitects/anarchitecture-modeling/issues/208#issuecomment-7766757661) showed that a package can be downloadable while its attestation endpoint still returns HTTP 404. Both signed statements later verified against the original uploads.

1. After the upload, the production controller verifies the registry integrity and downloaded tarball bytes. It then requests the attestation immediately. HTTP 404, 429, 5xx and read timeouts trigger another **attestation read only** every 10 seconds for up to 15 minutes. Each request is capped at 30 seconds or the remaining time, whichever is shorter. This window is separate from the tarball check. Leave the job running while it waits.
2. The controller checks the signed statement once. A permanent HTTP error, malformed response, invalid signature or mismatch in the package, digest, workflow, commit or run stops the job immediately. Only a verified statement for the exact publishing attempt permits the final `available-verified` receipt.
3. If the read times out or verification fails, preserve the `upload-started` production receipt and the approved inputs. Stop before any dependent publication. **Do not rerun the upload.** Reconcile the registry version, channel, tarball, dependencies and signed provenance against the original authorization and run using read-only checks. Inspection of existing versions still fails immediately on missing provenance. Append the reconciliation evidence to the release record. If any coordinates are missing, obtain fresh owner authorization for only that set.

[npm readback](../tools/publishing/registry.mjs) · [Provenance verification](../tools/publishing/npm-provenance.mjs) · [Cargo readback](../tools/publishing/cargo-readback.mjs)

Test the local checks with `node --test tools/publishing/*.test.mjs`. Replaying the four retained #183 archives reproduced the two lost-acknowledgement cases and zero writes on a complete retry. Synthetic Cargo readback checks reject wrong bytes, a mismatched index checksum, a wrong dependency, a yanked version and an unavailable coordinate.

On 15 December, the read-only provenance verifier checked the signed public npm core `0.0.4` statement against source `8dbebfb6902b9a642215ccd424908687e9927e92` and publisher run `47541135759`. Local inspection of both retained #183 tarballs verified all eight payload hashes. Homebrew Node 24.24.0 produced identical uncompressed tar contents but different gzip bytes. With the checksum-verified official Darwin arm64 Node 24.24.0 binary and npm 11.19.1, the isolated Nx workspace reproduced both original archive digests. #207 must repeat this check on its production artifacts. [Historical publisher run](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/47541135759)

An offline exercise ran all three production controller entry points with local GitHub and registry responses, a synthetic production Cargo pair and the retained #183 npm pair. Intake checked all four archives and the ordered registry state. The Cargo transfer submitted one framed archive to the test registry and recorded `available-verified` after reading its bytes back. A hosted production run requires the #207 producer and an exact #208 authorization.
