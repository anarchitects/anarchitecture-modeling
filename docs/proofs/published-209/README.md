# Published registry installs for #209

> **18 December 2026** · The owner removed both unprefixed crates from
> crates.io after publishing the [branded pair](../published-242/README.md).
> The evidence below describes the original release. Replaying it requires
> retained Cargo archives for the Rust portion. The npm packages remain
> available at 0.1.0 and can be verified independently.

On 16 December 2026 both crates at **0.0.1** and both scoped npm packages at
**0.1.0** passed independent installation on Apple Silicon macOS 27.2.1.
Metamodel resolved exactly the matching core on each registry.

| Runtime                                                   | Evidence                                                                                                                                                                                                                                                                                                      |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Homebrew Rust and Cargo 1.100.1, SDK 27.2                 | [Two clean builds](rust.json) reproduced the 16-element and 1,000-element checkpoints with independent Cargo homes and the [consumer lock](../../../tools/proofs/published/Cargo.lock).                                                                                                                       |
| Node 24.24.0, Node-API 10, npm 11.19.1                    | [Registry and install report](install.json) records the four downloads, eight binding hashes, two signed invocations and the [npm lock](../../../tools/proofs/published/npm-lock.json). Both roots used the installed native addons. An unsupported architecture and a missing addon each failed as expected. |
| Node roots, explicit native imports and Safari 27.2 roots | [All 27 example results](examples.json) include both READMEs, five packed examples, the installation guide and the two checkpoint orders from #174. Safari awaited initialization before synchronous calls.                                                                                                   |

## Release identity

