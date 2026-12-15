# Installed binding parity and rollback

Issue #153 records the behavior of the two npm tarballs built by PR #166 at `288d7755dd57fbdeb9d7d57020bab61ec112e9c6`. Both TypeScript references agree. The candidate passes the v1 corpus on all five lanes, but its wider observations differ from the references. Johan selected a separate corrective subissue for a new candidate pair. [Canonical artifact run](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/49158794906) · [Artifact and payload pins](../../tools/binding-parity/candidate.json) · [Machine-readable ledger](binding-parity-ledger.json)

| Lane                                                           | v1 and deliberate control                                | Wider observations                                                                                                                                    |
| -------------------------------------------------------------- | -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Source at `e14145ff` and published npm 0.0.4                   | 47 passed on each. Both rejected the wrong identity.     | Matched on all 112 observations, including the 47 baseline cases.                                                                                     |
| Installed Rust crates, Apple Silicon macOS 27.2.1              | 47 passed, control detected, identical locked reinstall. | Strict and authoring envelopes reopened. Both encodings serialized JSON fields in a different order than TypeScript.                                  |
| Installed Node-API, Node 24.24.0 on Apple Silicon              | 47 passed, control detected.                             | Of 112 observations, 103 passed, five differed directly, and four received different inputs downstream.                                               |
| Installed WASM, Safari 27.2 on macOS 27.2.1                    | 47 passed, control detected.                             | Same five direct and four downstream differences. The installed TypeScript root in Safari matched the independently generated reference observations. |
| Installed Node-API, Ubuntu glibc and Alpine musl on native x64 | Each passed all 47 cases and detected the control.       | Each matched 103 of 112 observations and reproduced the same five direct and four downstream differences as Apple Silicon Node and Safari.            |

The expected identity in the deliberate control is `"1"`. Every executed lane returned `"001"` and detected the discrepancy. The reference observations are keyed by suite, case, package, operation, input and result digest. Arrays retain order, dictionary prototypes distinguish null from ordinary objects, and a byte view records its offset and exact contents. The ledger binds each entry to its target, source commit, archive and payload digests, tool versions and harness. Passing case rows refer to their full entries in the oracle. The adapter's receipt includes observed input and result digests for every row. [Reference observations](../../tools/binding-parity/oracle.json) · [Portable v1 inputs and expected fields](../../fixtures/conformance/v1/manifest.json)

## Observable differences

| Case                                             | TypeScript references                                                        | Installed Node and Safari                                                                                            |
| ------------------------------------------------ | ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Encode an admitted incomplete draft              | Writes the imported command's `id` immediately after `kind`.                 | Writes `edits` there. The first different byte is at zero-based offset 898 of 3,278. The parsed documents are equal. |
| Prepare an authoring command without its binding | Returns a structured rejection.                                              | Throws `Error: missing manifest field binding`.                                                                      |
| Apply a change plan carrying extra fields        | Retains `kind`, `actor`, `edits` and `deletionReviews` in the recorded plan. | Applies the plan and omits those fields from the returned record and journal.                                        |
| Resolve notation for an incomplete view          | Returns a diagnostic result.                                                 | Throws `Error: missing manifest field modelId`.                                                                      |
| Validate the same occurrence notation            | Returns a diagnostic result.                                                 | Throws the same error.                                                                                               |

The four downstream rows consume the candidate’s own authoring bytes. The separately supplied reference bytes decoded successfully on both entries with an offset of three and the original caller-owned view. Safari also exercised initialization retry and memory growth. All four JavaScript environments loaded their respective bindings and exposed the expected exports. A failed runtime or install stops the workflow before that lane can count as a completed comparison.

The independently staged Cargo archives were built twice from the exact npm producer revision. The verifier compared the archived semantic sources with the native producer fingerprint and WASM build inputs, then installed the archives offline. The native strict encoding first differed from TypeScript at offset 718 of 1,616, and the authoring encoding at offset 593 of 3,278. Both were equal as parsed JSON. The JavaScript binding's strict encoding was byte-identical to both TypeScript references. The earlier #149 receipt still describes its original archives. [Native archive proof](native-crate-candidates.md)

## Rollback readers

