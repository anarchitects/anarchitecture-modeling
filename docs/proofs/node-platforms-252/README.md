# Native Node installation on five hosts

On 19 December 2026, both packages from [PR #264](https://github.com/anarchitects/anarchitecture-modeling/pull/264)
passed clean installs on all five hosts below. **Debian ARM64 glibc and Intel
macOS require a new npm release.** These test archives still carry the source
version `0.1.0`. The [published 0.1.0 archives](../../../tools/proofs/published/pin.json)
have different digests and cover three hosts.

[Run 50461093889](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/50461093889)
built [artifact 17299341729](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/50461093889/artifacts/17299341729)
from `1b090a587c7b189f1bd9660c23475f0a6d6bf7e0`. Its Git tree matches
the squash merge `ebad4145045ca9680f2597fea76121605eacab0a`.
The [checksums](SHA256SUMS) cover the pair, both assembly records, the payload
inventory and the four hosted install and rollback report pairs.

| Candidate archive                  | SHA-256                                                            |
| ---------------------------------- | ------------------------------------------------------------------ |
| `@anarchitects/modeling-core`      | `27ab71ec8644155c686c870b9fd50e6e8765308c4e594d0d04b867b277bcdaba` |
| `@anarchitects/modeling-metamodel` | `3120018e983790370ea57e310b66e7b143b1e9a03d34ea9aba8444f0ebf04185` |

## Installed results

Each host ran Node 24.24.0, Node-API 10 and npm 11.21.3. The [consumer check](../../../tools/binding-candidates/consumer.mjs)
installed core alone, added metamodel and repeated the pair check after
`npm ci`. It ran offline with scripts disabled and only Node on the executable
path. It checked the loaded binary, root and `/native` identity, failure on
a missing addon or unsupported host, and declarations under Node16, NodeNext
and Bundler resolution.

| Host                          | Selected addon    | Evidence                                                                                                                                                          |
| ----------------------------- | ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Debian 12 ARM64, glibc 2.36   | `linux-arm64-gnu` | [Native ARM64 job](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/50461093889/job/155703390164) and Debian 12.15 container on Apple Silicon |
| Intel macOS 26.7.3            | `darwin-x64`      | [Intel job](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/50461093889/job/155703390218)                                                    |
| Apple Silicon macOS 27.2.1    | `darwin-arm64`    | [Local replay](#replay-on-apple-silicon)                                                                                                                          |
| Ubuntu 24.04 x64, glibc 2.39  | `linux-x64-gnu`   | [Ubuntu job](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/50461093889/job/155703390210)                                                   |
| Alpine 3.24.4 x64, musl 1.2.6 | `linux-x64-musl`  | [Alpine job](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/50461093889/job/155703390175)                                                   |

- All 112 [reference observations](../../../tools/binding-parity/oracle.json) matched on each host, including input and result digests. The negative control detected the deliberate identity error. All nine public examples passed through each of the two Node entries.
- All hosts wrote identical strict and authoring checkpoints. After restoring the saved `0.0.4` lock, the reader replayed both commands and reproduced both byte sequences. The [older readers](../../../tools/binding-parity/readers.json) reproduced all 25 expected results across five hosts. They replayed strict data and refused the authoring format, including the `0.0.3` authoring reader.
- The [archive checks](../../../tools/publishing/binding-preview.mjs) verified the ten native addon digests and two WASM digests. The [binary checks](../../../tools/binding-candidates/stage.mjs) verified CPU and ABI. This run covers Node execution. Linux ARM64 musl remains unsupported. [#239](https://github.com/anarchitects/anarchitecture-modeling/issues/239) tracks other Node LTS versions.

## Replay on Apple Silicon

Use the repository root with the tool versions above. Run the two `npm pack`
commands in the [workflow's fetch step](../../../.github/workflows/node-bindings.yml)
after creating `dist/binding-inputs/support` and `dist/binding-parity/readers`.
GitHub lists 19 March 2027 as the artifact expiry.
After expiry, use retained copies with the same checksums.

```sh
out="$(mktemp -d)"
gh run download 50461093889 --repo anarchitects/anarchitecture-modeling \
  --pattern 'npm-binding-*' --dir "$out"
(
  set -e
  sums="$PWD/docs/proofs/node-platforms-252/SHA256SUMS"
  (cd "$out" && shasum -a 256 -c "$sums")
  pair="$out/npm-binding-candidates"
  export MODELING_SOURCE_REVISION=1b090a587c7b189f1bd9660c23475f0a6d6bf7e0
  export MODELING_PARITY_PIN="$pair/pin.json"
  node tools/binding-candidates/consumer.mjs --pair "$pair" \
    --lane darwin-arm64 --rust-roots --examples \
    --rollback-readers dist/binding-parity/readers \
    --parity tools/binding-parity/oracle.json --report "$out/darwin-arm64.json"
  node tools/binding-parity/rollback.mjs dist/binding-parity/readers \
    "$out/rollback.json" "$out/darwin-arm64.json" \
    "$out"/npm-binding-receipt-darwin-x64/darwin-x64.json \
    "$out"/npm-binding-receipt-linux-arm64-gnu/linux-arm64-gnu.json \
    "$out"/npm-binding-receipt-linux-x64-gnu/linux-x64-gnu.json \
    "$out"/npm-binding-receipt-linux-x64-musl/linux-x64-musl.json
)
```

Two local runs produced the same SHA-256 for `darwin-arm64.json`
(`bf130816d2638cb894735a4e34295751d86da2ee7a5ff20e44fb7235f5d62ae2`)
and `rollback.json` (`6cb6cdad6f1884582330837bc13acd5476380f1d742ad7a0ba22f26d718c8800`).
The host report includes the OS and tool versions.

## Release follow-up

For [#252](https://github.com/anarchitects/anarchitecture-modeling/issues/252),
repeat the matrix on the [versioned release pair](../../releases.md) and link
both published archives and clean registry installs for downstream verification.
Check recovery against the [last supported deployment](../../production-registry-controls.md#3-verify-and-authorize-the-exact-candidate)
on each host. The published `0.1.0` pair cannot serve as a Node rollback on
either new host because it lacks both binaries. Consumer adoption remains a
separate decision.
