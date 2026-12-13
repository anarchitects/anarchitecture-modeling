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
NX_NO_CLOUD=true yarn nx run rust-modeling-metamodel:cargo-package-candidates \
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

From that project, run `cargo generate-lockfile --offline` followed by `cargo metadata --frozen --format-version 1` with a fresh `CARGO_HOME`. In the observed external resolution both crate checksums matched the table, and Cargo unpacked both packages under the external Cargo home. #149 owns the independent application build, locked reinstall and behavioral checks against these exact bytes.
