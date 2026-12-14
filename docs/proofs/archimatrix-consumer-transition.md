# Archimatrix consumer transition rehearsal

On 14 December 2026 the paused Archimatrix extension opened its existing product document with both the baseline and candidate TypeScript roots in a real VS Code Extension Host. After restoring the baseline, the consumer’s persistence coordinator reopened the candidate-written checkpoint, recovered both receipts and replayed the last edit without changing disk bytes. The native opt-in passed the consumer’s Node tests but failed the extension build. **Johan, as Archimatrix owner, accepted keeping both Foundation packages pinned to `0.0.3` while development is paused.** [Issue #155](https://github.com/anarchitects/anarchitecture-modeling/issues/155) · [Corrected binding candidate](corrected-binding-parity.md)

## Consumer and artifact identities

The disposable checkouts used Archimatrix `bc07f26ab5742a8d93e5d331d1c1b0545ad0bd45`. Its tooling, method package and extension all pin both Foundation packages to `0.0.3`. Baseline Yarn lock SHA-256 was `0cac4de8b531816fac7cb2f8a26e1dd3c1452af8e38bfc1a20a53b9e4204a3d6`. The two candidate checkouts changed only disposable pins and used local Yarn resolutions for the reviewed archives. Their lock SHA-256 was `53281232c8301c98dd6b9cb4ab4d00a6435c3a3b0375e383e4702903c9950057`. All installed package files matched the corresponding archive contents. The unpublished binding pair uses the same version numbers as a different public npm release. Select it by digest. [Candidate CI producer](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/49167298882) · [Candidate ledger](corrected-binding-parity-ledger.json)

| Archive SHA-256                                                               | Core                                                               | Metamodel                                                          |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------ |
| Published baseline `0.0.3`                                                    | `248ffc057b8f80a6be59f7d932ffb58501b27d776cd4c94e985b0f4ef9294d28` | `40e3765fee6aa3fd71c85d97004b3d269128b4d5f8939feb6016ea90eeac7a97` |
| Reviewed candidate `0.0.4`, source `3b2482280f0a7bb0caeb313f438b9a85c1e60fbd` | `c04129bab01c07f38ddb0fbc4cb72d003d168438c1945d798e8f668a5cc652e9` | `48be29b7eed42c8d76044d29189522dabcfe32fe93d5dd4a7d38bf0809a909a5` |

Production imports from core are `createModel`, `createModelRevision` and `createViewId`. From metamodel the consumer uses `resolveModelingPack`, `DOCUMENT_CODEC_LIMITS`, `assessDocument`, `decodeDocument`, `encodeDocument`, `inspectDocumentReversal`, `openDocumentSession` and `prepareSessionCommand`. The product binds these through the existing npm roots. Source types and test-only fixture calls are outside this runtime list.

## Standalone Node results

All lanes used Apple Silicon macOS 27.2.1, Node 24.24.0, Yarn 4.18.1, Nx 24.0.4, Vitest 5.0.5 and esbuild 0.28.1. Runs disabled Nx Cloud and task cache reuse.

| Consumer lane       | Actual consumer test and build outcomes                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Baseline roots      | All 83 extension tests and 2 method-package tests passed. Both builds and typechecks passed. The pinned Foundation smoke and 5 tooling tests passed. The production VSIX packaged successfully.                                                                                                                                                                                                                                     |
| Candidate roots     | The same 85 tests, both builds and both typechecks passed. The VSIX packaged successfully. The unmodified Foundation smoke intentionally stopped at the consumer’s hard-coded `0.0.3` check when presented with `0.0.4`. Its later assertions did not run.                                                                                                                                                                          |
| Candidate `/native` | Changed only Foundation import specifiers in a separate candidate checkout, leaving the consumer tests and build policy intact. All 85 tests passed. The method package built and typechecked. The extension build rejected the native JS inputs because its guard permits Foundation JS only under `dist/`. The dependent extension typecheck did not run. There is no verified native VSIX or Electron addon load from this lane. |

The extension packager bundles JavaScript and omits npm dependencies from the VSIX. Native adoption therefore needs an explicit addon inclusion and runtime-resolution design, inspection of the resulting archive, and a real installed-host load on each claimed target. Relaxing the input guard alone cannot establish that the addon ships or loads.

## Installed VS Code evidence

Each run installed its VSIX into a fresh extensions directory and profile. The probe activated the installed extension, checked the exact installed JS bundle, and opened baseline-generated product bytes in its registered custom editor through an untitled document. The inspector reported the expected model identity and unsupported method coverage. In the same real Extension Host, a separate test companion exercised the consumer’s actual persistence coordinator against local files and a synthetic registry. This covers coordinator edits, save, reopen and retry. The native Save As dialogs, interactive recovery choices and editing with a real method pack were outside this rehearsal. [Host probe](../../tools/proofs/archimatrix-consumer/host.mjs)

The three hosts reported VS Code 1.150.0, Electron 43.8.13, Node 24.22.3, Node-API 10 and arm64. The extension manifest admits VS Code `^1.147.0`.

| Installed phase   | Bundle SHA-256                                                     | Persistence result                                                                                                                                                                                                                    |
| ----------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Baseline          | `32880f43a3cbe9d86287f95387b79350a3c577010243c157d63480b655dc1bcb` | Saved `revision-baseline` with one receipt. File SHA-256 `58c7ddff8ff679e2f4147861b8be7da15f757aacc18c9519b85b20e801778371`.                                                                                                          |
| Candidate roots   | `b9746f8b90cc4621ef6a8e6444ea95002257ff6a26d8a528f90ac72146091823` | Reopened that exact file, replayed the old command, then saved `revision-candidate` with two receipts. File SHA-256 `ed035bf254e752bb7e54ea6967a56be32ccafa70222543276b9a2bdf9d032b16`.                                               |
| Baseline restored | Same baseline bundle                                               | Reopened the exact candidate file with identical checkpoint, revision, two receipts and empty live history. The candidate command replayed. File SHA-256 remained `ed035bf254e752bb7e54ea6967a56be32ccafa70222543276b9a2bdf9d032b16`. |

Every phase refused a future envelope, returned its original source bytes and left its on-disk SHA-256 at `e6c8a0a6653491c2032d07ff9add9cfe800dea25a1f84e3993fd4d8e6be3362e`. The baseline and candidate VSIX archive hashes for this run were `779c80b632b08046a7bbc5f978efb3d01886c147892df4bd2404d69ff291fc01` and `6dbc90785f3ccf28c80df53dbe8a3d34af083a790ae9861ab4bd248ce06744bd`. Both installed products used the TypeScript roots.

## Proposed migration and rollback when development resumes

On 14 December both public npm `latest` tags pointed to `0.0.4`. Public core SHA-256 was `cff6cef5d61d7b13722e690a367d466f5f0e0cad860989190867242d0b1ed132` and public metamodel was `9ce94599858bc67bb4e4a58caa865a22d78a519cfb1a893520986271b3fb0ead`. Those downloads have different digests from the binding pair in this proof. An intermediate upgrade to the public pair would need its own consumer validation. Recommend it only if Archimatrix needs a specific fix it contains. Otherwise, when development resumes, rehearse a direct transition from the actual pin to the published pair selected for adoption. [Core npm metadata](https://registry.npmjs.org/@anarchitects%2fmodeling-core) · [Metamodel npm metadata](https://registry.npmjs.org/@anarchitects%2fmodeling-metamodel)

1. When development resumes and a reviewed binding pair has been published, propose the two exact package versions together in Archimatrix. Update its intentional version guard there. Start with the existing roots, retain the prior VSIX and lockfile, and run the same consumer tests and installed-host sequence on copies of representative documents.
2. Treat native opt-in as a separate consumer change. Require the exact addon in the installed VSIX, a verified load through its public export on each supported desktop, and the same save/reopen/rollback evidence.
3. Stop on changed archive identity, unresolved import, package/build guard failure, absent addon, altered document bytes, changed revision or receipt, duplicate replay, editable unsupported content, or a host that cannot be verified. Preserve both document copies. Roll back by restoring the previous VSIX, pins and lockfile and verifying the saved candidate checkpoint from a copy before further edits. If that check fails, retain the original and candidate files for explicit recovery.
4. A new consumer revision, archive digest (including a rebuild after #160), host version or packaging route calls for a fresh run of the affected lanes. Johan decides whether the evidence is sufficient for adoption.

## Repeat the rehearsal

Use an authorized local clone of the private consumer, Yarn’s populated cache for its immutable lock, the retained baseline archives and the [reviewed npm candidate pair](corrected-binding-parity.md#reproduce-the-comparison). Keep temporary checkouts, VSIXs, documents and full logs outside Modeling. From Modeling’s root on a local disk:

```sh
proof_tools="$PWD/tools/proofs/archimatrix-consumer"
work=$(mktemp -d)
pair="$PWD/dist/binding-parity/49167298882/pair"
python3 -B "$proof_tools/prepare.py" baseline ../archimatrix dist/binding-parity/readers "$work/baseline"
python3 -B "$proof_tools/prepare.py" candidate ../archimatrix "$pair" "$work/candidate"
python3 -B "$proof_tools/prepare.py" native ../archimatrix "$pair" "$work/native"
export NX_DAEMON=false NX_NO_CLOUD=true NX_ISOLATE_PLUGINS=false
export ARCHIMATRIX_VSCODE_CLI='/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code'
mkdir "$work/transfer"
for lane in baseline candidate; do
  (cd "$work/$lane" &&
    yarn nx run-many -t test,build,typecheck -p archimate-vscode,archimate-metamodel-3_2 --skip-nx-cache &&
    yarn nx run archimate-vscode:package --skip-nx-cache &&
    node "$proof_tools/run-host.mjs" "$lane" "$work/transfer") || break
done
(cd "$work/baseline" && node "$proof_tools/run-host.mjs" rollback "$work/transfer")
```

Run `yarn nx run workspace-tools:test --skip-nx-cache` in the baseline. In the candidate checkout run `yarn nx run workspace-tools:foundation-smoke --skip-nx-cache` to reproduce the pin guard. In the native checkout repeat the same six test/build/typecheck targets to reproduce the native bundle guard. Keep these expected failures visible in the evidence.
