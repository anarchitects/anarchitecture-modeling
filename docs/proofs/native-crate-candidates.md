# Reproducible native Cargo candidates

Two clean, offline packaging runs at Modeling `7a752080e445caf33c6d2511a512fb30a0003fd6` produced the same archives, file contents and local Cargo index. Cargo compiled both packaged libraries in each run, resolving metamodel’s exact core dependency from the newly packaged archive. These are the retained inputs for the [isolated native consumer proof (#149)](https://github.com/anarchitects/anarchitecture-modeling/issues/149). [Staging issue #148](https://github.com/anarchitects/anarchitecture-modeling/issues/148) · [Binding proof contract](binding-proof-contract.md)

| Candidate archive                | Files | SHA-256                                                            |
| -------------------------------- | ----: | ------------------------------------------------------------------ |
| `modeling-core-0.0.0.crate`      |    12 | `982331724179eef9f231cef7785a804cdd09c36170d79552368e66947e1ba73a` |
| `modeling-metamodel-0.0.0.crate` |    49 | `e807bd238126fdcee541d3b5b2c619899b44c763a14f68f34d29ecb4587579b4` |

Both candidate versions come from Cargo metadata at the selected revision. Each archived manifest restricts publication to the named local candidate registry. The normalized metamodel manifest declares exactly `=0.0.0` for core, and its packed lockfile records the core archive checksum above.

Johan approved independent versions for all four packages on 13 December 2026. Each npm package continues from its own published history. For each npm binding release, record the exact crate versions it contains, the source commit and the artifact digests. The release rehearsal will verify registry identities and preview the versions before Johan authorizes publication. [Release policy](../releases.md) · [Release rehearsal #154](https://github.com/anarchitects/anarchitecture-modeling/issues/154)

## Reproduce the pair

Run from the Foundation checkout with its installed Yarn dependencies, Python 3.12 or newer, and native Rust/Cargo 1.100.1. The observed host was Apple Silicon macOS 27.2.1, with Homebrew rustc `20ddd0171`, Cargo `3acc79c0c`, Apple clang 21.0.0 and SDK 27.2. The target resolves the real toolchain from the active Rust sysroot, or accepts an explicit binary directory.

```sh
revision=7a752080e445caf33c6d2511a512fb30a0003fd6
NX_NO_CLOUD=true yarn nx run modeling-metamodel-rust:cargo-package-candidates \
  --revision="$revision" --rust-bin=/opt/homebrew/opt/rust/bin
candidate="$(pwd -P)/dist/crate-candidates/$revision"
(cd "$candidate/registry" && shasum -a 256 ./*.crate)
```

The uncached Nx target exports the committed inputs twice, each time into a new directory outside the checkout with an empty Cargo home. It runs `cargo package --workspace --registry candidate --frozen` with an allowlisted environment and the source commit timestamp. Cargo orders core before metamodel. The target accepts `--output=/absolute/directory` to retain the results elsewhere. An identical retained pair can be verified again. A conflicting destination fails verification and preserves its contents. [Packaging driver](../../tools/cargo/stage-candidates.py)

The candidate directory holds the following evidence:

- `registry/` holds both archives and their local index entries. Each library includes its committed Rust sources, package README identifying the source commit, repository LICENSE and NOTICE, staged and normalized Cargo manifests, and Cargo-generated lock. Tools, project configuration, external tests and the example binary are outside the archive allowlist.
- `staging.patch` records the manifest changes in the export. Staging copies LICENSE and NOTICE into each package and generates the two short READMEs. The retained workspace `Cargo.lock` has SHA-256 `94e340c730c98cee3a6acc2aac149497ad2ca6c9bf723ca318d8a44979cd2b94`.
- `evidence.json` records the source commit and timestamp, packaging-script hash, toolchain, versions, archive digests and SHA-256 of every archive member. The verifier compares source bytes with the export, checks both normalized manifests, both archive locks and both index entries, then compares the complete outputs from the two runs.

## Resolve from an external Cargo project

Copy the entire `registry/` directory, or reference its retained absolute path. In the consumer's `.cargo/config.toml`, set the local registry directory. The file URL identifies the candidate source across both archives and their locks. Cargo's source replacement points it at the retained bytes.

```toml
[registries.candidate]
index = "file:///modeling-candidate-index"

[source.candidate]
registry = "file:///modeling-candidate-index"
replace-with = "retained"

[source.retained]
local-registry = "/absolute/path/to/registry"
```

In the consumer’s `Cargo.toml`, request the desired library. A core-only consumer can use the same declaration with `modeling-core`.

```toml
[dependencies]
modeling-metamodel = { version = "=0.0.0", registry = "candidate" }
```

From that project, run `cargo generate-lockfile --offline` followed by `cargo metadata --frozen --format-version 1` with a fresh `CARGO_HOME`. In the observed external resolution both crate checksums matched the table, and Cargo unpacked both packages under the external Cargo home.

## Installed native consumer proof

On 13 December 2026, the initial install and a fresh locked reinstall each passed all 47 v1 cases through the archived public APIs. Both runs detected the deliberate identity mismatch and exited 1 with actual `"001"` and expected `"1"`. The [per-case JSON report](native-archive-consumer-results.json) records the artifact digests, fixture tree, dependency graphs, lockfile hashes and outcomes for [cross-runtime comparison #153](https://github.com/anarchitects/anarchitecture-modeling/issues/153). The result applies to the two archives above on Apple Silicon macOS 27.2.1, SDK 27.2, Homebrew Rust/Cargo 1.100.1 and Apple clang 21.0.0. [Consumer issue #149](https://github.com/anarchitects/anarchitecture-modeling/issues/149)

| External application | Observed behavior on both installs                                                                                                                                                                                                                                                                 |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Core only            | Constructed and structurally validated a model and preserved the spelling of an element ID. Cargo resolved core as the sole dependency.                                                                                                                                                            |
| Core and metamodel   | Strict assessment passed. A failed guard on the second edit preserved the input session. A successful rename survived encode, decode and reopen. An exact retry returned the existing receipt with empty live history. The decoder retained the original bytes on malformed and unsupported input. |
| v1 fixture runner    | All five suites matched the pinned corpus, with zero unsupported or mismatched baseline cases. The negative control failed on its expected diagnostic. Only this application used the 14 locked third-party fixture dependencies.                                                                  |

To reproduce, stage the pinned pair using the command above if needed. The fixture runner’s dependency archives must already be in the local Cargo cache. To populate an empty cache, run `cargo fetch --locked --manifest-path tools/conformance/rust/Cargo.toml` once before the proof.

```sh
NX_NO_CLOUD=true yarn nx run modeling-metamodel-rust:cargo-consumer-proof
```

The [driver](../../tools/proofs/native-consumer/archives.py) first checks both archives against the reviewed SHA-256 values and vendors the fixture tooling offline. It then builds the three applications in a temporary directory outside the checkout. Each application starts with an empty Cargo home. Its executable search path contains only Cargo, rustc and native linker utilities. Nx launches the proof from the workspace. The standalone command `python3 -B tools/proofs/native-consumer/archives.py` runs the same proof without Yarn or Nx.

The initial pass generates the consumer locks offline. The reinstall copies those locks into fresh applications and uses new Cargo homes and a new target directory. Both passes run Cargo metadata and release builds with `--frozen` and verify that the modeling manifests resolve under each consumer’s Cargo registry. Substituting a modified archive, even with matching changes to the supplied index and staging evidence, failed the pinned digest check before installation.

The target writes `dist/proofs/native-archive-consumer.json` after both runs agree. For #153, match the report’s two archive digests and fixture tree before comparing its suite and case IDs with the other runtimes. [Original source-consumer proof](native-parity-handoff.md)
