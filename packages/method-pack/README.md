# Portable Method Packs

Each cleared method lives in `packages/method-pack/<slug>/` and owns its
definition, examples, validation cases, provenance and release history.
This directory groups independent Nx projects. The shared runtime belongs
to modeling-metamodel. A host needs only the selected artifacts and compatible
runtime. Start with the [ER walkthrough](er/README.md).

## What consumers receive

The primary artifact is `dist/portable/method-pack-<slug>-<artifactVersion>.zip`.
The deterministic ZIP uses plain UTF-8 data, stable entry order and fixed
timestamps. It contains no package manager metadata, scripts or bindings.

| File                             | Meaning                                                                                                                                                                                          |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `manifest.json`                  | Generated index with format `modeling-method-pack`, formatVersion 1, artifact ID and version, exact semantic pack pin, definition path, required and conflicting pins, example paths and license |
| `pack.json`                      | The single M3 `ModelingPackDefinition`, including declarative constraints and operator references                                                                                                |
| `examples/*.json`                | Named `DocumentSnapshot` examples selecting the exact semantic pin                                                                                                                               |
| `README.md`, `LICENSE`, `NOTICE` | Method scope, provenance, usage, limitations and applicable terms                                                                                                                                |

Version the data artifact with Nx Release. A semantic change also needs
a new pack version and updated references. Keep the metamodel contract
version, document format and archive format independent. A metadata-only
artifact update can preserve the semantic pin.

Verify the source and integrity of the archive before unpacking it. Compare
its identity and supported format with the intended selection. Supply the
reviewed definitions, exact profile selections and approved rules to the
[public metamodel](../modeling-metamodel/README.md). Check diagnostics and
complete semantic coverage before accepting a model. The manifest never
grants trust or authorizes fetching a dependency. The current native example
consumer checks self-contained packs with no sibling dependencies.

## Add a method

1. Confirm the approved scope, naming rights, source provenance and license
   for the method. The current builder supports the repository's Apache-2.0
   assets. Resolve different terms before using it. Keep private or restricted
   sources out of the archive.
2. Use a lowercase hyphenated slug. Follow the [ER project](er/project.json)
   with name `method-pack-<slug>`, the three project tags and empty target
   entries for `build`, `test`, `npm-stage` and `binding-check`. These inherit
   the shared commands, inputs, outputs and caching from [nx.json](../../nx.json).
   Register the exact project in `release.projects` for independent versions.
   The graph check rejects reverse and sibling dependencies.
3. Keep a [minimal private workspace manifest](er/package.json) for Nx
   Release at `@anarchitects/method-pack-<slug>` with initial version `0.0.0`.
   Refresh the Yarn lockfile and use `init(method-pack-<slug>)` until release.
   The builder derives the artifact coordinate from this workspace metadata.
4. Write one `pack.json`, at least one `examples/<name>.json` and a README
   covering the method, rights, limitations and runnable examples. Use
   lowercase hyphenated example names. The optional npm wrapper exposes
   each by name and aliases the first in lexical order as `./example`.
5. Supply a separate [consumer policy](er/tests/consumer.json) with the
   expected semantic pin and exact approved rule references. Keep these
   tests outside the ZIP. In [tests/cases.mjs](er/tests/cases.mjs), export
   `cases({pack, examples, policy}, previousPack, corpus)` with v1 conformance
   cases and `change(pack, examples)` to mutate a disposable fixture and
   return a new semantic version. The harness updates the fixture pins.
   Exercise acceptance, invalid models, unsupported rules, comparison and
   round-trip, including a change supported by unchanged runtime binaries.
6. Run the targets below for that project. Keep method-specific vocabulary
   and cases local. A scenario that needs a new operator belongs in a
   separate metamodel compatibility review.

## Build and verify

```sh
yarn nx run method-pack-er:build
yarn nx run method-pack-er:test
yarn nx run method-pack-er:binding-check
```

The [builder](../../tools/method-packs/archive.py) uses the Python standard
library. The cacheable test opens the portable artifact with the shared
Rust consumer. The fresh binding check additionally runs `npm-stage`,
installs local tarballs, checks byte equality with the ZIP, and runs Node-API
and Node-hosted WASM with the pinned public runtime. Only `npm-stage`
creates `dist/npm/package.json`. Its files come from the already-built ZIP.

See the [runtime proof](../../docs/proofs/method-pack-runtime.md) and
[release controls](../../docs/releases.md). Registration and local builds
do not enable publishing or imply endorsement.
