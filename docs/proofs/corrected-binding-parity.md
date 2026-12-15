# Corrected binding candidate

Issue #167 corrects the five direct differences found on the #166 candidate. The original archive identities, observations and four downstream differences remain in the [#153 evidence record](installed-binding-parity.md).

## Encoder contract

For strict and authoring envelopes, the ordered-data Rust encoders and the JavaScript entries preserve reference bytes, including the field order of copied commands. The native probe in #153 invoked these ordered-data encoders through a test adapter that converted typed results back to JSON. Its reported offsets describe that conversion path.

Johan accepted deterministic encoding with equivalent recovery for the separate public typed Rust encoders. A typed checkpoint carries one value for multiple possible input field orders. The typed probe calls both public encoders, reopens each result, compares the complete checkpoint and assessment, re-encodes to identical bytes and retries the retained command. Both encodings also go through the published rollback readers. [Typed encoder proof](../../tools/binding-parity/typed-recovery.rs)

## Verified candidate

The npm pair was built from `3b2482280f0a7bb0caeb313f438b9a85c1e60fbd`. Ubuntu, Alpine, macOS Node and Safari installed the same two tarballs. Two independent builds from that revision produced identical Cargo archives. The native consumer verified the archived semantic sources against the Node and WASM build inputs, installed the crates offline, then repeated the checks with a locked reinstall. [CI producer and Linux consumers](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/49167298882) · [Archive identities, payload hashes and per-platform results](corrected-binding-parity-ledger.json)

| Entry                                                                                                 | Result                                                                                                                                                                                                                                               |
| ----------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Node 24.24.0 on Apple Silicon, Ubuntu x64 glibc and Alpine x64 musl, and Safari 27.2 on Apple Silicon | Each matched all 112 observations from the pinned TypeScript checkout and npm 0.0.4. Each detected the deliberate identity mismatch, replayed an identical plan and rejected changed content under the same plan ID.                                 |
| Ordered-data Rust                                                                                     | Passed all 47 corpus cases and detected the deliberate mismatch. All 1,616 strict envelope bytes and all 3,278 authoring envelope bytes matched the reference.                                                                                       |
| Typed Rust                                                                                            | Both encoders reopened equivalent checkpoints, replayed the retained commands and re-encoded to identical bytes. Field order differed from TypeScript starting at offsets 718 (strict) and 593 (authoring), within the accepted typed Rust contract. |
| Published 0.0.2 and 0.0.3 rollback readers                                                            | All 30 reads passed across the six producers. Both independently recorded sets of Linux rollback results matched the combined ledger.                                                                                                                |

## Reproduce the comparison

Run from the repository root with the pinned tools, npm support archives and reader archives described in the [original proof](installed-binding-parity.md#repeat-the-proof-and-retain-the-evidence).

```sh
run=49167298882
revision=3b2482280f0a7bb0caeb313f438b9a85c1e60fbd
out="dist/binding-parity/$run"
pair="$out/pair"
mkdir -p "$out"
gh run download "$run" --name npm-binding-candidates --dir "$pair"
gh run download "$run" --name npm-binding-receipt-linux-x64-gnu --dir "$out/linux"
gh run download "$run" --name npm-binding-receipt-linux-x64-musl --dir "$out/linux"
NX_NO_CLOUD=true yarn nx run modeling-metamodel-rust:cargo-package-candidates --revision="$revision" --rust-bin=/opt/homebrew/opt/rust/bin
export MODELING_PARITY_PIN="$out/candidate.json"
node tools/binding-parity/pin-candidate.mjs "$revision" "$pair" "$MODELING_PARITY_PIN" "dist/crate-candidates/$revision/evidence.json"
python3 -B tools/proofs/native-consumer/archives.py --binding-pair "$pair" --pin "$MODELING_PARITY_PIN" --report "$out/native.json"
node tools/binding-candidates/consumer.mjs --pair "$pair" --lane darwin-arm64 --safari --parity tools/binding-parity/oracle.json --report "$out/darwin-arm64.json"
node tools/binding-parity/rollback.mjs dist/binding-parity/readers "$out/rollback.json" "$out/native.json" "$out/darwin-arm64.json" "$out/linux/linux-x64-gnu.json" "$out/linux/linux-x64-musl.json"
node tools/binding-parity/ledger.mjs "$out/ledger.json" "$out/native.json" "$out/rollback.json" "$out/darwin-arm64.json" "$out/linux/linux-x64-gnu.json" "$out/linux/linux-x64-musl.json"
```

The corrected ledger requires every platform, zero JavaScript differences, exact ordered-data Rust bytes, equivalent typed Rust documents and five rollback reads per producer, including typed Rust. The source and archive digests identify the evidence for owner review before #155.
