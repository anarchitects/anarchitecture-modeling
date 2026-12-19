# Package documentation coverage and verification

This checklist applies accepted Meta ADR-0024 to Modeling Foundation.
[#55](https://github.com/anarchitects/anarchitecture-modeling/issues/55)
introduced the original npm checks. Review the guide a consumer receives
from each archive and verify it again through the public registry after release.

## Package profiles and coverage

Modeling Foundation publishes two native Rust crates and two JavaScript
packages with TypeScript declarations. All four are framework-neutral
libraries. Metamodel exposes pack definitions/composition and a versioned codec,
so its documentation also covers pack identity, exact pins, registry input, formats,
diagnostics and unsupported data. It does not distribute a method/rule pack or
vendor assets. Nx is build tooling, not a consumer interface. Angular, Nest, CLI,
HTTP-client, renderer and host-loaded adapter profiles do not apply to these
artifacts. The private Node-API and WASM adapters ship inside the npm packages.

## Rust crates

| Consumer question             | [anarchitects-modeling-core](../packages/modeling-core/rust/README.md) | [anarchitects-modeling-metamodel](../packages/modeling-metamodel/rust/README.md) |
| ----------------------------- | ---------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| What do I install?            | One exact Cargo dependency, no runtime dependencies                    | Exact companion pair for the two public imports                                  |
| What can I try?               | Preserve a leading zero and validate a document                        | Locate a missing pack and identify the required definition                       |
| What does my application own? | ID allocation, rendering, storage and domain rules                     | Trusted registry, authorization, atomic saves and recovery                       |
| How do I upgrade?             | Check the versioned API and test saved data                            | Align core types and check strict and draft formats separately                   |

Each guide includes a complete Rust 2024 application, its output, error
handling, tested toolchain, support and security contacts, licensing and
notice locations. Check those details in each release review. The [branded
examples](proofs/branded-240/README.md) use an isolated registry. Their
availability instructions apply only to that rehearsal.

From a clean source revision with the pinned Rust toolchain, run
`python3 tools/cargo/stage-candidates.py`. The two independent builds must
agree. For each crate, staging compares the archived README, LICENSE and
NOTICE to the reviewed inputs. It extracts the installation, Rust and output
blocks from the archive and runs the example with a fresh Cargo home against
the packed registry. It checks dependency versions, checksums, lock stability
and output. The release rehearsal also rejects stale pins when metamodel
advances alone. Follow the [Cargo release checklist](cargo-release.md#next-cargo-release-prerequisite)
for final production archives and registry checks.

## npm packages

| Topic                                   | Core evidence                                                         | Metamodel evidence                                                  |
| --------------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Purpose and limits                      | Own README: structural model/view data, no method engine              | Own README: composition/validation/lifecycle, host responsibilities |
| Availability and install                | Copyable npm install; archive substitution stays in engineering proof | Copyable npm install; declared core dependency                      |
| Prerequisites                           | Node 24 ESM or browser WASM with explicit initialization              | Same, with initialization for each browser import                   |
| Quick start                             | Create Customer; reject duplicate identity                            | Require Customer definition; show invalid then valid                |
| Workflows and public surface            | Named exports, IDs/revisions, structure/references/views              | Exact pins, diagnostics/coverage, defaults/commands/history/codec   |
| Inputs, side effects and responsibility | Trusted typed input, no mutation/I/O; caller lifetime/host policy     | In-memory candidates, host authorization/atomic commit/recovery     |
| Examples                                | README JavaScript with expected output, API reference                 | README JavaScript plus full TypeScript lifecycle example            |
| Troubleshooting/support                 | Import/deep-path/runtime/identity/structure remedies, contact         | Peer/pin/coverage/stale-command/codec remedies, contact             |
| Lifecycle/versioning                    | Independent 0.x policy, support limits, migration/release notes       | Exact companion version and distinct pack/format axes               |
| License and notices                     | Apache-2.0, NOTICE and separate helper terms                          | Same; synthetic examples carry no standards certification           |
| Packaging/version references            | README and offline resources; source-SHA online links                 | Same, per-package artifact/version footer                           |

Source entry points are [core](../packages/modeling-core/README.md) and
[metamodel](../packages/modeling-metamodel/README.md). Detailed references are the
[consumer guide](consumer/README.md), [API](consumer/api.md),
[migration](consumer/migration.md), [release notes](consumer/release-notes.md) and
[lifecycle example](consumer/examples/lifecycle.mts). Common references identify
which package owns each operation; the core-only quick start requires no metamodel.
No general-purpose cross-method transformation or unimplemented profile extension
is advertised.

### npm archive and executable checks

`tools/publishing/documentation.mjs` constructs a bounded documentation inventory
from reviewed source. Staging copies the guides/example into `docs/`, pins README
online links and manifest homepage to the source commit, and records the committed package
version in the README. It ships consumer comparison/authoring guides and executable examples; engineering proof and publication execution records remain outside consumer documentation. This does not add runtime exports or dependencies. The raw
Yarn workspace pack remains a development packaging proof; the staged npm candidate
is the distribution archive inspected here.

Archive verification, installed-consumer checks and the guarded publisher compare
all expected documentation bytes with the reviewed source and check local links
and supported heading anchors. Regression cases reject missing/wrong-package/stale
READMEs, altered shipped examples, unpinned homepage, missing/escaping local targets,
missing anchors and absent/duplicate executable markers. Link parsing is bounded to
these inline Markdown pages, not a general website crawler or HTTP-access check.

The independent consumer uses the README's `npm init`/installation flow, substituting exact candidate archives for registry package names
with the existing credential-free disposable environment. It first installs core
alone, verifies that only core and tslib are present, extracts the installed
README's JavaScript and compares its output with the README expectation. It then removes the consumer installation/configuration, installs the exact
metamodel pair in a fresh npm project and repeats its quick start. No compiler or Nx is
installed at this stage. The later TypeScript proof uses the lifecycle file shipped
in the installed archive, with the existing strict NodeNext/Node16 checks. Locked
reinstallation repeats both README examples and the existing runtime/type proofs.
Evidence records the exact candidate, toolchain, README/example hashes, commands
and expected/observed output.

Run with this workspace's pinned toolchain:

```sh
node --test tools/publishing/*.test.mjs
NX_NO_CLOUD=true yarn nx run-many -t build test lint typecheck
NX_NO_CLOUD=true node tools/publishing/verify-archives.mjs
NX_NO_CLOUD=true node tools/consumer/check.mjs tmp/docs-consumer-evidence
```

Archive preparation requires a clean commit and a new output directory. CI
checks current-version snapshots that the publisher refuses; release previews
require committed source versions matching Nx's calculation. These are
verification commands, not publication instructions. Existing CI already runs the
publishing tests/archive proof and the fresh consumer proof. Tooling changes are
covered by shared Nx inputs; package READMEs are project inputs and consumer docs
are existing metamodel/package-check inputs. Archive, fresh-install and network
checks remain uncached. Builds/tests retain their existing cache policy. Report
actual affected selection and task results in the PR; no new docs service or
universal target is introduced.

## Review and release handoff

Review each README and its coverage table against the actual public contract. Update
README/references/examples/migration information in the same PR as consumer-visible
changes, or record why no change is needed. Missing or materially unusable docs
block the affected candidate's readiness.

The [published artifact checks](proofs/published-209/README.md) cover
the original unprefixed Rust 0.0.1 and npm 0.1.0 releases. Those original
crate archives contained short README stubs. The
[npm release notes](consumer/release-notes.md) describe the older guidance
in the npm archives. The updated sources apply to future packages. Repeat
the installed examples and inspect rendered pages, asset links, notices and
versioned references after each separately authorized publication.

### Packaged Rust guide rehearsal on 19 December 2026

For [#251](https://github.com/anarchitects/anarchitecture-modeling/issues/251),
a disposable clone of `626d9ada` included both guide corrections with
`fix` intent. Nx proposed 0.0.2 for both crates. The rehearsal applied
that preview, updated the guide pins and versioned links in the clone,
then verified the prepared source with `prepared-next`. The versions
below are local rehearsal results only.

On Apple Silicon macOS 27.2.1 with Homebrew Cargo and rustc 1.100.1,
`python3 tools/cargo/stage-candidates.py --registry crates-io` produced
two identical builds. Both packaged READMEs matched their prepared sources
byte for byte. Independent consumers ran the archived examples offline
with fresh Cargo homes, verified checksums and unchanged lockfiles.

| Crate                             | Output                                      | Archive SHA-256                                                    | README SHA-256                                                     |
| --------------------------------- | ------------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------ |
| `anarchitects-modeling-core`      | `001 valid=true`                            | `4bc3ef593ac53a637d8ccb436ae7053cbb7dca925499a710b944cabd8305fcea` | `1219c146343fe09d35d45ce61938c161f81d53985494a408b848b4101ced9631` |
| `anarchitects-modeling-metamodel` | `missing-pack at profile.selections.method` | `30877fa4a82438ef574f97371883720791de5539ca07305f0dc8f5f1cb36276c` | `6ed5241dcd2f1b50f0bab3f4b4eef37def156d3556b9008e17f989338e01bd74` |

From each extracted README outside the checkout, an anonymous request
to the [migration guide](https://github.com/anarchitects/anarchitecture-modeling/blob/65e549ab1fb7b09be8fccec04bbf03cbdc1b535c/docs/proofs/published-242/README.md#migrate-a-rust-application)
returned HTTP 200 and the rendered `migrate-a-rust-application` anchor.
Both guides used the branded imports and exact example pins. Metamodel's
packaged manifest required core `=0.0.2`. The crates.io and docs.rs URLs
matched the calculated versions. Each changelog URL used the proposed
branded tag and matched a local file with the expected version heading.
Live checks for these new versions await publication.

### Public Cargo verification on 18 December 2026

The [branded 0.0.1 release record](proofs/published-242/README.md#public-verification)
covers both rendered READMEs, tagged changelogs, versioned APIs, public
archive hashes and fresh Cargo installations. Both examples reproduced
their documented output. After the owner removed the unprefixed crates,
the compatibility sections in both published guides still linked to their
old crates.io pages. Those published archives remain unchanged. Follow the
[migration guide](proofs/published-242/README.md#migrate-a-rust-application)
and repeat the [release checks](cargo-release.md#next-cargo-release-prerequisite)
for each new candidate.

### Local verification on 17 December 2026

On Apple Silicon macOS 27.2.1, the examples from the unprefixed crate guides ran
against the [original 0.0.1 archives](../tools/proofs/published/pin.json)
with Homebrew Rust and Cargo 1.100.1. Core printed `001 valid=true` and
metamodel printed `missing-pack at profile.selections.method`, as documented.
The [branded rehearsal](proofs/branded-240/README.md#what-passed) reproduced
both outputs from the preview archives. The disposable release rehearsal
rejected an outdated metamodel pin before packing, then passed with metamodel
0.0.2 and core 0.0.1.

Local npm repacks used the verified 0.1.0 payloads and revised guides.
Fresh offline installs with Node 24.24.0 and npm 11.19.1 reproduced both
documented outputs. Core accepted the model and rejected the duplicate ID.
Metamodel reported `validation.required-property` and accepted the repair.
`yarn nx run modeling-metamodel:authoring-contract-check` also verified both
installed quick starts, declarations and old-reader behavior. These checks
do not establish registry rendering or qualify a future release.

## Earlier npm documentation work

[#23](https://github.com/anarchitects/anarchitecture-modeling/issues/23#issuecomment-7036881404)
records the first public npm verification at 0.0.1. #84 revised onboarding.

Both READMEs now prioritize npm installation and a useful Customer example.
Hardcoded package versions and contributor archive-setup instructions were removed
from usage pages; runtime prerequisites and serialized contract identifiers remain.
Release-specific version numbers remain in release notes. The publication execution
record is retained in [engineering history](proofs/publication-history.md), not
shipped as consumer guidance. The uncached `authoring-contract-check` also renders
the real staged documentation, installs the private local archives, verifies
offline resources and executes both installed README examples. Working-tree
archive evidence does not certify publication or live links for uncommitted files.
