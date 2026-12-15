# Binding release and recovery rehearsal

On 13 December 2026, Nx 24.1.1 at Modeling revision `c97153ab7a18e8086442a419c3700abebf811826` proposed `0.0.5` for each npm package. An offline rehearsal recovered all four archives reviewed in #167 after simulated partial publication. The post-move rehearsal and Johan’s disposition follow. The original #154 evidence is retained below. [#154](https://github.com/anarchitects/anarchitecture-modeling/issues/154) · [Release policy](../releases.md)

## Post-move rehearsal (#184)

On 15 December 2026, Johan accepted the capability-first migration and this rehearsal for the exact #183 candidate. Source `4f1de8444a1dd88329972cdcecfa66cc70607fb1` identifies both reproducible Cargo archives and the single CI-produced npm pair from run `49529916156`. The rehearsal ran at the #216 merge, `70c54e0c2642e1d5380422473a06ba97a056d694`. [Four archive hashes and installed support matrix](capability-first-migration.md#post-move-candidate-verification-183) · [Payload and receipt ledger](post-move-candidate-ledger.json)

**Version preview.** Nx 24.1.1 selected both npm packages from `0.0.4` to `0.0.5`. Both changelogs include the opt-in WASM and installed-binding features plus relocation history. Metamodel’s changelog lists its core update to `0.0.5`. The source requirement remains `workspace:*`, which must resolve to the exact final core version when packed. The preview excludes the semantic and private adapter projects. A private adapter’s non-bumping `init` can appear in the changelog once its parent is selected. The five release fixtures exercised independent versioning, dependent selection, a documentation-only change and an adapter-only change. The two retained Cargo candidates are `0.0.0`. #205 owns the production versioning integration.

**Interrupted publication.** The offline simulator checked all four archives, embedded native/WASM digests, exact core requirements, notices and producer receipts against #183. It simulated Cargo core → Cargo metamodel → npm core → npm metamodel. After a lost acknowledgement for Cargo core it verified core and wrote the remaining three. After a lost acknowledgement for npm core it verified three and wrote only npm metamodel. A complete retry wrote zero. Stale selections, missing prerequisites, conflicting bytes and incorrect provenance all stopped before further writes. The published `0.0.4` TypeScript pair already occupies the candidate npm coordinates.

