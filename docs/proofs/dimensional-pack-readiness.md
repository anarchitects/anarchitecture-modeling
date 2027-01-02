# Dimensional Method Pack readiness

## Retail extension for #372

The [coverage matrix](../../packages/method-pack/dimensional/README.md#coverage-by-semantic-version)
distinguishes released 1.0.0, the [1.1.0 grain increment](https://github.com/anarchitects/anarchitecture-modeling/pull/375)
and the 1.2.0 history proposal.
The [retail snapshot](../../packages/method-pack/dimensional/examples/retail.json)
uses existing M3 contract 1 operators. The [companion](../../packages/method-pack/dimensional/workbench.json)
selects that example explicitly. Its four views share the same two facts
and four dimensions. Neither the portable manifest nor Workbench needs a
new contract for multiple views of one example.

Run the following with the repository toolchain.

```sh
yarn nx run-many -t test binding-check --projects=method-pack-dimensional --skip-nx-cache
```

The [cases](../../packages/method-pack/dimensional/tests/cases.mjs) check
statement-only grain, order and line identifiers, direct inventory role
references and a mixed grain edit. Selecting Order date leaves Promised
delivery date independent through rename, save, reopen and semantic diff.
Try a missing grain statement, a dangling component, another fact's role
or a surrogate key. Each must fail. The disposable 1.3.0 fixture tests
definition evolution with USD and has no distribution intent.

Store display name demonstrates a Type 1 correction. Product category
demonstrates Type 2 versioning. The existing member-group operator checks
the history binding alongside dimension identity. A dedicated dimension
type makes this binding mandatory without imposing a policy on Store,
Customer or Date. Separate member types prevent using an end as a start
or a business identifier as a tracked value.

The history cases add a tracked Product label and update the binding in
one session command. The semantic diff after save and reopen contains
the new member and the changed history binding. Reordering the source
bindings and roles produces the same diff. In-place member conversion
is refused. Missing history, invalid roles, foreign lookup keys and a
second current flag in one binding fail validation. Omitting the history rule from the
host policy yields partial coverage. Data history remains a consumer
responsibility.

**Binding count limitation.** In a disposable retail copy, duplicate
`product-current` with a fresh ID. Copy Product's history binding and
select the new flag in the copy. With both bindings present, npm Metamodel
0.2.2 reports `valid complete`. The mandatory constraint requires at least
one binding and checks each independently. The retail fixture asserts one.
If consumers need to reject competing policies automatically, Modeling
Metamodel would need an opt-in limit per subject and constraint. A global
ban would change the acceptance of existing documents.

The installed Workbench proof projects both logical stars, a constellation
and the detail cards under two [host themes](../../packages/method-pack/dimensional/tests/consumer.json).
On a white background the sample colors have minimum text and outline
contrast ratios of 10.15 and 8.41 respectively, calculated from sRGB
relative luminance. Rendered contrast, navigation and label placement
remain host checks.

For rollback, retain the [0.0.2 ZIP](https://github.com/anarchitects/anarchitecture-modeling/releases/tag/method-pack-dimensional%400.0.2)
with its [original policy](https://github.com/anarchitects/anarchitecture-modeling/blob/method-pack-dimensional%400.0.2/packages/method-pack/dimensional/tests/consumer.json).
On macOS ARM64, the verified ZIP and installed npm 0.0.2 wrapper agreed
on the original definition and example. Rust assessed the original as
valid and complete. With npm metamodel 0.2.2, Node-API and Node-hosted
WASM reopened and re-encoded that checkpoint byte for byte. Each rejected
the other version's selection when given only one definition.

On the same host, the 1.2.0 proposal passed 84 cases and its disposable
variant passed 83 on each of Rust, Node-API and Node-hosted WASM. With
npm Metamodel 0.2.2 both bindings also reopened and re-encoded the two
[1.1.0 examples](https://github.com/anarchitects/anarchitecture-modeling/tree/f85d8d8b8771f586f83c6b428ea175e7a69b04f9/packages/method-pack/dimensional)
byte for byte with their own definition and policy. Selecting 1.1.0 with
only 1.2.0 available failed, as did the reverse.

## Original #273 baseline

The following sections record the initial 1.0.0 work. Use the
[tagged sources](https://github.com/anarchitects/anarchitecture-modeling/tree/method-pack-dimensional%400.0.2/packages/method-pack/dimensional)
for the original constraints and fixtures.

[Modeling #273](https://github.com/anarchitects/anarchitecture-modeling/issues/273)
supplies an independent dimensional model for Blueprint TA2. The
[pack guide](../../packages/method-pack/dimensional/README.md) walks through
one sales order line and the two roles played by the shared Date dimension.

**Development status, 29 December 2026.** The workspace artifact is private
at `method-pack-dimensional@0.0.0`. It selects `foundation-dimensional@1.0.0`,
M3 contract 1, manifest format 1. This is the first definition for review.
It has never been distributed under an earlier rule set. The
[definition](../../packages/method-pack/dimensional/pack.json) has no
application or sibling pack dependencies.

## Coverage for review

Use the [sales snapshot](../../packages/method-pack/dimensional/examples/order-line.json)
and its [YAML equivalent](../../packages/method-pack/dimensional/examples/order-line.yaml)
with the [test cases](../../packages/method-pack/dimensional/tests/cases.mjs).
The build rejects any difference between the parsed snapshots and packages
only the JSON copy.

| Requirement            | What the pack checks                                                                                                                                                                                              | What the consumer still decides                                                                                                                 |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Fact grain             | `dim:fact` requires a grain string. `dim:fact-structure` uses `foundation:member-group@1` for distinct, ordered grain fields. Missing, empty or repeated members fail.                                            | Check that the text is meaningful, the fields express the intended grain and the rows are unique.                                               |
| Measures               | The fact needs a nonempty measure group. Each `dim:measure` declares a unit and aggregation from a closed set. An unsupported aggregation fails.                                                                  | Check additivity across dimensions, compatible units and actual totals.                                                                         |
| Dimension identity     | `dim:dimension-identity` separates a nonempty ordered business identifier from a single surrogate lookup member. Missing identity and empty groups fail.                                                          | Choose key generation, physical names and history strategy. Composite surrogate keys are outside this subset.                                   |
| Role-playing dimension | Two fact roles reference distinct relationships targeting the same Date element. `foundation:member-reference-role@1` checks each role against its exact link.                                                    | Choose the intended dimension and the meaning of each date. Sharing Date within one star establishes no conformance across stars.               |
| Key references         | `foundation:endpoint-member-groups@1` pairs one role and one surrogate key on the actual endpoints. Wrong owners, dangling members and attributes used as keys fail.                                              | Ensure the selected target is the declared lookup member if the dimension owns multiple surrogates. The fixture checks this mapping separately. |
| Evolution              | Rename Customer to Client at stable ID `customer`. Compare order-line and order grain, reorder grain fields and repeat after reordering unrelated collections. Reopen the encoded checkpoint with its exact pins. | Review changes and migrations. An unavailable pin fails composition and missing rule registration gives partial coverage.                       |

### Two links with identical endpoints

Change the `shipped` member's `dim:via` from `ref-shipped` to `ref-ordered`.
Both links still join Sale to Date, and both reference the same surrogate
key. The [runtime change in #311](https://github.com/anarchitects/anarchitecture-modeling/issues/311)
lets the pack require that `shipped` belong to the source group of the link
it names. The result is `invalid complete` with
`validation.member-reference-role` at `shipped`, attributed to
`dim:reference-membership-shape`. Replacing the source member on the link
also fails. Removing a role's binding produces `validation.missing-constraint`.

Use [all four rule registrations](../../packages/method-pack/dimensional/tests/consumer.json).
Removing only the membership registration yields `unsupported partial`.
Rust metamodel 0.0.3 rejects `memberReference` as `codec.unknown-field`
and npm metamodel 0.1.2 reports `validation.unsupported-rule` with partial
coverage. Upgrade the runtime before loading this pack. Never drop the
constraint to make an older reader accept the model.

## Reproduce

From the repository root with the pinned tools, run the following. The
consumer checks need the public archives or a populated local cache.

```sh
yarn nx run-many -t test binding-check --projects=method-pack-dimensional
node tools/proofs/method-pack-contracts.mjs
node tools/release/preview.mjs /tmp/dimensional-first.json first method-pack-dimensional
```

On macOS ARM64, the original and disposable variant passed 38 and 37 cases
respectively on each of Rust, Node-API and Node-hosted WASM. The disposable
1.1.0 definition admits USD. The original rejects it. The same binaries ran
both definitions. The local wrapper preserved the ZIP payload. Two builds
produced identical ZIP bytes. The preview selected only this project at
0.0.1. Release fixtures also exercise subsequent pack-only changes.

The [standalone loader](../../tools/method-packs/native-consumer.rs) built
with [published Cargo dependencies](../../tools/method-packs/consumer/Cargo.lock)
loaded eight types from the unpacked ZIP using metamodel 0.1.0 and core
0.0.2 without Node. The normal assessment runs against workspace Rust.
An independent replay of the Rust conformance runner with those two
published crates also passed all 38 original cases. The shipped Node
example returned `valid complete` with npm metamodel 0.2.0 and core 0.1.1
and rejected the swapped date link.

The [regression runner](../../tools/proofs/method-pack-contracts.mjs)
installs that [locked npm pair](../../tools/method-packs/consumer/npm-lock.json)
outside the workspace. On each binding it passed the existing 12 dimensional,
12 endpoint, 36 comparison and 913 codec cases.

## TA2 handoff

For the method comparison, hold the reviewed logical input and PostgreSQL
target fixed. Blueprint owns the transformation mappings and reviewed
physical model, the separate Method Realization Pack for structural and
load intent, target lowering and execution evidence. Verify the intended
keys, role mappings, grain and measure values there. The [Relational
pack #302](https://github.com/anarchitects/anarchitecture-modeling/issues/302)
serves the ODS route independently.

## Independent review

The baseline is the bounded star schema in #273. See the [terminology
reference and provenance](../../packages/method-pack/dimensional/README.md#scope-and-provenance).
The definitions and examples are original. Outreach to Margy Ross is
pending. Reviewers can use the order-line example and failures above to
assess whether the grain is unambiguous, the Date roles are distinct and
the measure declarations communicate their limits. Record the reviewer,
version, scope, findings and disposition before claiming independent
validation. Certification and endorsement require separate evidence.

Before distribution review the name, provenance, reuse and licensing terms
for the exact [candidate](../method-pack-release.md). Hand off its version,
hashes, supported rules and limitations. Publication and consumer adoption
remain separate decisions.
