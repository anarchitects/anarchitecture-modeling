# Modeling Workbench · Rust authoring

A host can ask which capabilities an edit needs, preview a guarded transaction
and check a canonical response against the original request. The same code
works with different caller-supplied Method Packs. This is the native,
unreleased part of [#312](https://github.com/anarchitects/anarchitecture-modeling/issues/312)
and [#314](https://github.com/anarchitects/anarchitecture-modeling/issues/314).
The crate is private in this workspace. The default Cargo packages and
published npm and crates.io surfaces are unchanged.

## Who owns each step

| Layer                                                | Responsibility                                                                                                                                                      |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Core](../../modeling-core/rust/README.md)           | Typed model, member, relationship and view identities, values, geometry and structural integrity                                                                    |
| [Metamodel](../../modeling-metamodel/rust/README.md) | Exact pack composition, validation, notation resolution, deletion evidence, guarded semantic and view edits, session history, undo, redo and receipt replay         |
| Workbench                                            | Bind an interaction to a checked snapshot, derive guards from a selection, inspect semantic and view capabilities together, coordinate preview and reconciliation   |
| Host                                                 | Choose trusted runtime, definitions and policy, render the interaction, authorize writes, check the current revision, persist atomically and return canonical state |

## Host flow

1. Supply a trusted model ID and a `ComposedProfile` from the Method Pack Runtime
   or `compose_modeling_profile`. Supply the corresponding `SessionContext`,
   history limits and supported interaction capabilities. Keep this selection
   fixed for a request and its retries. Do not derive trust from submitted data.
2. Call `Workbench::open` with the host's current `DocumentSession`. The
   Workbench checks the selected definitions, strict assessment and live history.
   It borrows that session. For a persisted checkpoint, use Metamodel's
   `open_document_session` to restore receipts with fresh live stacks.
3. Build a `SessionIntent` with existing guarded edits. Use `rename` for a
   selected element or member and `place` for final occurrence bounds.
   Relationships use declared properties for labels. Selection, hover, pan and
   drag previews stay in the host. A durable view edit advances the shared
   revision while retaining semantic identities.
4. Use `inspect` to get required capabilities and deletion impacts by operation
   index, including those of a reversal. Supply explicit reviews and resolving
   edits. Availability describes host support only. To check a connection, use
   `prepare` with the exact relationship and any required constraint bindings.
   This runs the same endpoint, member and key rules as other transactions.
5. Retain the exact command from `command`, including its stable ID and
   revisions. Handle Workbench refusals and Metamodel's `Rejected` diagnostics.
   A `Prepared` candidate is a preview. The authoritative host must independently
   recheck the actor, revision, trusted pins, policy and validity before saving.
6. On success call `reconcile` with the submitted command and the host's canonical
   session. It checks for the exact command receipt and keeps any later edits.
   A `Replayed` receipt proves prior execution. Never save a second copy.
   On rejection keep the accepted session. On a lost response resubmit the same
   command or fetch canonical state. On stale revision, missing receipt or
   conflict, refresh and review before preparing a new command.

The caller supplies the canonical response and its freshness. The Workbench
cannot authenticate a response or order opaque revisions. It performs no
I/O, persistence, offline merge or automatic rebase. This increment supports
strict sessions. Metamodel's separate draft admission API remains available
to its callers. [#313](https://github.com/anarchitects/anarchitecture-modeling/issues/313)
owns presentation projections. [#315](https://github.com/anarchitects/anarchitecture-modeling/issues/315)
owns the versioned binding surface and independent host proof.

## Run the native example

From the repository root, follow the [workspace setup](../../../README.md#development)
and run the [synthetic host tests](tests/authoring.rs).

```sh
yarn nx run modeling-workbench-rust:test
```

The [fixture](tests/support/mod.rs) supplies conceptual and logical definitions.
The logical profile adds a mandatory key and paired member endpoints. Both use
the same Rust API. Tests simulate the host returning a session in memory.
They do not establish browser parity, product adoption or connected authority.