The [unchanged pin](../../../tools/proofs/published/pin.json) is the
`evidence/pin.json` entry in the [#207 archive ledger](https://github.com/anarchitects/anarchitecture-modeling/issues/207#issuecomment-7762501272)
from [producer run 49740441292](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/49740441292).
The ledger SHA-256 is `190c4ad7f6ce27e5bf68778cc69afa1f526ce5d14c2c5eb03a63ae2d22a491fd`.
The four release tags identify source `a01e503120a8d1aa76431a17e8b3507bab79a0b8`.

The [#208 reconciliation and individual receipts](https://github.com/anarchitects/anarchitecture-modeling/issues/208#issuecomment-7766757661)
identify the later npm publishing controller `6ee56a6019b7530481a94cb69e01d7dfbef0f60e`.
The verifier checks that commit and each invocation against npm's signed
provenance. Both workflows originally failed while waiting for provenance after
upload. A failed read calls for read-only investigation. Never republish these versions.

## Reproduce the checks

Use a fresh output directory for each run. On Apple Silicon, put Node
24.24.0 and npm 11.19.1 on PATH. The [npm proof](../../../tools/proofs/published/npm.mjs)
uses the public npm registry and opens Safari against a temporary loopback
server. It requires no Rust installation, stored archives or workspace build.

```sh
out=$(mktemp -d)
node tools/proofs/published/npm.mjs darwin-arm64 "$out/mac"
```

The new install report covers npm only. The original [install report](install.json)
also recorded the two crates while they were still available. The npm proof verifies
tarballs independently of `npm ci`, disables lifecycle scripts, inspects the
installed payloads and declarations, then repeats the runtime tests offline
in a separate application. A third installation checks signatures, strict
TypeScript 6.0.3 declarations for roots and both subpaths under Node16 and
NodeNext, and matching conceptual/logical output.

The [original workflow](https://github.com/anarchitects/anarchitecture-modeling/blob/adb3749d2f6a024869f641574bf1b4a4a1a89535/.github/workflows/published-consumers.yml)
ran the same proof on Ubuntu 24.04 x64 with glibc 2.39 and Alpine 3.24.4
x64 with musl 1.2.6. Use `linux-x64-gnu` or `linux-x64-musl` in place of
`darwin-arm64` above on those hosts. The current workflow checks
[0.1.1](../published-252/README.md).
The [branded Cargo check](../published-242/README.md#repeat-the-branded-consumer-check)
runs in a separate job with its own ledger and report.

### Replay the original Rust pair offline

Use Python 3.11+ and Homebrew Rust and Cargo 1.100.1 on Apple Silicon. Set
`legacy` to a retained local registry with `<name>-0.0.1.crate` and
`index/mo/de/<name>` for each of `modeling-core` and `modeling-metamodel`.
The [replay](../../../tools/proofs/native-consumer/published.py) checks both
archives and the original index entries against the #209 pins, builds twice
in separate offline Cargo homes and compares the lock and checkpoint hashes
with the historical results. Reports identify the source as `retained-offline`.

```sh
out=$(mktemp -d)
legacy=tmp/240/legacy
DEVELOPER_DIR=/Library/Developer/CommandLineTools python3 -B tools/proofs/native-consumer/published.py \
  --legacy-registry "$legacy" --rust-bin /opt/homebrew/bin --report "$out/rust.json"
```

Without those retained inputs, only the live npm and branded Cargo checks
can run. Use the [complete replay commands](recovery.md#repeat-the-proof)
to include the historical Rust checkpoints in the reader tests.

## Verification decision

On 16 December 2026 Johan Vrolix accepted the installed-package and recovery
evidence for the exact four [#208 publications](https://github.com/anarchitects/anarchitecture-modeling/issues/208#issuecomment-7766757661)
identified above. This covers the two crates on Apple Silicon, the npm pair
on Node 24.24.0 on Apple Silicon and both Linux x64 hosts, and Safari 27.2
on Apple Silicon. See the [Linux logs, conformance, loader failures and rollback limits](recovery.md)
and [#222 runtime retirement decision](https://github.com/anarchitects/anarchitecture-modeling/issues/222).

The [Node and browser guide](../../consumer/README.md#installation-and-compatibility)
was also exercised directly from its code blocks. A fresh npm 11.19.1
application installed both exact versions from the public registry. Its
resolutions and integrity values matched the consumer lock. Node printed
`001 catalog` on the first run and again after `npm ci --offline`. Safari
27.2 displayed `001 catalog` from the unchanged HTML page and copied assets
over loopback HTTP. The browser check used the rendered page after a
WebDriver session timed out. These checks cover the source guide. The
published archives retain the documentation bundled at release time.

The original 0.0.1 archives retain their short README files. The
[18 December branded release](../published-242/README.md#public-verification)
passed the [Cargo documentation checks](../../cargo-release.md#next-cargo-release-prerequisite).
The accepted rollback
used the 0.0.4 application lock. Version 0.0.3 refused the tested draft.
Archimatrix retains its 0.0.3 pins.

## Consumer handoff index

On 16 December 2026 Modeling delivered the [verified release evidence](#verification-decision)
to all seven recipients tracked in [#209](https://github.com/anarchitects/anarchitecture-modeling/issues/209).
Each comment identifies the same four [published artifacts and their hashes](../../../tools/proofs/published/pin.json).

| Registry  | Core                                | Metamodel                                |
| --------- | ----------------------------------- | ---------------------------------------- |
| crates.io | `modeling-core@0.0.1`               | `modeling-metamodel@0.0.1`               |
| npm       | `@anarchitects/modeling-core@0.1.0` | `@anarchitects/modeling-metamodel@0.1.0` |

Each link opens the original handoff comment. Blueprint and Archimatrix require
repository access. Each recipient decides whether to evaluate or adopt the release.

| Handoff                                                                                                       | Evidence for the recipient                                                          |
| ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| [Blueprint #87](https://github.com/anarchitects/anarchitecture-blueprint/issues/87#issuecomment-7773095993)   | Node deployment, semantic comparison limits and application recovery checks.        |
| [Archimatrix #12](https://github.com/anarchitects/archimatrix/issues/12#issuecomment-7773097513)              | Native VSIX packaging and installed-host checks needed before revisiting 0.0.3.     |
| [Community #780](https://github.com/anarchitects/anarchitecture-community/issues/780#issuecomment-7773098746) | Mapping modeled intent to governance evidence and gaps for Python and dbt.          |
| [Plugins #695](https://github.com/anarchitects/anarchitecture-plugins/issues/695#issuecomment-7773099919)     | Cargo dependency inference, Nx task ordering and cache checks.                      |
| [Plugins #696](https://github.com/anarchitects/anarchitecture-plugins/issues/696#issuecomment-7773101022)     | Independent release identities, interrupted publication and delayed npm provenance. |
| [Plugins #699](https://github.com/anarchitects/anarchitecture-plugins/issues/699#issuecomment-7773102079)     | Node-API root imports, platform selection, loader failures and rollback.            |
| [Plugins #700](https://github.com/anarchitects/anarchitecture-plugins/issues/700#issuecomment-7773103215)     | Browser root imports, WASM asset loading, initialization and retry.                 |
