# Typed external references and supplied evidence

On 5 December 2026, Johan Vrolix, the Modeling Foundation capability owner, accepted the wire contract, supplied-evidence validation rules and proof criteria below during local design review for [#80](https://github.com/anarchitects/anarchitecture-modeling/issues/80). Later that day, Johan accepted the runtime implementation and its packed-consumer and older-reader evidence during local review.

A catalog item can point to asset `A-17` in an independently governed inventory. Saving that identity is useful offline. Claiming that the asset exists at the expected revision requires a matching observation supplied by the host. [ADR 0002](../adr/0002-extensible-meta-metamodel-and-governance-metadata.md) assigns those two responsibilities separately.

## What goes in the model

A method module with an exact pack version and metamodel contract `1.2` may mark a top-level property on an element, member or relationship with `externalReference: { version: '1' }`. Its value definition must be the closed record schema below. A metamodel helper should construct the declaration so pack authors need only specify the property ID and requiredness. Composition rejects a marker under another contract, a different field schema, a nested declaration or an external-reference default. Version 1 covers one target per property. Relationship endpoints, member owners, containers and ordinary reference-valued properties retain their local identity and integrity rules. This contract works with an ordinary module independently of additive profiles.

The instance uses the existing core `{ kind: 'record', fields: … }` representation. Each entry below is a tagged string scalar, for example `"ref:id": { "kind": "scalar", "value": "A-17" }`. Only the marked declaration gives this record external-reference semantics. A lookalike in an ordinary property or extension remains ordinary data.

| Field           | Example                           | Meaning and check                                                                                                              |
| --------------- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `ref:encoding`  | `foundation:external-reference/1` | Required literal discriminator.                                                                                                |
| `ref:authority` | `catalog:inventory`               | Required namespaced authority using the existing pack identifier grammar.                                                      |
| `ref:id`        | `A-17`                            | Required opaque, case-sensitive stable identifier scoped to that authority.                                                    |
| `ref:kind`      | `inventory:asset`                 | Optional namespaced external kind.                                                                                             |
| `ref:type`      | `inventory:pump`                  | Optional namespaced external type.                                                                                             |
| `ref:revision`  | `rev-7`                           | Optional immutable target revision, compared literally. The host supplies the exact revision identifier used by the authority. |
| `ref:source`    | `import:inventory`                | Optional namespaced source of the assertion, retained as descriptive context.                                                  |

All supplied strings must be nonempty and contain no control characters or leading/trailing whitespace. The ID and revision receive no trimming, case folding, URL resolution, range expansion or lookup of a latest version. A missing required field, extra field, wrong tag or malformed identifier fails the declared envelope check. In particular, a persisted `verified` field is outside the schema. Presence of an optional property is separate from verification: when present, every declared external reference requires verification for complete semantic coverage.

## What the host supplies to validation

Add an optional `externalEvidence` input to metamodel validation and document context. A version-1 context carries an explicit `asOf` instant, authority policies and observations. It is caller-owned validation input and has no checkpoint encoding. Each policy maps one reference authority to one trusted issuer and a maximum age. Instants and ages are nonnegative safe integers in milliseconds since the Unix epoch and milliseconds respectively.

An observation identifies the requested `(authority, id)`, its issuer, its observation instant, and one outcome. A `found` observation includes the returned authority and ID and any known kind, type and exact revision. An `offline`, `inaccessible` or `not-found` observation carries no target. The host authenticates the issuer and selects observations it is willing and authorized to disclose before constructing this input. The validator compares the explicit data. It does not read a clock, perform I/O or execute a policy callback.

For each present reference, validate its envelope first. Then look up its authority policy and its observation by the exact requested pair and policy issuer. A usable observation satisfies `observedAt <= asOf` and `asOf - observedAt <= maxAge`, including both boundaries. Reject ambiguous matching policies or observations as unavailable even if their contents agree. An untrusted issuer cannot supply a match. Missing or malformed context, unsupported context version, missing policy, future or stale observation and an unavailable outcome each leave verification incomplete. If a fresh trusted target differs from the requested identity or any supplied expectation, report a mismatch. A missing expected target field leaves the result unavailable unless another field already proves a mismatch. The same inputs, including reordered policies and observations, must produce the same result and diagnostics.

| Reference result               | Required behavior for an otherwise valid document                                                                                                                                            |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Malformed                      | Report an invalid reference envelope at the field or property path and an invalid model validation result. The generic core record can still be structurally representable.                  |
| Unavailable                    | The reference envelope is structurally valid. Report the reason, partial semantics and unsupported status. The document can be recovered offline and strict edits require complete coverage. |
| Mismatched                     | The reference envelope is structurally valid. Report the conflicting field and invalid semantics.                                                                                            |
| Verified under supplied policy | Record the matched observation for the property in the validation result. Other validation failures or unsupported extensions retain their own coverage.                                     |

Expose per-reference results on the metamodel validation result, with entity, property path, declaring pack and outcome. Use an optional collection for compatibility with callers that construct results. Preserve evidence boundaries through assessment, codec reopen, command preparation and draft admission. Reopen reassesses against the newly supplied context. Imported claims and prior results cannot fill that context, grant edit permissions or authorize fetching. The host owns authentication, access control, retrieval, staleness policy and reconciliation after a mismatch.

## Compatibility and proof before implementation acceptance

The accepted design scopes the public feature to `modeling-metamodel`. It adds optional declarations and inputs while preserving the existing core value union, relationship types, checkpoint envelope 1 and model format 2. A consumer adopts the property by selecting a new version of its module with the exact `1.2` contract pin. Upgrading a required property on populated models needs a reviewed migration supplying real identities. Downgrading the pin or rewriting a foreign local reference would lose meaning. Nx Release determines any future package increment under the [release policy](../releases.md).

On 5 December 2026 a synthetic populated checkpoint was read by the installed npm 0.0.3 core/metamodel pair and the local build of merged revision `7e4a1ea`. Both decoded the full checkpoint, returned its original bytes, classified it as unsupported, diagnosed `incompatible-contract` and rejected a strict edit with `command.not-editable`. The checkpoint SHA-256 was `329815161ce22a49f4fdcb504f16862c5e37238c8d088c1b2acc5e1e82a19063`. This probe establishes the older-reader behavior for the accepted encoding. Johan accepted the following checks for the candidate.

- Put a valid local reference and a declared external reference on the same synthetic item. Mutate the local target to dangling and foreign IDs. Check that endpoints refuse external records. Exercise malformed envelopes, an ordinary lookalike record and a registered opaque extension carrying an imported verification claim.
- Exercise all four reference outcomes, independently change each returned identity/kind/type/revision field, and cover missing, untrusted, duplicate, offline, inaccessible and stale evidence. Test both freshness boundaries, reordered input and repeat validation without mutation.
- Compile an independent consumer against exact candidate archive declarations and run it using the extracted package roots. Compare a contract-1 checkpoint, a populated contract-1.2 checkpoint and a reopen with the evidence removed. Check round-trip bytes/data as appropriate, guarded editing, exact pack pins, and the inability of a permissive draft policy or an imported claim to convert missing verification into semantic success. Record archive hashes and repeat the old-reader probe on the candidate output.

## Accepted implementation evidence

The implementation is based on `04e7a06fa360c18b55f552ea3c4b28bdbeafded8` (PR #95). The [focused tests](../../packages/modeling-metamodel/src/lib/external-references.spec.ts) exercise declarations, all three entity kinds, local endpoint integrity, malformed fields, target mismatches, authority and freshness boundaries, ambiguous observations, input permutations and missing coverage. The [packed consumer example](../consumer/examples/external-references.mts) checks the public declarations, codec, strict commands, draft admission, semantic comparison and imported claims.

On 5 December 2026 both packages passed uncached Nx build, lint, typecheck and test. Core passed 24 tests and metamodel passed 1,297, including 49 focused reference tests. The package check compiled the consumer example against extracted declarations and ran it against the archived ESM entries. The six publishing documentation tests passed.

| Local artifact                      | SHA-256                                                            |
| ----------------------------------- | ------------------------------------------------------------------ |
| Core working-tree Yarn archive      | `bbc4ee207c671ce46c531acacaf71391c4fac3d7450a9b3c37b84f90beded86b` |
| Metamodel working-tree Yarn archive | `c264d89787caac030b31079ef3d1b974bc04b4e16461002c2d63847125046522` |
| Contract-1 checkpoint               | `1d888368e42d62538d2c7dc2455e6a4da25a720434b0be8f0469e7ac31ce753e` |
| Populated contract-1.2 checkpoint   | `2b1b00801680eb7bad4966ed9ee92091254156c89bc5ec827fd13314ddc97ed0` |

The [older-reader check](../../tools/consumer/check-external-reference-reader.mjs) ran against the installed npm 0.0.3 pair and a clean build of the pre-feature base using the same candidate bytes. All 49 JavaScript module hashes in the clean build matched its provenance baseline. Both accepted the contract-1 checkpoint. Both recovered the full populated 1.2 checkpoint and its original bytes, classified it as unsupported, diagnosed `profile.incompatible-contract` and rejected the guarded edit with `command.not-editable`.

To repeat the reader check on Node 24, place the public example beside an independent consumer's extracted candidate packages. Pass the example path and a second consumer directory containing the older installed packages.

```sh
node tools/consumer/check-external-reference-reader.mjs /path/to/candidate/external-references.mts /path/to/older-consumer
```

With matching evidence the candidate reopened the 1.2 checkpoint as valid. Without evidence it reopened as unsupported and re-encoded to identical bytes. A trusted observation with a different revision rejected the proposed edit. Host authentication, retrieval and authorization remain outside the fixture. The archive hashes identify the local development packages used for implementation acceptance. Release preparation produces separately versioned archives with bundled consumer documentation.
