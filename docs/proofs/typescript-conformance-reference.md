# TypeScript conformance references for the Rust transition

Use the **published 0.0.4 pair** for assertions about an existing npm consumer. Use **Foundation source at `e14145ff2dcf7401e88d723ecc30573dcd223e64`** for the larger suite of behavior and rejection cases. On 12 December 2026 the JavaScript and declarations from that clean source build matched every corresponding shipped file. No source-only public behavior was found at these pins. [ADR 0005](../adr/0005-portable-rust-modeling-boundaries.md) · [Baseline epic #100](https://github.com/anarchitects/anarchitecture-modeling/issues/100) · [Reference inventory #107](https://github.com/anarchitects/anarchitecture-modeling/issues/107)

## Exact inputs

| Reference           | Identity                                                                                                                                                                                                                                                       |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Source              | [Immutable Foundation tree](https://github.com/anarchitects/anarchitecture-modeling/tree/e14145ff2dcf7401e88d723ecc30573dcd223e64). SHA-256 of `yarn.lock` is `ab1947257d2f74edf013c84433888ff7837463df3633cb7c56f2e7666068ee1c`.                              |
| Execution           | macOS ARM64, Node 24.24.0, Yarn 4.18.1, Nx 24.1.1, TypeScript 6.0.3, Vitest 5.0.5. The separate consumer used npm 11.21.3, TypeScript 6.0.3 and tslib 2.9.1.                                                                                                   |
| Published core      | [@anarchitects/modeling-core 0.0.4 tarball](https://registry.npmjs.org/@anarchitects/modeling-core/-/modeling-core-0.0.4.tgz). npm integrity `sha512-ChypeCB1glqWm03r2MtQ904++vkKTg4QuND+Ffh0YECREqiC3XbO4CiysB1Lkx4ZMXMnfYvQZNiZZ+/0tA6Y4w==`.                |
| Published metamodel | [@anarchitects/modeling-metamodel 0.0.4 tarball](https://registry.npmjs.org/@anarchitects/modeling-metamodel/-/modeling-metamodel-0.0.4.tgz). npm integrity `sha512-5v5f3pCnE/0nzA7oZKeSO1ClclxSAguuv2VOhDHcvsU3dPpmMF1bBF3HszIg52uqBiFw2LO6F0p0DvtjbP+VWg==`. |

Both release tags resolve to [`8dbebfb6902b9a642215ccd424908687e9927e92`](https://github.com/anarchitects/anarchitecture-modeling/tree/8dbebfb6902b9a642215ccd424908687e9927e92). The later reference tree has the Nx/ESLint migration and ADR work. The source metamodel manifest links core with `workspace:*`; the registry manifest requires core `0.0.4` exactly. Both published packages declare `tslib: ^2.3.0`. Archimatrix is paused on its separate 0.0.3 consumer reference. Use that pin for an Archimatrix compatibility claim. [Release notes](../consumer/release-notes.md) · [Archimatrix manifest](https://github.com/anarchitects/archimatrix/blob/bc07f26ab5742a8d93e5d331d1c1b0545ad0bd45/apps/archimate-vscode/package.json)

## Which evidence governs a fixture?

The [complete export inventory at the source pin](https://github.com/anarchitects/anarchitecture-modeling/blob/e14145ff2dcf7401e88d723ecc30573dcd223e64/docs/consumer/api.md#complete-export-inventory) names all 13 core runtime exports and 41 type exports, and all 41 metamodel runtime exports and 104 type exports. For public spelling, signatures, discriminants and import resolution, use the installed root entry and declarations. The metadata subpath is public. Tests that import internal helpers supply implementation evidence only.

| Fixture subject                                  | Observable contract at both pins                                                                                                                                                                                                                                                                                                         | Evidence for expected results                                                                                                                                                                                               |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Core structure, identities and views             | Caller-selected IDs retain their value. Local references and occurrence ownership are checked. Several view occurrences can represent one semantic element.                                                                                                                                                                              | [Extraction #3](https://github.com/anarchitects/anarchitecture-modeling/issues/3), [integrated parity #19](../integrated-parity.md), [Archimatrix #8/#9 child issues, PRs and exact migrated specs](README.md)              |
| Pack composition, validation and guarded changes | Exact pack/profile pins govern composition. Supported cross-method cases exercise constraints, diagnostics, deterministic defaults and rejection without partial application. An opaque extension can be preserved with unsupported coverage.                                                                                            | [Seven-case handoff](foundation-handoff.md), [semantic commands](semantic-commands.md), [view commands](view-commands.md)                                                                                                   |
| Strict documents and history                     | `archimatrix-document` envelope 1 contains semantic model format 2. The bounded decoder distinguishes corrupt, unsupported-format and resource-limit failures and retains caller-owned source bytes. Fresh edits check revisions. Exact retry returns its historical receipt, including after undo/reopen.                               | [Codec](document-codec.md), [session history](session-history.md), published lifecycle example                                                                                                                              |
| Semantic comparison                              | Contract `1`, scope `semantic-model`. Stable identity governs matching. Ordered values retain their order. Distinguish equivalent, different, incomplete and incompatible. Two identical invalid models can yield incomplete with zero differences.                                                                                      | [Accepted #75](https://github.com/anarchitects/anarchitecture-modeling/issues/75#issuecomment-7227653476), [comparison proofs](semantic-comparison.md), [historical published 0.0.2 case](published-conceptual-logical.md)  |
| Incremental authoring                            | Authoring has a separate `anarchitects-authoring-document` envelope 1 and retains model format 2. Only explicit policy-selected missing required scalars may be deferred. An admitted draft can remain invalid. Strict APIs retain their valid-candidate requirement. Reopening retains receipts and starts empty live undo/redo stacks. | [Architecture #83](https://github.com/anarchitects/anarchitecture-modeling/issues/83), [implementation #84](https://github.com/anarchitects/anarchitecture-modeling/issues/84), [authoring cases](incremental-authoring.md) |
| Additive profiles and external references        | Module contract `1.1` binds additive definitions to exact types/versions. Contract `1.2` accepts typed external references with supplied evidence. Distinguish malformed, unavailable, mismatched and verified. Missing evidence on reopen cannot establish verification.                                                                | [Accepted #76](https://github.com/anarchitects/anarchitecture-modeling/issues/76#issuecomment-7440807297), [additive profiles](additive-profiles.md), [external references](external-references.md)                         |
| Assertion provenance                             | Existing generated baselines and command receipts preserve bounded evidence through rename/regeneration and checkpoint reopen. Actor/source claims confer no authority.                                                                                                                                                                  | [Four built-entry cases and their limits](assertion-provenance.md), [#81](https://github.com/anarchitects/anarchitecture-modeling/issues/81)                                                                                |

For [fixture work under #108](https://github.com/anarchitects/anarchitecture-modeling/issues/108), record the reference identity and proof case with each expected result. The source suite supplies many more cases than the published examples. Byte equality supports applying a public-entry assertion to these exact modules; it does not turn an internal test helper into a public export. When the pins change, mark any case available only in the new source as **source-only** and omit its assertion on the older published runner. If the two references disagree on a shared public operation, retain both observations and refer the contract or version decision to Johan before choosing an expected result.

The observations below cover Node ESM and synthetic Foundation data. Rust, WASM, browser support, live external resolution, host persistence, unrestricted numeric/time interoperability and full method conformance need their own evidence. The two TypeScript pins present no outstanding behavioral discrepancy requiring an owner choice.

## Reproduce the observations

Run these blocks in one Bourne-compatible shell from a checkout containing the source commit. The source and registry checks use separate temporary directories. The registry check needs public npm access and can run without building the source.

```sh
set -eu
repo=$(git rev-parse --show-toplevel)
pin=e14145ff2dcf7401e88d723ecc30573dcd223e64
work=$(mktemp -d)
```

**Source.** Use a Git checkout because the existing dependency-boundary check examines tracked files. The uncached run passed build, typecheck and both test suites (24 core and 1,297 metamodel tests). Its prerequisite parity check separately replayed all 1,183 historical cases across 18 specs through the built entries. These counts overlap.

```sh
git clone --quiet --no-hardlinks --no-checkout "$repo" "$work/source"
git -C "$work/source" checkout --quiet --detach "$pin"
(
  cd "$work/source"
  echo 'ab1947257d2f74edf013c84433888ff7837463df3633cb7c56f2e7666068ee1c  yarn.lock' | shasum -a 256 -c -
  yarn install --immutable
  CI=true NX_NO_CLOUD=true yarn nx run-many -t build test typecheck \
    --projects=modeling-core,modeling-metamodel --skip-nx-cache
)
```

**Registry.** Verify the downloaded bytes before installing. The root imports, exact core dependency, blocked deep imports and future-envelope refusal passed. All five shipped examples compiled and ran under strict NodeNext and Node16 resolution on Node 24. Node16 names a compiler mode here.

```sh
mkdir -p "$work/registry" "$work/npm-home"
git -C "$repo" show "$pin:tools/consumer/runtime.mjs" > "$work/registry/runtime.mjs"
(
  cd "$work/registry"
  unset NODE_PATH NODE_OPTIONS
  export npm_config_userconfig="$work/npm-home/user.npmrc"
  export npm_config_globalconfig="$work/npm-home/global.npmrc"
  export npm_config_registry=https://registry.npmjs.org npm_config_cache="$work/npm-home/cache"
  touch "$npm_config_userconfig" "$npm_config_globalconfig"
  npm pack --ignore-scripts --silent @anarchitects/modeling-core@0.0.4 @anarchitects/modeling-metamodel@0.0.4
  shasum -a 256 -c - <<'HASHES'
cff6cef5d61d7b13722e690a367d466f5f0e0cad860989190867242d0b1ed132  anarchitects-modeling-core-0.0.4.tgz
9ce94599858bc67bb4e4a58caa865a22d78a519cfb1a893520986271b3fb0ead  anarchitects-modeling-metamodel-0.0.4.tgz
HASHES
  echo '{"private":true,"type":"module"}' > package.json
  npm install --ignore-scripts --no-audit --no-fund --save-exact \
    ./anarchitects-modeling-core-0.0.4.tgz ./anarchitects-modeling-metamodel-0.0.4.tgz tslib@2.9.1 typescript@6.0.3
  node runtime.mjs
  cp -R node_modules/@anarchitects/modeling-metamodel/docs/examples .
  for mode in NodeNext Node16; do
    node node_modules/typescript/bin/tsc --strict --skipLibCheck false --target ES2022 \
      --module "$mode" --moduleResolution "$mode" --outDir "out-$mode" examples/*.mts
    for example in "out-$mode"/*.mjs; do node "$example"; done
  done
)
```

**Compare both references.** The two file sets and their contents matched: seven JavaScript files and seven declarations for core, 43 of each for metamodel. Only local compiler build-state files are excluded. This comparison checks the full emitted module trees, including private implementation files needed by the root entries.

```sh
for name in modeling-core modeling-metamodel; do
  diff -r -x '*.tsbuildinfo' "$work/source/packages/$name/dist" \
    "$work/registry/node_modules/@anarchitects/$name/dist"
done
```