Replay from the checked-out rehearsal revision, using the retained directories from [#183](capability-first-migration.md#replay-the-exact-comparison). Keep the four archives, both assembly receipts, Cargo registry/index and source-bound ledger together. The GitHub npm artifact expires on 15 March 2027. Verify a retained copy against the ledger before resuming.

```sh
NX_NO_CLOUD=true node tools/release/preview.mjs --changelogs tmp/184-preview.json next modeling-core modeling-metamodel
node --test tools/release/nx-release.test.mjs
python3 -B tools/release/rehearse-binding-recovery.py --post-move tmp/183/producer/npm-binding-candidates tmp/183/cargo/registry
```

**Repository fallback.** A disposable clone reversed all 26 first-parent migration commits in reverse order. Both its index and working tree matched baseline `031095013f49429ec883c0649de2c382ce01523d` (tree `cec3b5b3db482c0f84816b89197c9f95f9b74557`). The restored layout passed frozen native Cargo tests and doctests, an offline immutable Yarn install and the eight original affected-file checks. On Darwin arm64, a fresh external install and locked reinstall of the retained #174 npm pair passed all 112 observations, packed examples and both checkpoint orders from the restored checkout. Independently, the published 0.0.2 and 0.0.3 readers repeated all 30 #183 reads, reproducing the combined rollback receipt byte for byte. [Historical #174 identities](capability-first-migration.md#pre-move-artifact-inventory) · [Archimatrix rollback](archimatrix-consumer-transition.md)

To repeat the layout rollback locally, run from a repository containing both revisions and with the locked Yarn and Cargo dependencies available. This range applies to the recorded rehearsal revision. A later rollback needs review of intervening work.

```sh
set -eu
scratch=$(mktemp -d)
baseline=031095013f49429ec883c0649de2c382ce01523d
start=70c54e0c2642e1d5380422473a06ba97a056d694
git clone --quiet --no-local . "$scratch/work"
cd "$scratch/work"
git remote remove origin
git switch --detach "$start"
git rev-list --first-parent "$baseline..$start" > "$scratch/commits"
git revert --no-commit --stdin < "$scratch/commits"
git diff --cached --exit-code "$baseline"
git diff --exit-code
YARN_ENABLE_NETWORK=0 yarn install --immutable
cargo test --frozen
NX_NO_CLOUD=true NX_DAEMON=false node tools/binding-candidates/graph-check.mjs
```

Restore consumers with the matching archived pair, lockfiles and complete native/WASM asset set. Recheck source identity and all hashes before using either historical set. A new revert commit, changed lockfile, toolchain, layout or documentation can change staged bytes and provenance. Rebuild both crates and the combined npm pair at the selected revision, regenerate receipts, and repeat the graph, installed native/Node/Safari, checkpoint and rollback-reader proofs before accepting new bytes.

**Owner handoff.** #207 receives the accepted engineering evidence. #103 can compare optional inference against the nine explicit Nx roots, seven Cargo edges and 19 affected checks. The move consolidated three product locks into one. A metamodel manifest edit now invalidates both semantic builds through their shared manifest input. Remote cache restoration and distributed execution need separate measurements. It must prepare and verify its own versioned production artifacts after the release route and registry controls in #205 and #206. Johan retains separate authority over production versions and publication. Archimatrix stays on `0.0.3` while paused. Native VSIX adoption, default-entry cutover and TypeScript retirement require separate decisions. [Production candidate issue #207](https://github.com/anarchitects/anarchitecture-modeling/issues/207) · [Optional Nx plugin evaluation #103](https://github.com/anarchitects/anarchitecture-modeling/issues/103)

## First crates.io release decision

On 14 December 2026, Johan selected a Modeling-local Nx Release adapter for the first crates.io release of `modeling-core` and `modeling-metamodel`, subject to acceptance of the route in Plugins #696. Nx will calculate each crate’s version and changelog. The adapter will apply those versions to the Cargo manifests, update metamodel’s exact core dependency and the lockfile, and verify that the applied changes match the preview. Cargo will package the crates. [Owner decision on #154](https://github.com/anarchitects/anarchitecture-modeling/issues/154#issuecomment-7687514955) · [Plugins #696](https://github.com/anarchitects/anarchitecture-plugins/issues/696)

Implementing and verifying the production adapter is follow-up work. After Johan verifies the registry setup and authorizes the exact versions, archives and channel, the protected publisher will publish core, verify its registry checksum, then publish metamodel. [Release policy](../releases.md)

## Identities and observed history

| Nx project                | Distribution and channel                               | Retained version        | Release evidence                                                                                                  |
| ------------------------- | ------------------------------------------------------ | ----------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `modeling-core`           | `@anarchitects/modeling-core`, npm `latest`            | `0.0.4` binding tarball | Published root at `0.0.4`. Nx previews `0.0.5`.                                                                   |
| `modeling-metamodel`      | `@anarchitects/modeling-metamodel`, npm `latest`       | `0.0.4` binding tarball | Same public history. Packed metamodel requires the exact core version.                                            |
| `rust-modeling-core`      | `modeling-core`, local Cargo registry `candidate`      | `0.0.0`                 | crates.io returned 404. Outside the Nx release allowlist.                                                         |
| `rust-modeling-metamodel` | `modeling-metamodel`, local Cargo registry `candidate` | `0.0.0`                 | crates.io returned 404. The retained manifest requires core `=0.0.0` and its lock pins the core archive checksum. |

Both npm listings showed maintainer `vrxj81`, the versions `0.0.0-stage` and `0.0.1` through `0.0.4`, and the single dist-tag `latest`. Both stable `0.0.4` Git tags point to `8dbebfb6902b9a642215ccd424908687e9927e92`. Downloading the published tarballs reproduced the two SHA-256 values under `references.registry` in the ledger. The binding tarballs have different bytes at the same coordinates. A future release needs freshly versioned and verified archives. [Core registry metadata](https://registry.npmjs.org/@anarchitects%2fmodeling-core) · [Metamodel registry metadata](https://registry.npmjs.org/@anarchitects%2fmodeling-metamodel) · [Publication record](https://github.com/anarchitects/anarchitecture-modeling/issues/23) · [Digest ledger](corrected-binding-parity-ledger.json)

The Cargo names had no visible crates.io listings or corresponding Rust release tags. Johan owns verification of registry control and prior distribution before applying the first-release rule. The four versions advance independently. Node-API and WASM remain private adapters delivered in each capability’s npm package. The rehearsal checked Apache-2.0 metadata and packed LICENSE and NOTICE against the repository for all four archives, plus bundled binding notices and pinned Rust library license files in each npm tarball. Clearance for publication applies to the exact final contents. [Cargo core lookup](https://crates.io/api/v1/crates/modeling-core) · [Cargo metamodel lookup](https://crates.io/api/v1/crates/modeling-metamodel) · [Binding proof contract](binding-proof-contract.md)

## Version selection and rebuilds

The preview used the existing project tags, Conventional Commits and explicit npm project allowlist. Both changelogs include the opt-in WASM entries and installed binding packages. Metamodel also records its update to core `0.0.5`. The workspace requirement is `workspace:*`. Check the resolved exact requirement again when packing the final versions. An isolated fixture selecting only a changed core advanced core from `0.0.4` to `0.0.5` and its dependent from `0.0.3` to `0.0.4`. A documentation-only fixture produced no version or changelog for either project. Both preserved the checkout and tags. The wrapper rejected `rust-modeling-core` as outside the configured projects. [Preview wrapper](../../tools/release/preview.mjs) · [Nx release fixtures](../../tools/release/nx-release.test.mjs)

The affected task graph selected both npm candidates and their WASM builds for a semantic core change, and metamodel alone for a semantic metamodel change. A shared WASM loader or assembly change selected both. Each candidate depended on its package build and WASM build. Under #160, carry these project names, tag patterns and package identities across the directory move, then repeat the graph, version preview and archive checks. [Affected graph cases](../../tools/binding-candidates/graph-check.mjs) · [Layout issue](https://github.com/anarchitects/anarchitecture-modeling/issues/160)

## Retained bytes and partial recovery

The input set uses revision `3b2482280f0a7bb0caeb313f438b9a85c1e60fbd`. GitHub Actions run `49167298882` built the npm pair in the repository’s Node bindings PR workflow. The rehearsal checked the assembly receipts, the four archive digests and each package’s Darwin arm64, Linux x64 glibc, Linux x64 musl and browser WASM payloads against the reviewed ledger. Each npm package embeds bindings built against its corresponding semantic crate at that revision. Metamodel also uses core. The native proof independently matched the archived semantic sources to the binding build inputs. These are candidate build records. A public release additionally needs its authorized publisher and registry provenance verified. [CI producer](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/49167298882) · [Source and artifact proof](corrected-binding-parity.md) · [Full archive and payload hashes](corrected-binding-parity-ledger.json)

The offline registry simulation used Cargo core → Cargo metamodel → npm core → npm metamodel. It stored the retained bytes and source for each coordinate. It interrupted the publisher immediately after a write became visible, before the caller received confirmation.

| Starting state                                                                                                                    | Observed result                                                |
| --------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| Cargo core already accepted                                                                                                       | Verified core, then wrote the three missing archives in order. |
| Both crates and npm core already accepted                                                                                         | Verified all three, then wrote only npm metamodel.             |
| All four accepted                                                                                                                 | Verified all four and wrote zero archives.                     |
| Stale selection, dependency out of order, changed retained bytes, existing version with different bytes, or wrong recorded source | Stopped before writing any additional archive.                 |

For an actual interruption, stop and read back every affected coordinate and its provenance. Retain the approved bytes. Johan reviews the observed result and authorizes the exact missing set before resumption. A digest or source conflict requires investigation. The simulator uses no credentials, registry client or signing capability. The existing npm workflow separates read-only preparation from the owner-dispatched `npm-release` environment with OIDC. Its current recovery controller covers the historical npm bootstrap. [Offline rehearsal](../../tools/release/rehearse-binding-recovery.py) · [Existing publish controls](../publishing.md)

## Production prerequisites and owners

- **Plugins #696** owns assessment of a supported Cargo adapter. Monodon 3.0.0’s observed manifest readers failed on inherited workspace versions and the Nx-to-Cargo dependency name mapping. Its lockfile hook catches failures and its publisher takes a source directory. Require an accepted adapter on the installed Nx version, with explicit name and tag mapping, independent versions, exact dependency updates and lockfile failure handling. The current supported Nx preview covers npm. [Adapter findings](https://github.com/anarchitects/anarchitecture-plugins/issues/696#issuecomment-7667606517)
- **Johan, Modeling owner**, owns Cargo name and channel verification, rights review and the controlled publisher setup. The source crates have publication disabled. The staged archives target only the local candidate registry. Before public distribution, establish trusted publisher authority for each registry, keep credentials away from PR builders, and extend the protected controller to consume retained, verified archives and reconcile immutable registry responses. [Native staging proof](native-crate-candidates.md) · [Release authority](../releases.md)
- **Johan** separately accepts the final versions, source, payloads, archives, channels and tags. Rebuild and repeat the installed checks on those exact bytes, including rollback and retries. The existing authorized npm route packages the TypeScript roots. Delivering binding payloads through those identities requires reviewing the combined archives and their provenance in that route. [Binding parity evidence](corrected-binding-parity.md) · [Candidate assembly](npm-binding-candidates.md)

## Reproduce locally

From the repository root, use the retained pair and Cargo registry from the [corrected binding proof](corrected-binding-parity.md#reproduce-the-comparison). The Python command needs Python 3.11 or later. The version preview follows the checked-out revision and its tags.

```sh
NX_NO_CLOUD=true node tools/release/preview.mjs --changelogs /tmp/modeling-release-preview.json next modeling-core modeling-metamodel
node tools/binding-candidates/graph-check.mjs
python3 -B tools/release/rehearse-binding-recovery.py \
  dist/binding-parity/49167298882/pair \
  dist/crate-candidates/3b2482280f0a7bb0caeb313f438b9a85c1e60fbd/registry
node --test tools/release/nx-release.test.mjs
```
