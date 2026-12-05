# Provenance of a generated catalog state

**Accepted 5 December 2026.** Johan Vrolix approved the executable proof and its scope during local review of [#81](https://github.com/anarchitects/anarchitecture-modeling/issues/81). For this fixture, retain one generated baseline per model-qualified property target and the existing plan and command receipts. Together they answer the questions below for a synthetic catalog entry whose state defaults to `draft`. This fixture needs no additional assertion schema. A consumer that needs to trace individual values inside a list or record would need to specify those questions separately.

| Traceability question                                       | Evidence in the checkpoint                                                                                                                                                                                                                                                                                                                                     |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Which claim produced the default?                           | The plan and baseline carry the supplied `ChangeSource`, `catalog-import` at revision `batch-7`. The operation’s generated `ChangeOrigin` pins pack `catalog@2` (contract 1), rule `catalog:initialize@3` and operator `foundation:defaults@1`. Repeating generation from the same input produces the same checkpoint.                                         |
| Which assertion does that evidence describe after a rename? | The baseline identifies model `catalog-model`, element `entry-1` and property `catalog:state`. Its snapshot retains the generated value. A rename command separately records the caller’s actor and source claim. Semantic comparison reports the changed name at the same element ID.                                                                         |
| May regeneration overwrite a later edit?                    | When the caller changes `draft` to `reviewed`, the proposal reports `preserve-override` and emits zero writes or baseline updates. Removing the value leaves the baseline available for comparison. Regeneration reports `plan.manual-conflict`. Removing the element also requires accounting for the dependent baseline; an unreviewed deletion is rejected. |
| Can equal revisions establish who changed the model?        | Two independent runs can produce the same model and revision with different claimed actors and source revisions. Comparison returns `equivalent` for their semantic content. Both the receipts and the baselines are outside the comparison scope.                                                                                                             |

## Storage and trust

The existing envelope 1 checkpoint serializes the semantic model (format 2), generated baselines, applied plans and command receipts. Encoding and decoding the renamed checkpoint preserves the baseline and the original rename request. A bare model omits that evidence. Reopening starts an empty live undo/redo history. Hosts that need durable traceability must retain the coordinated checkpoint and decide how long to retain prior checkpoints and source records.

Actors and sources are caller-supplied. A command claiming administrator authority still fails the revision guard. An unknown extension carrying an actor, source, timestamp and confidence survives a codec round trip with `unsupported` classification, and the strict session rejects an edit. Hosts own identity verification, timestamps, confidence policy, access control, atomic persistence and any tamper-resistant audit trail. npm build provenance concerns the origin of a distributed package artifact and provides no evidence about who made a model assertion.

## Compatibility and reproduction

The fixture uses the existing 0.0.3 public package contracts. A reader of the existing envelope can reopen this checkpoint, and existing checkpoints need no backfill. The decision requires no reader migration, dependency change or package version increment. The evidence covers one scalar property and its generated value. It makes no claim about full edit history, independently verified derivations or per-value lineage.

The [four executable cases](../../packages/modeling-metamodel/tests/assertion-provenance.spec.ts) import the built public package entries. The package suite also runs the build and packaging checks.

```sh
yarn nx run modeling-metamodel:test
```
