# Corrected binding candidate

Issue #167 corrects the five direct differences found on the #166 candidate. The original archive identities, observations and four downstream differences remain in the [#153 evidence record](installed-binding-parity.md).

## Encoder contract

For strict and authoring envelopes, the ordered-data Rust encoders and the JavaScript entries preserve reference bytes, including the field order of copied commands. The native probe in #153 invoked these ordered-data encoders through a test adapter that converted typed results back to JSON. Its reported offsets describe that conversion path.

Johan accepted deterministic encoding with equivalent recovery for the separate public typed Rust encoders. A typed checkpoint carries one value for multiple possible input field orders. The typed probe calls both public encoders, reopens each result, compares the complete checkpoint and assessment, re-encodes to identical bytes and retries the retained command. Both encodings also go through the published rollback readers. [Typed encoder proof](../../tools/binding-parity/typed-recovery.rs)

## Local review

On Apple Silicon, the pinned TypeScript checkout and npm 0.0.4 produced the same 112 observations. Node 24.24.0 and Safari 27.2 matched all 112 from locally packed bindings, including the five previously different results and the four calls that consume the authoring bytes. The local Cargo proof checked all 47 corpus cases and the deliberate identity mismatch. Its ordered strict and authoring envelopes matched the reference at all 1,616 and 3,278 bytes, respectively. Two independent builds produced identical working-tree Cargo archives. Both the fresh install and locked reinstall passed. All 20 local rollback reads passed across ordered Rust, typed Rust, Node and Safari using the published 0.0.2 and 0.0.3 readers.

The release-candidate comparison uses one npm pair assembled from the committed revision for Darwin, Linux glibc, Linux musl and WASM. The Node binding workflow tests both native Linux environments against that pair in strict mode and retains a rollback receipt for each. The same run supplies the tarballs for the Mac and Safari checks below. [Producer and consumer workflow](../../.github/workflows/node-bindings.yml)

## Reproduce the comparison

Use the producer run ID and its pull request head SHA for `run` and `revision`. Run from the repository root with the pinned tools, npm support archives and reader archives described in the [original proof](installed-binding-parity.md#repeat-the-proof-and-retain-the-evidence).

```sh
out="dist/binding-parity/$run"
pair="$out/pair"
mkdir -p "$out"
gh run download "$run" --name npm-binding-candidates --dir "$pair"
gh run download "$run" --name npm-binding-receipt-linux-x64-gnu --dir "$out/linux"
gh run download "$run" --name npm-binding-receipt-linux-x64-musl --dir "$out/linux"
NX_NO_CLOUD=true yarn nx run rust-modeling-metamodel:cargo-package-candidates --revision="$revision" --rust-bin=/opt/homebrew/opt/rust/bin
export MODELING_PARITY_PIN="$out/candidate.json"
node tools/binding-parity/pin-candidate.mjs "$revision" "$pair" "$MODELING_PARITY_PIN" "dist/crate-candidates/$revision/evidence.json"
python3 -B tools/proofs/native-consumer/archives.py --binding-pair "$pair" --pin "$MODELING_PARITY_PIN" --report "$out/native.json"
node tools/binding-candidates/consumer.mjs --pair "$pair" --lane darwin-arm64 --safari --parity tools/binding-parity/oracle.json --report "$out/darwin-arm64.json"
node tools/binding-parity/rollback.mjs dist/binding-parity/readers "$out/rollback.json" "$out/native.json" "$out/darwin-arm64.json" "$out/linux/linux-x64-gnu.json" "$out/linux/linux-x64-musl.json"
node tools/binding-parity/ledger.mjs "$out/ledger.json" "$out/native.json" "$out/rollback.json" "$out/darwin-arm64.json" "$out/linux/linux-x64-gnu.json" "$out/linux/linux-x64-musl.json"
```

The corrected ledger requires every platform, zero JavaScript differences, exact ordered-data Rust bytes, equivalent typed Rust documents and five rollback reads per producer, including typed Rust. The source and archive digests identify the evidence for owner review before #155.
