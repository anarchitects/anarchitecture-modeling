# Published Node platforms · 19 December 2026

[Issue #252](https://github.com/anarchitects/anarchitecture-modeling/issues/252)
adds Debian ARM64 with glibc and Intel macOS to the Node distribution.
The [release source](https://github.com/anarchitects/anarchitecture-modeling/commit/adb3749d2f6a024869f641574bf1b4a4a1a89535)
produced both npm packages and the two Rust crates.
The [release pin](../../../tools/proofs/published/0.1.1/pin.json) records
all four archive hashes, ten Node addons and two WASM modules.

| Download                                                                                                      | SHA-256                                                            |
| ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| [Core 0.1.1](https://registry.npmjs.org/@anarchitects/modeling-core/-/modeling-core-0.1.1.tgz)                | `964510af7ad479f5f81be01a0b7a7995da7796f3b431e06982abea22681dbdbf` |
| [Metamodel 0.1.1](https://registry.npmjs.org/@anarchitects/modeling-metamodel/-/modeling-metamodel-0.1.1.tgz) | `f2561b0730e47c1a0a7fb312f97e2682bb7bae68405e998cdad37caa73f15cb0` |

Both npm downloads matched the [reviewed preview](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/50483902510/artifacts/17308368481).
Their attestations identify [publication run 50490851325](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/50490851325).
Metamodel requires exactly core 0.1.1. The [Cargo results](cargo.json) record
the separate [core](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/50490404208)
and [metamodel](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/50490681974)
0.0.2 downloads, checksums, trusted publishers, Rust quick starts and documentation checks.

## Installed packages

The [preview results](preview.json) cover the exact archives on all five
native Node hosts and Safari. Each passed 112 observations against the
[shared reference](../../../tools/binding-parity/oracle.json). The earlier
[platform experiment](../node-platforms-252/README.md) used different archives.

The [registry proof](../../../tools/proofs/published/npm.mjs) uses a clean
directory outside the repository and a [fixed lock](../../../tools/proofs/published/0.1.1/npm-lock.json).
It installs with scripts disabled and only Node on the executable path,
checks which binary loaded, exercises missing and unsupported addons, then
reinstalls offline. Declaration checks use TypeScript 6.0.3 in a separate
installation. npm verified four registry signatures and two attestations.

| Public registry host               | Install                                    | Examples                                               | Recovery                                      |
| ---------------------------------- | ------------------------------------------ | ------------------------------------------------------ | --------------------------------------------- |
| macOS 27.2.1 ARM64 and Safari 27.2 | [Apple Silicon](darwin-arm64/install.json) | [Root, native and browser](darwin-arm64/examples.json) | [Node and Safari](darwin-arm64/recovery.json) |
| Debian 12.15 ARM64, glibc 2.36     | [ARM64](linux-arm64-gnu/install.json)      | [Root and native](linux-arm64-gnu/examples.json)       | [Node](linux-arm64-gnu/recovery.json)         |

## Recovery and exclusions

The proof restores the 0.0.4 lock offline and replays strict and authoring
checkpoints. Five older-reader cases per producer include the expected
0.0.3 draft refusal with source bytes retained. In the separate 0.1.0
restore on Apple Silicon, both Node versions reordered `relationships`
and `members` on draft re-encoding. Preserve original bytes for exact
recovery. The additional 0.1.0 Linux x64 restore used emulation.

Neither new host can run the 0.1.0 native pair. Keep a working build for
the target host and follow the [recovery guide](../../consumer/migration.md#upgrading-to-011).
Linux ARM64 musl remains unsupported. [#239](https://github.com/anarchitects/anarchitecture-modeling/issues/239)
covers other Node versions. This evidence does not establish consumer adoption.

## Replay

Use Node 24.24.0, Node-API 10 and npm 11.19.1. On Apple Silicon with Safari
remote automation enabled, run from the repository root.

```sh
out="$(mktemp -d)"
node tools/proofs/published/npm.mjs --release=0.1.1 darwin-arm64 "$out"
```

The [read-only workflow](../../../.github/workflows/published-consumers.yml)
runs the same command on Intel macOS, Ubuntu x64, Alpine x64 and Debian
ARM64 with the corresponding host argument. Each job uploads the install,
example and recovery reports. Omitting the release flag preserves the
[original 0.1.0 replay](../published-209/README.md).
