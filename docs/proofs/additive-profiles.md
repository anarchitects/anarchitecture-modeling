# Additive profiles for existing types

## Accepted design for #79

On 5 December 2026, Johan Vrolix, the Modeling Foundation capability owner, accepted the contract and proof criteria below. After the design merged in [#93](https://github.com/anarchitects/anarchitecture-modeling/pull/93), he approved the implementation, packed consumer proof and reader compatibility evidence during local review for [#79](https://github.com/anarchitects/anarchitecture-modeling/issues/79).

A method module defines an element, member or relationship and owns its stable type identity. A separately authored additive pack selects those existing types by exact reference. Its declarations add properties and constraint references to the selected types during composition. They do not change the stored type ID.

| Contract choice     | Meaning for a consumer                                                                                                                                                                                                                                                                                                                                                |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Identity and opt-in | Select the additive pack through an existing profile dimension with its namespaced ID, exact pack version and metamodel contract `1.1`. Existing module selections use contract `1`. Bindings belong to the immutable, versioned registry manifest. Changing a binding or declaration requires a new pack version and an explicit selection.                          |
| Binding             | The additive pack declares `additiveProfile.targets` and `additiveProfile.properties`. Each target names a selected module’s exact pack ID, version, contract, type kind and namespaced type ID. The pack’s existing `constraints` array owns any additional rules and constraints. Every target receives the same declarations. An additive pack defines zero types. |
| Dependency          | Each referenced module must be selected and explicitly required. Additive packs depend on modules. Profiles cannot target one another or form dependency cycles through a module. Base-only composition keeps its existing dependency semantics.                                                                                                                      |
| Collision           | A duplicate binding, property on the same target, or constraint identity fails composition. Existing properties, mandatory constraints, owners and relationship endpoints carry through. Composing two matching declarations confers no override precedence.                                                                                                          |
| Coverage            | Core checks local reference integrity. Metamodel checks the declared property shape, permitted values, target type and supported constraints. Opaque extension envelopes retain their existing coverage. A declared default remains a proposal and requires a separate guarded application.                                                                           |
| Compatibility       | Model format 2 and envelope 1 already persist the exact selected pack pins and instance values. A 0.0.3 reader can recover the source bytes and cannot edit under the unfamiliar contract. Existing contract-1 models need no migration. Enabling a profile that adds required content needs a consumer-reviewed transition.                                          |

## Review fixture and pass criteria

The fixture selects two independent modules in distinct declared dimensions. One defines `catalog:entry` and `catalog:role`, and the other defines `inventory:asset`. An independently authored `review:classification` pack binds the same declarations to the entry and asset. A role stays outside the binding. The fixture uses an optional local reference to a role, a required classification with permitted scalar values, and a versioned member-group constraint. The consuming profile still selects at most one pack per dimension.

- Compose from either registry and selection order. Resolve both enriched types through the normal public API. Preserve the base definitions and caller inputs. Equivalent permutations of bindings, properties and dependencies must yield identical results or diagnostics.
- Validate a model containing both enriched types and a role. Check missing classification, disallowed value, wrong reference kind/type, dangling reference and absent mandatory constraint. Prove a base mandatory constraint still applies, a relationship still permits only its original endpoint direction, and a registered opaque payload still has unsupported semantics.
- Reject missing modules, omitted dependencies, stale target versions, wrong type kinds, duplicate bindings and collisions. A pack that declares new types alongside additions must fail. Resolve the rule ID, its version and its operator using the existing rule-registration contract.
- Compile and run a consumer example against extracted candidate archives through the package roots. Exercise both an ordinary contract-1 checkpoint and an opt-in checkpoint with populated values. Check composition, validation, guarded defaults, codec reopen and semantic comparison.

## Reader evidence and release impact

A local probe against the cached npm packages `@anarchitects/modeling-core@0.0.3` and `@anarchitects/modeling-metamodel@0.0.3` used an envelope-1 checkpoint with an exact `1.1` selection and an empty registry. The reader returned `decoded` with `unsupported` classification and the original source bytes. Composition reported `incompatible-contract`. Strict command preparation reported `command.not-editable`. This checks the old reader’s contract gate. The candidate checks below also exercise populated checkpoints.

The candidate public API change is a compatible `feat(modeling-metamodel)` under the repository’s zero-major version policy. Nx Release determines any future package version. External resolution, executable rules, new relationship directions, profile inheritance and product-specific policy enforcement are outside the fixture.

## Accepted implementation evidence

Base revision `56b0387d203c288a4e0dece7e235e6cee56b26e7` includes the accepted design. The [composition tests](../../packages/modeling-metamodel/src/lib/additive-profiles.spec.ts) cover exact binding, collisions, dependencies, cycles, permutations and input preservation. The [packed consumer example](../consumer/examples/additive-profiles.mts) exercises both target modules, property diagnostics and their declaring pack, member ownership, a guarded default, draft admission, semantic comparison and checkpoint reopen.

On 5 December 2026 the uncached Nx build, test, typecheck and lint targets passed for both projects. Core reported 24 tests and metamodel reported 1,248, including 20 focused additive profile cases. The package check compiled the public example using the archived declarations and executed it against extracted ESM entries. All six publishing documentation tests passed.

| Local artifact                            | SHA-256                                                            |
| ----------------------------------------- | ------------------------------------------------------------------ |
| Core working-tree Yarn archive            | `bbc4ee207c671ce46c531acacaf71391c4fac3d7450a9b3c37b84f90beded86b` |
| Metamodel working-tree Yarn archive       | `10212db14bfeb600adeceb4cb635e7c2a897f005e1f408f8c5a7a50c62dbf41f` |
| Populated contract-1.1 fixture checkpoint | `a64cc91a85b650e32a9af0b645fe597113d89022d34de20eb924007c7a36ed18` |

The candidate reader reopened both fixture checkpoints as valid. Given the same bytes and registry, the cached npm 0.0.3 pair classified the contract-1 checkpoint as valid and the populated 1.1 checkpoint as unsupported. It preserved the latter’s complete checkpoint data and original bytes, rejected composition with `incompatible-contract`, and rejected a strict edit with `command.not-editable`.

The new runtime code is original to this repository. The provenance baseline records the metamodel source, JavaScript and declaration hashes covered by this review. An explicit internal lifecycle result type keeps its declaration stable across incremental and clean TypeScript builds. The archives retain the current development manifest versions; publication and adoption follow their existing processes.
