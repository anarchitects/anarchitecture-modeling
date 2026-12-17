# Branded Cargo migration rehearsal

[Decision](../../adr/0006-capability-first-project-layout.md#branded-cargo-identities-approved-17-december-2026)
· [Operator plan](../../cargo-release.md#branded-cargo-transition)
· [Published pair and handoffs](../published-209/README.md#consumer-handoff-index)

On 17 December 2026 Johan approved the planned names and `vrxj81` as
intended initial owner. **The branded crates are unpublished.** Use the
unprefixed packages in production until a separately approved release.
No existing package, tag, lockfile or application needs to change now.

## Registry evidence

At 13:40 UTC the crates.io package, owners and sparse-index endpoints
returned HTTP 404 for both proposed names. No ownership was established.
Absence from the index does not reserve a name or guarantee first-publish
eligibility. Recheck all three sources immediately before release.

Read `https://crates.io/api/v1/crates/{name}` and its `/owners` endpoint,
then check the listed path at `https://index.crates.io`.

| Package                                                                 | Sparse index path                       | Observed version and owner |
| ----------------------------------------------------------------------- | --------------------------------------- | -------------------------- |
| `anarchitects-modeling-core`                                            | `an/ar/anarchitects-modeling-core`      | Absent                     |
| `anarchitects-modeling-metamodel`                                       | `an/ar/anarchitects-modeling-metamodel` | Absent                     |
| [modeling-core](https://crates.io/crates/modeling-core/0.0.1)           | `mo/de/modeling-core`                   | 0.0.1, `vrxj81`, available |
| [modeling-metamodel](https://crates.io/crates/modeling-metamodel/0.0.1) | `mo/de/modeling-metamodel`              | 0.0.1, `vrxj81`, available |

The original downloads matched the [published hashes](../../../tools/proofs/published/pin.json).
Both `modeling-core-rust@0.0.1` and `modeling-metamodel-rust@0.0.1` identify
`a01e503120a8d1aa76431a17e8b3507bab79a0b8`. Neither branded tag exists.
Keep those original tags and their [publication receipts](https://github.com/anarchitects/anarchitecture-modeling/issues/208#issuecomment-7766757661)
as the rollback reference.

## Upgrade a Rust application

1. Save the working application and build, `Cargo.toml`, `Cargo.lock`, original
   documents and retry inputs. Confirm a clean `cargo test --locked` passes.
   Inventory direct and transitive users with `cargo tree --locked`. Include
   plugins and public APIs that pass typed values across crate boundaries.
2. After publication, or against the isolated registry below, upgrade all
   callers that share model types in one change. Replace the old dependencies
   with the following entries. Core-only consumers omit metamodel.

   ```toml
   [dependencies]
   anarchitects-modeling-core = "=0.0.1"
   anarchitects-modeling-metamodel = "=0.0.1"
   ```

   Use `anarchitects_modeling_core` and `anarchitects_modeling_metamodel`
   in Rust imports. See the [core example](core.md) and [metamodel example](metamodel.md).
   Alternatively, [Cargo dependency aliases](https://doc.rust-lang.org/cargo/reference/specifying-dependencies.html#renaming-dependencies-in-cargotoml)
   preserve the local `modeling_core` and `modeling_metamodel` imports.

   ```toml
   [dependencies]
   modeling-core = { package = "anarchitects-modeling-core", version = "=0.0.1" }
   modeling-metamodel = { package = "anarchitects-modeling-metamodel", version = "=0.0.1" }
   ```

3. Run `cargo check`, inspect the lock diff and repeat `cargo tree --locked`.
   Confirm that the metamodel resolves the same branded core as the application.
   Check the four package names explicitly. A duplicate-version report alone can
   miss two different package names. An alias cannot change another library's
   dependency. If a third party still exposes old types, wait for a compatible
   release or isolate that integration behind a validated document boundary.
   Preserve input bytes and check format, profile, coverage and receipts before
   accepting decoded values.
4. Run `cargo test --locked` and the application's installed-host tests.
   Reopen copies of representative strict and draft checkpoints, compare
   diagnostics and retry the original commands. Stop writes on loss of data,
   changed assessment or duplicate edits. Restore the saved application,
   manifest and lock together, rebuild with `cargo build --locked` and verify
   the copies with the previous reader before resuming. Retain unreadable
   bytes for explicit recovery. A dependency rollback cannot undo saved data.

## What passed

The [rehearsal](../../../tools/proofs/branded-cargo.py) exports product source
from `6ee2fc57f90860162492f72c697939b663375409` and applies the proposed
names, imports, build lookups and candidate READMEs in a temporary directory.
The two 0.0.1 versions simulate prepared manifests. This checks packaging
and consumption independently of the pending Nx release changes.

| Local candidate                               | Files | SHA-256                                                            | Output from packed README                   |
| --------------------------------------------- | ----- | ------------------------------------------------------------------ | ------------------------------------------- |
| `anarchitects-modeling-core-0.0.1.crate`      | 13    | `975daca1b6e4d844b195082e226db9b8f6cef90ec966a90fb4da75dc47c7f07c` | `001 valid=true`                            |
| `anarchitects-modeling-metamodel-0.0.1.crate` | 49    | `766744350e0a67bc080a4a0d1c6ccd2ce046a63c17dab77bac8666f90d4b064f` | `missing-pack at profile.selections.method` |

- Cargo resolved the renamed workspace without other dependency changes.
  Rustdoc tests and Cargo package verification passed. Archive inventories,
  library names, repository and license metadata, source files, READMEs,
  LICENSE and NOTICE matched the staged inputs. The normalized manifest,
  index, packed lock and application lock agreed on the exact core dependency
  and checksum where applicable.
- Two applications with fresh Cargo homes ran the TOML and Rust blocks
  extracted from the archives. The core-only application resolved no metamodel.
  The second deliberately omitted a pack to exercise its diagnostic.
- An existing application switched to the branded pair with aliases and
  unchanged Rust source. Restoring its original manifest and lock in the
  same application reproduced the result with a fresh Cargo home and build.
  A separate application resolved both core names. Passing an old
  `ModelProfile` into the branded `ProfileDefinition` failed with Rust
  `E0308`. Identical fields and versions do not make those types interchangeable.
- The private Node and WASM projects retained their dependency keys using
  workspace aliases. Both build drivers needed the new Cargo names to locate
  semantic source files. The WASM receipt also needed the branded semantic
  identity. Both Node-API addons and both WASM modules built in release mode.
  Under Node, both paths returned `001 catalog`. The WASM check supplied the
  local binary to `init()` through a file-backed fetch.

This run covers Apple Silicon macOS 27.2.1, SDK 27.2, Homebrew Rust and
Cargo 1.100.1, Node 24.24.0, a separate Rust 1.100.1 compiler with the WASM
target and wasm-bindgen 0.2.130. It does not qualify final production archives,
browser loading, Linux targets, npm packaging or downstream document recovery.
Repeat those checks after the real manifest and controller changes.

## Reproduce

From the repository root, use Python 3.12 or later and the pinned toolchains.
Fetch the original archives and index records once. A retained local registry
from the verified first release can supply the same files.

```sh
cargo fetch --locked
legacy=tmp/240/legacy
mkdir -p "$legacy/index/mo/de"
for name in modeling-core modeling-metamodel; do
  curl -fsS "https://index.crates.io/mo/de/$name" -o "$legacy/index/mo/de/$name"
  curl -fsS "https://static.crates.io/crates/$name/$name-0.0.1.crate" -o "$legacy/$name-0.0.1.crate"
done
```

Set `WASM_RUSTC` to the compiler with the `wasm32-unknown-unknown` target
and `WASM_BINDGEN` to the CLI executable if it is outside PATH. On macOS
select the active SDK before running the build drivers.

```sh
export DEVELOPER_DIR=/Library/Developer/CommandLineTools
python3 -B tools/proofs/branded-cargo.py --legacy-registry "$legacy" --bindings
```

Omit `--bindings` for the Cargo-only proof. The script runs offline, uses
Cargo's local registry as a substitute for crates.io and removes the
temporary applications and builds on exit. It never pushes tags or archives.
