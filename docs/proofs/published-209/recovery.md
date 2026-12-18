# Published conformance and recovery

This extends the [initial installation evidence](README.md) for #209. On
16 December 2026 the public Rust 0.0.1 and npm 0.1.0 artifacts reproduced the
tested behavior of the [accepted #183 candidate](../post-move-candidate-ledger.json).
The [production pin](../../../tools/proofs/published/pin.json) identifies the new
versions, archives, payloads and producer. The comparison uses the same
[fixture corpus](../../../fixtures/conformance/v1/manifest.json) and
[reference observations](../../../tools/binding-parity/oracle.json).

## Linux results from #235

[Run 49801652964](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/49801652964)
tested commit `f864d7b0dca6677d607d3a7fe0a0f2bf80473826`. Both downloaded
install reports matched [the Mac report](install.json) apart from the platform,
system and kernel. The Node root and explicit native results matched all
18 corresponding [example outcomes](examples.json) on each host. Both
`examples.json` files had SHA-256 `8aee0f543ac04d7f1c265e923789e9fd8eda118f8102b18fc79d9de0cf0ae0bc`.

| Host and installation log                                                                                                                     | Kernel           | SHA-256 of downloaded install.json                                 |
| --------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- | ------------------------------------------------------------------ |
| [Ubuntu 24.04 x64, glibc 2.39-0ubuntu8.12](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/49801652964/job/153435082345) | 7.0.0-1020-azure | `179d720ed0b7d9aa92ebaadb320ec8d955f373444f5db50beae6ae57b0d47da5` |
| [Alpine 3.24.4 x64, musl 1.2.6-r3](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/49801652964/job/153435082743)         | 7.0.0-1018-aws   | `be5ede0fc0b5e5d3e1a111c55e522e43efaa0ce39e938cbc40a116125f99746e` |

## Linux recovery results from #236

[Run 49805537010](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/49805537010)
tested commit `3e5b53b4dbdb3d35b50b2f009615c8cdbb8a8926` on the same hosts.
The downloaded install and example files had identical digests to #235.
Both recovery reports matched the [Mac Node observations](recovery.json)
for the corresponding host. Each passed all 112 observations, detected the
wrong identity and verified the extra plan retry. Each matched five historical
reader outcomes and recovered both original receipts after restoring the 0.0.4
lock with SHA-256 `b1b3ce0bad2b9f66f6216f8071710467551649b670f160cadc30bec8e7983eea`.

| Recovery log                                                                                                          | SHA-256 of downloaded recovery.json                                |
| --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| [Ubuntu x64 glibc](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/49805537010/job/153448528901) | `44350724904dbdbb2c7c25a690296399ed1c6a2b78234cf8fa56a34a17a1dd17` |
| [Alpine x64 musl](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/49805537010/job/153448528470)  | `9db04a1762b38a6cabb5e8c0cf89da31b7c0b2eec79c0cbfd7261e948273b5ac` |

## Apple Silicon replay

The [recovery report](recovery.json) records macOS Node and Safari results and
the native Rust comparison. Use the same [Rust](rust.json) and [Node](install.json)
toolchains as the initial proof.

- The Rust test application resolved both product crates through crates.io.
  Only the separate test adapter uses the fixture tooling and portable
  projections. All 47 cases passed. The deliberately incorrect identity
  expectation failed as intended.
- The independent 0.0.4 reference, Node-API and Safari each matched all 112
  observations, including input and result digests. The extra change-plan
  retry returned the existing record. A conflicting retry was rejected.
- The ordered Rust projection, Node and Safari reproduced both checkpoint
  byte sequences. The public typed Rust encoders retained the previously
  accepted field order differences at byte offsets 718 (strict) and 593
  (authoring). Their digests matched #183. Decoded values, deterministic
  re-encoding and receipt replay passed. Use the ordered representation when
  original JSON field order matters.
- The [Safari checks](../../../bindings/wasm/browser-suite.mjs) exercised
  calls before initialization, concurrent initialization and independent
  core initialization. The first metamodel WASM request returned HTTP 503.
  The second returned invalid bytes and triggered a compile error. Retrying
  `init()` after the asset was restored succeeded on the third request.
  Await successful initialization before resuming synchronous calls.
- Node rejected the simulated unsupported architecture and missing addon.
  Use an admitted host and reinstall the matching package pair from the lock.
  No TypeScript fallback ran.

## Reader limits and rollback

The disposable application first installed the 0.0.4 pair and saved its manifest
and lock. It then installed 0.1.0 offline, produced strict and authoring
checkpoints and restored both saved files. A fresh offline `npm ci` preserved
the original lock byte for byte.

The restored 0.0.4 reader reopened Node and Safari checkpoints and replayed the
original rename and import receipts. The strict decoder rejected a draft as
`unsupported-format`. The authoring decoder recovered it with `incomplete`
admission. Both paths preserved the checkpoint bytes and reopened with empty
undo and redo history. Retain the original bytes until recovery is verified.

The [older reader matrix](../../../tools/binding-parity/readers.json) matched
all 20 expected outcomes across ordered Rust, typed Rust, Node and Safari.
Versions 0.0.2 and 0.0.3 could read the strict checkpoint and replay its
command. Neither strict decoder admitted the draft. The 0.0.3 authoring
decoder also refused this draft and preserved the input. **Use the verified
0.0.4 pair and its saved application lock for this rollback.** Archimatrix's
existing 0.0.3 pin remains unchanged. This test makes no claim about arbitrary
consumer data, editor integration or a downstream upgrade.

## Repeat the proof

From the repository root on Apple Silicon with the [installation prerequisites](README.md#reproduce-the-checks),
use a new output directory. The Mac run opens the packed examples and failure
tests in Safari. The native report contains the synthetic checkpoint bytes
needed by the historical reader harness. This optional replay requires the
[retained registry](README.md#replay-the-original-rust-pair-offline) and the
Git object for the original source `a01e5031` to restore the fixture manifest
and lock. Populate the cache of third-party fixture dependencies once with
`cargo fetch --locked --manifest-path tools/conformance/rust/Cargo.toml`.
The native replay then runs offline. The npm checks require network access.

```sh
out=$(mktemp -d)
legacy=tmp/240/legacy
DEVELOPER_DIR=/Library/Developer/CommandLineTools python3 -B tools/proofs/native-consumer/published.py \
  --legacy-registry "$legacy" --rust-bin /opt/homebrew/bin \
  --report "$out/rust.json" --recovery "$out/native.json"
node tools/proofs/published/npm.mjs darwin-arm64 "$out/mac" "$out/native.json"
```

Omitting the native report limits reader verification to the JavaScript hosts
on the selected lane. Each Linux job runs the Node proof and retains its
`install.json`, `examples.json` and `recovery.json`. These checks never publish
packages or change a consumer repository.
