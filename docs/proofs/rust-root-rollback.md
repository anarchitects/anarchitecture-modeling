# Restoring the published TypeScript pair after the Rust root cutover

Johan accepted this rehearsal for the #224 candidate under #222. The candidate archives carry the unpublished version `0.0.5`. CI built them from `aa704abfd54db38d649e815ae00259cf85a43990`. The squash merge `df1f39502003e89d0a82d41bfbe60b950a11433a` has the same source tree. [CI producer and Linux receipts](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/49577947480) · [Retirement decision](../adr/0005-portable-rust-modeling-boundaries.md#owner-disposition)

| Candidate npm archive              | SHA-256                                                            |
| ---------------------------------- | ------------------------------------------------------------------ |
| `@anarchitects/modeling-core`      | `c5547ab6f31cdaaba43ce7dbfd76aa9ca2b8e4f53c4ae00d8311467d5e83ba6d` |
| `@anarchitects/modeling-metamodel` | `bede3a9035aafbc9b6ab692be4ce5c5e0134d9f12f0fa44f5c43c4d2e5a3438c` |

An external npm consumer installed the integrity-pinned published `0.0.4` pair, saved its manifest and lockfile, then exercised the Rust-backed archives. On Apple Silicon, Node 24.24.0 and Safari 27.2 each passed all 112 parity observations and wrote both checkpoints below. The rehearsal restored the saved manifest and lockfile, ran `npm ci --offline --ignore-scripts` and opened the saved files in a fresh Node process using the published package roots. The lockfile retained SHA-256 `b380e7da47d8111e49b234935bde05d761531466fd7a80aaea4de52b85672c74`. The registry archive integrity values are pinned in the [conformance manifest](../../fixtures/conformance/v1/manifest.json).

| Candidate checkpoint   | SHA-256                                                            | Recovered with 0.0.4                                                                                                                                                                                               |
| ---------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Strict, 1,616 bytes    | `cb5043296be42886cee0a8fbace5b16a34240046139c030c6f2f02d33aac2165` | Revision `next`, one `rename` receipt, retry returned `replayed`.                                                                                                                                                  |
| Authoring, 3,278 bytes | `c13d183ab5962323605e71289bad77b7f3c05c2870dad4e9dfcc48b22dea1191` | Strict decode returned `unsupported-format` and retained the source view. Authoring decode recovered the incomplete document at revision `next`. Retry returned `authoring-replayed` for the one `import` receipt. |

Both readers preserved the original bytes at a nonzero offset. Each supported decode started with empty live undo/redo history, and re-encoding after the retry produced the original bytes. The Ubuntu glibc and Alpine musl x64 receipts from #224 identify the same archive pair and contain identical checkpoint bytes. Those hosted runs exercised the older `0.0.2` and `0.0.3` readers. The updated Linux binding workflow also runs the `0.0.4` lockfile restore on each host.

To repeat, use the producer's candidate and pin artifacts, fetch the two published reader tarballs and the pinned consumer support archives, then run the installed-consumer proof on a supported host. Supply `--rust-roots --rollback-readers <reader-directory>`, the pair's `--pair`, its `MODELING_PARITY_PIN`, the host's `--lane`, and `--parity tools/binding-parity/oracle.json`. Use `--safari` on macOS to include the browser writer. The receipt records the saved lockfile digest and each recovered checkpoint. [Executable Linux workflow](../../.github/workflows/node-bindings.yml) · [Consumer upgrade and rollback](../consumer/migration.md#upgrading-from-the-typescript-roots)

## Reference used by the binding proofs

The Rust-root proof generates its calls from an independent installation of the published `0.0.4` pair. Its receipt records both registry integrity pins under `fixtureReference`. The candidate executes the calls. Safari loads the same published modules under a separate import-map scope so that the reference metamodel resolves the reference core. The published installation stays available while the consumer upgrades and while Safari runs. Restoring the saved lockfile still exercises the consumer's own installation.

The standalone Node and Safari checks also use the published pair by default. They use the prefetched reader and support tarballs when all three are present, or install the exact versions from the public npm registry in a temporary directory. They verify the package identities and lockfile integrity before using the reference. The installed CI rehearsal uses only the supplied tarballs. Historical opt-in archive replays continue to use their packaged TypeScript roots, and the explicit source comparison selects the checkout pinned in the conformance manifest.

The hosted jobs in [PR #225's binding run](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/49582272448) passed the restored-lockfile check on Ubuntu glibc and Alpine musl.

For the local #222 review, the same #225 tarballs passed 112 observations each on Apple Silicon Node 24.24.0 and Safari 27.2. The check ran in a directory containing the package declarations and no workspace semantic JavaScript or TypeScript implementation. Both hosts produced the same strict and authoring bytes as the hosted #225 receipts. All nine public examples passed on the Node root, explicit native and Safari paths.

## Source retirement

The capability packages now retain declarations and regression specs in `src/`. Their private workspace builds run the specs against the Rust Node addon. The manual release preview takes its exact npm archives from the multi-platform binding producer, and its independent consumer installs those same bytes. The published `0.0.4` pair remains the reference and rollback reader. [Release procedure](../releases.md)

The local retirement check rebuilt both packages from empty output directories. All 24 core and 1,297 metamodel tests passed, including the 1,183 portable cases replayed through the built entries. All 50 declarations matched their recorded hashes. The independent consumer exercised both private snapshots and the combined archive format, including runtime imports, strict declaration checking and an offline reinstall.

For an archive comparison, the local packer used [the #225 producer's payloads and source metadata](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/49582272448). Every unpacked file matched. The locally packed pair passed the nine public examples on the Node root, explicit native entry and Safari. On Linux x64 under emulation, Node 24.24.0 and npm 11.19.1 reproduced both original producer tarballs byte for byte. Fresh native Linux installation evidence for the source removal comes from its PR workflow.