Across Rust, all three Node platforms and Safari, 25 reads passed using freshly installed registry 0.0.2 and 0.0.3 readers. Both strict readers reopened each strict envelope and replayed the recorded command. Both returned the original byte view for each unsupported authoring envelope. The 0.0.3 authoring reader also retained the original bytes and reported an unsupported policy, including when given the TypeScript reference encoding. These fixtures exercise published readers independently of the paused Archimatrix extension. [Reader integrity pins](../../tools/binding-parity/readers.json)

## Repeat the proof and retain the evidence

Use the source checkout and independent npm 0.0.4 installation from the [TypeScript reference guide](typescript-conformance-reference.md). The registry directory must retain the two original tarballs. Obtain the locked Cargo fixture dependencies, the support tarballs and the #166 pair as described in the [native archive guide](native-crate-candidates.md) and [npm proof](npm-binding-candidates.md). Run from the repository root with Node 24.24.0, Python 3.12 or newer and Homebrew Rust/Cargo 1.100.1.

```sh
out=dist/binding-parity
pair=dist/binding-ci/49158794906/pair
revision=288d7755dd57fbdeb9d7d57020bab61ec112e9c6
git cat-file -e "$revision^{commit}" || git fetch origin refs/pull/166/head
mkdir -p "$out/readers"
gh run download 49158794906 --name npm-binding-candidates --dir "$pair"
node tools/binding-parity/references.mjs "$source_checkout" "$registry_install" "$out"
cmp tools/binding-parity/oracle.json "$out/oracle.json"
NX_NO_CLOUD=true yarn nx run modeling-metamodel-rust:cargo-package-candidates --revision="$revision" --rust-bin=/opt/homebrew/opt/rust/bin
python3 -B tools/proofs/native-consumer/archives.py --binding-pair "$pair" --report "$out/native.json"
node tools/binding-candidates/consumer.mjs --pair "$pair" --lane darwin-arm64 --safari --parity "$out/oracle.json" --record --report "$out/darwin-arm64.json"
npm pack --ignore-scripts --pack-destination "$out/readers" @anarchitects/modeling-core@0.0.2 @anarchitects/modeling-metamodel@0.0.2 @anarchitects/modeling-core@0.0.3 @anarchitects/modeling-metamodel@0.0.3
linuxdir="$out/ci-49161747817"
gh run download 49161747817 --name binding-parity-linux-x64-gnu --dir "$linuxdir"
gh run download 49161747817 --name binding-parity-linux-x64-musl --dir "$linuxdir"
node tools/binding-parity/rollback.mjs "$out/readers" "$out/rollback.json" "$out/native.json" "$out/darwin-arm64.json" "$linuxdir/linux-x64-gnu.json" "$linuxdir/linux-x64-musl.json"
node tools/binding-parity/ledger.mjs "$out/ledger.json" "$out/native.json" "$out/rollback.json" "$out/darwin-arm64.json" "$linuxdir/linux-x64-gnu.json" "$linuxdir/linux-x64-musl.json"
```

With `--record`, a completed run retains semantic differences and reports their counts. Omit the flag for a strict compatibility check that exits unsuccessfully on a difference. Both modes require the pinned archive/payload identities, full case inventory, detected control and both serialized envelopes. The [Linux workflow](../../.github/workflows/binding-parity.yml) runs the same harness on the native x64 runners. The five rollback results for each Linux target matched the ones independently recorded on its hosted runner. [Ubuntu and Alpine replay on PR #168](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/49161747817)

For #160, retain this record by its original source and digests. Stage and verify the relocated Cargo and npm artifacts, pin the new identities, regenerate the oracle against the selected references, and repeat all lanes. Reserve a new output directory for each candidate.

## Corrective subissue under #102

[Corrective subissue #167](https://github.com/anarchitects/anarchitecture-modeling/issues/167) tracks command encoding and malformed-input behavior across the Rust bindings. Use the cases in this ledger as regressions. Preserve structured diagnostics, the extra fields on recorded plans, and the TypeScript byte order for chained authoring commands. Record Johan’s contract disposition for the native typed encoder’s two byte differences. Stage a new Cargo and npm pair and repeat the reference, rollback and three native Node plus Safari checks. Retain the original #153 ledger alongside the new results. Johan reviews any intentional byte or behavior difference before compatibility or release readiness is claimed.
