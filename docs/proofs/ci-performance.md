# CI performance and recovery

[Issue #263](https://github.com/anarchitects/anarchitecture-modeling/issues/263)
reviews [#257](https://github.com/anarchitects/anarchitecture-modeling/issues/257)
through [#338](https://github.com/anarchitects/anarchitecture-modeling/pull/338)
at `8d0782a`, 31 December 2026.

The required job still exceeds the 90 s goal on PRs and main pushes.
Binding verification still exceeds 240 s. The closest comparison is the
five-host matrix immediately before #334. Across the next five PRs median
binding time fell from 720.5 to 549 s, with fewer macOS minutes and more
Linux minutes. These runs differ in workload and runner speed. They cannot
isolate the effect of any single change.

## Hosted measurements

Seconds are medians with minimum–maximum in parentheses. For each PR use
the first run on its final head and the corresponding main push. This avoids
counting title edits as extra samples. Queue is workflow creation to first
job start, elapsed is first start to last finish, and result is creation to
last finish. For CI that is the required `main` result. For bindings it
includes the entire matrix and waits between jobs. These are separate
workflows, with separate clocks. Other workflows are excluded.

| Workflow and sample                                                                                                                                                                                   |   n |     Queue |         Elapsed |          Result |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --: | --------: | --------------: | --------------: |
| Ordinary prose PRs [#185](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/49234711327), [#223](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/49571500231) |   2 |   3 (3–3) |   132 (128–136) |   135 (131–139) |
| Their main pushes                                                                                                                                                                                     |   2 | 3.5 (3–4) |  102.5 (98–107) |   106 (101–111) |
| [Packed Rust guides #256](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/50459071719)                                                                                           |   1 |         7 |             144 |             151 |
| [Preceding main, #257 baseline](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/50458469726)                                                                                     |   1 |         9 |             145 |             154 |
| [Main after #256](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/50459916306)                                                                                                   |   1 |         8 |             134 |             142 |
| [Method Pack metadata #333](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/52849674576)                                                                                         |   1 |         8 |             170 |             178 |
| [Main after #333](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/52850198358)                                                                                                   |   1 |         8 |             164 |             172 |
| PRs #328, #330–332                                                                                                                                                                                    |   4 |   7 (6–8) | 177.5 (138–191) |   185 (144–198) |
| Their main pushes                                                                                                                                                                                     |   4 | 10 (8–19) | 179.5 (149–184) |   188 (168–195) |
| PRs #334–338                                                                                                                                                                                          |   5 |  8 (6–22) |   151 (134–193) |   168 (140–201) |
| Their main pushes                                                                                                                                                                                     |   5 |  9 (4–16) |   170 (149–190) |   178 (165–194) |
| Bindings [#254](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/50455305695), [#255](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/50457563483)           |   2 | 2.5 (2–3) |   425 (411–439) | 427.5 (413–442) |
| [Bindings for #256](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/50459071718)                                                                                                 |   1 |         2 |             514 |             516 |
| Bindings #328, #330–332                                                                                                                                                                               |   4 | 2.5 (2–3) | 720.5 (625–803) | 723.5 (627–805) |
| Bindings #334–338                                                                                                                                                                                     |   5 |   2 (2–3) |   549 (499–640) |   552 (501–642) |

The original binding runs had five jobs. The later 13-job matrix added
native hosts and cache checks. #334 split out the Ubuntu rehearsal and
#338 added a four-second selection job. Only #338 in that sample used all the changes.
Its [required PR check](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/52956094213)
took 134 s, [main push](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/52957885747)
149 s and [binding proof](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/52956094220)
499 s. The [#262 local comparison](../ci.md#local-comparison-for-262)
took 48.6 s for ordinary prose and 91.8 s for both shipped Rust READMEs.
Local times exclude runner setup.

### Hosted prose check

The first two revisions of #339 provide a separate repeated check on one
documentation PR. Only one met the 120 s goal. Median queue time was 6.5 s
(6–7), job duration 112.5 s (97–128) and time to result 119 s (104–134).

| Revision  |                                                              Required job including queue |                                               Parallel binding selection including queue | Combined Linux runner minutes |
| --------- | ----------------------------------------------------------------------------------------: | ---------------------------------------------------------------------------------------: | ----------------------------: |
| `01fb940` | [104 s](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/52958867458) |  [8 s](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/52958867340) |                          1.70 |
| `53b39c3` | [134 s](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/52959214777) | [14 s](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/52959214770) |                          2.32 |

Both runs passed all 181 applicable tests and omitted the archive fixture,
snapshot, independent install, consumer upload and all eight downstream
binding jobs. Neither used macOS or Windows. Yarn restored 55,536,501 bytes
in 0.59 and 0.98 s. Nx reported no tasks, so there were no task hits or
misses. The gaps from that message to the summary were 24.6 and 69.9 s.
The [third revision](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/52959648471)
also selected zero tasks. It queued for 7 s and ran for 83 s, reaching a
result in 90 s. [Binding selection](https://github.com/anarchitects/anarchitecture-modeling/actions/runs/52959648519)
finished in 10 s including queue. Across the three revisions the median
time to result was 104 s (90–134). Two met 120 s. All three predate the
usage reset, so the variation alone cannot identify a service delay.

## Runner cost and delays

Sum job seconds by OS within each run, then divide by 60. These are active
runner minutes before billing adjustments. Totals are medians of run totals.
Required CI uses only Linux, so divide its elapsed column by 60. Median PR
usage went from 2.96 to 2.52 minutes across the five-host cohorts, and main
from 2.99 to 2.83.

| Binding runs   |             Linux |               macOS |          Windows |               Total |
| -------------- | ----------------: | ------------------: | ---------------: | ------------------: |
| #254–255       |  3.36 (3.30–3.42) |    4.84 (4.60–5.08) |                0 |    8.20 (7.90–8.50) |
| #328, #330–332 |  8.03 (7.93–8.17) | 14.28 (12.72–15.23) | 2.59 (2.35–3.35) | 24.98 (23.00–26.58) |
| #334–338       | 9.67 (9.00–10.22) | 11.07 (10.13–13.10) | 2.65 (2.35–3.40) | 23.63 (22.38–25.98) |

On all five recent runs Intel macOS finished last before assembly, 92–206 s
after the rehearsal. The Intel build took a median 235 s, Apple Silicon
assembly 232 s and Intel installed checks 87 s. The two Intel checks alone
leave little room for a four-minute proof. Preserve native coverage.
Measure compilation and clean installation on Intel before
considering a separate scheduling or capacity change.

## Cache and safety checks

- Across the ten required runs for #334–338, affected validation reported
  0/26 hits each time. The resolved selection has 21 eligible tasks and five
  deliberately fresh tasks. Both Node builds, boundary, built-proof and
  package checks run fresh. The later archive build reported 5/7 hits each
  time with remote access disabled. Its two Node producers stayed fresh.
  The #256 PR and preceding push had 0/17 hits each, with 12 eligible tasks
  and different hashes. #333 selected three pack tasks, with 0/3 hits on
  both runs. None of these counts establishes a remote transfer failure.
- Yarn restored 55,536,501 bytes per recent required run, a median 1.92 s
  (0.72–2.42) from cache hit to successful restore. See [dependency setup](../ci.md#dependency-setup)
  for Cargo, CLI and Docker costs. Remote Nx transfer time remains unknown.
- Those five PRs reported the read-only credential role and all five pushes
  reported the trusted write role. The 182 local tests covered authentication,
  fork and Dependabot fixtures, human reruns, missing credentials, PR edits,
  incomplete history and failure propagation. They also exercised publication
  denials and registry error handling. These fixtures do not establish live
  service permissions. See the [January remote comparison](nx-cache-inputs.md#remote-follow-up)
  for live evidence after the usage reset.
- The [26-task replay](nx-cache-inputs.md#recheck-after-338) recovered all
  130 files. On macOS ARM64, `node tools/proofs/nx-cargo/binding-reuse.mjs`
  took 21.7 s cold, 549 ms warm and 505 ms after removing all six output
  directories and changing the revision. All 94 hashes matched. Node and
  WASM each passed 47 cases on Node. A glue edit retained only core's package
  hit. A semantic edit rebuilt all four products. Invalid flags left no stale
  stages. Both ARM64 addons failed the other four target labels. Changing a
  byte in each staged addon failed receipt verification until restored.
- On #338, macOS ARM64, Linux x64 and Windows x64 restored four local
  compilations each with nine fresh tasks. Linux ARM64 ran all 13 fresh.
  Each rejected a foreign target. Run `52956094220` retained the separate
  rehearsal (`18325278381`) and one candidate pair (`18326636444`) for
  producer revision `9603986`. Each of the four installed lanes verified
  five rollback reads. Both required jobs reproduced both snapshot archives
  and passed the independent npm consumer. Publication and live credential
  changes were outside this check.

### After the usage reset

On 1 January 2027 the Nx Cloud runs API returned 28 affected invocations
for the UTC day. Both task batches were complete. Of 710 tasks, 57 were
remote hits, 537 eligible misses and 116 deliberately fresh. There were
no local hits in these invocations. The sample includes repeated Renovate
runs and a larger graph. Keep it separate from the #334–338 cohort.

The [main and #369 comparison](nx-cache-inputs.md#remote-follow-up) confirms
remote reuse for all eight matching eligible hashes. Main queued for 4 s
and ran for 166 s (2.77 Linux minutes). The PR queued for 15 s and ran for
164 s (2.73 Linux minutes). Yarn restored 55,542,275 bytes in 0.65 s and
2.88 s respectively. The task timestamps do not isolate Nx network transfer.

Even with replay, #369 exceeded the required-job goal by 74 s. The PR's
Nx report estimated only 1.6 s recoverable on a 49.8 s critical path.
The fresh Metamodel Node build took 39.8 s. The two jobs selected different
work, so their elapsed difference cannot measure the savings from replay.

## Recovery

1. If a necessary check is missing, [force full selection](../ci.md#selecting-checks-by-change-impact)
   and confirm the failing case runs. Restore the affected shared input for
   an invalid hit. Keep the CI and release suites unconditional.
2. For suspect outputs, use a disposable clean clone at the same SHA with
   locked tools, `NX_NO_CLOUD=true`, `NX_DISABLE_REMOTE_CACHE=true` and an
   empty local cache. Compare cold outputs with the [local replay](nx-cache-inputs.md#recheck-after-338).
   Reject mismatched digests or platforms. Follow [binding rollback](nx-cargo-verification.md#plugin-comparison-and-rollback)
   and rebuild the entire pair from one revision. Never mix candidate runs.
3. If setup or scheduling causes failures, [serialize setup](../ci.md#dependency-setup)
   or [return rehearsal to assembly](../ci.md#cargo-rehearsal-and-candidate-ordering)
   independently. Keep checksum, lock, clean consumer and rollback checks.
   Require fresh verification before accepting replacement artifacts.

## Decision and follow-up

Keep distributed execution deferred. Across the ten recent affected runs Nx
reported 39.6–63 s and 0.59–2.7 s recoverable time. Even eliminating the
latter would leave the required check over target. Use the existing
[revisit criteria](../ci-verification.md#dte-decision-retain-one-runner)
for a larger workload. No paid capacity was tested.

On 31 December 2026 Johan reviewed the missed goals and the Linux/macOS
trade-off. He chose to retain the changes and all three engineering targets
and defer further optimization until #259. The January check resolves the
remote reuse question. Keep the current inputs and trust boundaries. If
required checks remain over 90 s, Modeling maintainers should profile fresh
Node builds and standalone checks before changing cache policy or capacity.
Recheck credential-free events before expanding access.
