# Milestone 02 resource qualification

December 4, 2026. Scope is RAM, CPU, timing, cleanup and capacity on the verified 44,389-file local release. Package inventory SHA-256 `7b6fc27f3f59facf3aea69d082ba864b7da5f1532a1e5814201ee29e06f5a911`. Both frontend providers use the same Node 24.23.0 native backend and synthetic disposable PostgreSQL 16.12 fixtures. The resource fixture does not use the existing Redis service, whose resources were observed read-only. No production KDF or memory policy changed. [Acceptance matrix](ACCEPTANCE_MATRIX.md) · [Execution procedure](OPERATIONAL_ACCEPTANCE.md#resource-and-device-qualification)

## Windows host at inspection

| Measurement | Observation |
| --- | --- |
| Hardware and OS | Intel Core i5-11400H, 12 logical processors, Windows 11 Home Single Language build 26300, Edge 158.0.4370.45. |
| System RAM | 7,955 MiB usable, approximately 6,551 MiB in use, 1,404 MiB available. |
| CPU | 21% host load from the initial Windows processor sample. This is a point observation. |
| Existing Edge | Five processes, 90.5 MiB combined working set and 262.0 MiB private commit. Shared pages can appear in more than one process working set. |
| Existing Node.js | One process, 20.2 MiB working set and 35.2 MiB private commit. |
| Existing PostgreSQL | Seven processes, 10.7 MiB combined working set and 20.8 MiB private commit. |
| Existing Redis | One process, 1.3 MiB working set and 21.7 MiB private commit. |
| Other processes | ChatGPT had a combined working set of 912.2 MiB. Windows memory compression used 777 MiB and the security service used about 198 MiB. No matching leftover disposable browser, Node or PostgreSQL fixture was found. |

No application or service was stopped. Unused browser tabs and windows are the available manual option. Keep the active Codex chat, local PostgreSQL and Redis, ZeroKey services and Windows security processes running. The working-set amounts above describe a single host sample and do not predict how much closing a window will reclaim.

A subsequent two-second sample measured no CPU consumption at the reported precision for the existing Edge, Node, PostgreSQL and Redis processes. Available memory was 1,376 MiB after the isolated checks exited. No matching disposable test process remained. This confirms fixture process exit. It gives no proof that application heap usage returns to its baseline under sustained operations.

## Verified package backend capacity

The native login and recovery verifiers used Argon2id v19, 65,536 KiB, three passes and one lane. The test used normal endpoints on loopback with synthetic accounts and a two-worker limit. [Redacted workload receipt](../../../runtime/milestone-02-resource-capacity-7c23cd1da3de42678991d4cdffe069ce/auth-http-load.json)

| Admitted wave | Result | Wall time | Node CPU | Peak Node RSS | Event-loop p99 | Worker queue |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| One recovery | 1/1, zero failures | 1,005 ms | 969 ms | 330.8 MiB | 44.0 ms | Peak 1 active, 0 queued |
| Mixed logins and recovery | 5/5, zero failures, rate limits or busy responses | 2,042 ms | 3,375 ms | 414.8 MiB | 35.4 ms | Peak 2 active, 3 queued, p50 wait 519 ms, max 1,126 ms |

The first mixed wave reached 698.8 MiB free. Admission stopped before ten requests. The observed 2.4 completions per second describes that one short wave.

When 2,086 MiB was available at entry, a second capacity run reached the configured worker queue guard instead of the host memory floor. [Capacity receipt with more headroom](../../../runtime/milestone-02-resource-capacity-headroom-9f50d5eee2dc43c299a6ad0e01eda8/auth-http-load.json)

| Admitted requests | Completed / intentional busy | Wall ms | Node CPU ms | Peak Node RSS | Minimum available | Peak workers / queue |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 1 / 0 | 824 | 828 | 330.9 MiB | 1,267.8 MiB | 1 / 0 |
| 5 | 5 / 0 | 1,854 | 3,343 | 412.5 MiB | 1,165.9 MiB | 2 / 3 |
| 10 | 10 / 0 | 2,912 | 5,875 | 420.4 MiB | 1,138.4 MiB | 2 / 8 |
| 25 | 18 / 7 | 6,254 | 11,782 | 365.3 MiB | 1,164.3 MiB | 2 / 16 |

No requests failed unexpectedly or hit the account limiter. The 25-request wave returned seven intentional `SECRET_HASH_BUSY` responses. It reached a peak queue of 16, with a median wait of 2,266 ms and maximum observed wait of 4,931 ms. It observed one recovery worker at most and Node event-loop p99 of 35.3 ms. The maximum wave latency for a completed recovery was 6,252 ms. The run stopped after the first saturated wave, so 50 and 100 were not sent. A larger host can establish sustained throughput and latency at admitted concurrency, while the same worker policy can still refuse bursts. The observed bottleneck was the bounded worker queue. Increasing its size would retain more requests and increase wait. No runtime queue or KDF tuning was justified.

## App workflow measurements

The first instrumented OpenPGP run started with 1,105 MiB available at entry. After packaged HTTP checks and fresh Edge startup, the first workflow admission observed **674 MiB** against **700 MiB required**. Zero repeats were admitted in that attempt. [OpenPGP admission receipt](../../../runtime/milestone-02-resource-openpgp-1aa536488d6644dd90a271905462120/controlled-performance.json)

After RAM became available, a pilot reproduced two harness limits. Opening the kit reader while signup remained open brought OpenPGP below the floor at 630 MiB. The Noble pilot then waited for two successful unlocks in the same account. The second tab had already returned a credential-category error before running any derivation. This matched the verified package's per-account Web Lock. I closed the identified synthetic test tab so the fixture could clean up. The corrected harness opens the reader after closing app contexts and expects one admitted and one rejected unlock, followed by a successful sequential retry. Neither adjustment changes the application or its guards. [OpenPGP pilot](../../../runtime/milestone-02-final-openpgp-resource-f586b70fa34c4fe3985a0208290b40/controlled-performance.json) · [Noble pilot](../../../runtime/milestone-02-final-noble-resource-5ac316fd641447bb9ad1a242528606/controlled-performance.json)

The adjusted runs each completed **two app lifecycles and 40 measured phases** with zero sampling errors. OpenPGP started with 2,035 MiB available. Noble started with 2,072 MiB after OpenPGP and its disposable cluster exited. Same-account two-tab attempts had 1,082 MiB available for OpenPGP and 1,174 MiB for Noble, above the 828 MiB guard. Both runs admitted one unlock, rejected the other before deriving, and passed the sequential retry. [OpenPGP app receipt](../../../runtime/milestone-02-serial-openpgp-app-resources-dfd665a5db9a432d90a097e733a06a/controlled-performance.json) · [Noble app receipt](../../../runtime/milestone-02-serial-noble-app-resources-bae9afd6fb364f25b5056d05b8b3/controlled-performance.json)

With two independent synthetic accounts in separate Edge contexts, both packaged providers completed **2/2** concurrent unlocks. Noble took **9,287 ms** with 932 MiB available before dispatch and 769 MiB minimum during the pair. OpenPGP took **1,135 ms** with 1,003 MiB before dispatch and 847 MiB minimum. The 828 MiB gate applied before both submits. Final read-only diagnostics found zero remaining disposable process matches and 2,036 MiB available. [Noble two-account receipt](../../../runtime/milestone-02-independent-unlock-noble-119c158335e64b839d61a8aa0126/independent-unlock-capacity.json) · [OpenPGP two-account receipt](../../../runtime/milestone-02-independent-unlock-openpgp-a81d7ead57bf4ae6863ca8ad401b/independent-unlock-capacity.json)

### Matched application measurements

Per cell, values are **median wall ms / peak browser working-set MiB / peak browser private-commit MiB / median observed browser CPU ms**. Parentheses give the sample count. Registration measures final submit through the lock screen, with kit creation and verification measured separately. MFA entry and OTP rollover waits are excluded from login and MFA medians. KDF upgrade measures the Settings submission and authenticated app confirmation. The independent offline validation also checks the persisted vault root after upgrade. Item save includes API persistence and render. Browser CPU includes observed Chromium processes. Full before/after and per-phase Node CPU, event-loop, process memory and queue readings are in the linked receipts. The package's Noble rollback is the release comparison requested here. The separate exact worker test isolates KDF behavior from frontend release differences.

| Workflow | Noble JS | OpenPGP WASM |
| --- | --- | --- |
| Registration | 16,398 / 1,223.5 / 992.1 / 35,705 (2) | 3,255 / 1,618.4 / 1,051.0 / 7,686 (2) |
| Login to MFA | 4,218 / 1,219.5 / 961.1 / 8,827 (2) | 1,639 / 1,314.2 / 944.0 / 2,667 (2) |
| MFA and vault activation | 8,713 / 1,232.6 / 950.5 / 21,493 (2) | 1,345 / 1,334.9 / 962.1 / 3,100 (2) |
| Lock-screen unlock | 8,164 / 1,317.8 / 1,026.8 / 18,045 (5) | 903 / 1,619.8 / 1,052.1 / 2,805 (5) |
| Account recovery | 28,795 / 1,458.1 / 1,128.2 / 71,838 (2) | 6,135 / 1,325.2 / 959.9 / 14,283 (2) |
| KDF upgrade | 22,626 / 1,276.4 / 982.1 / 43,600 (2) | 2,976 / 1,281.1 / 908.2 / 5,961 (2) |
| Recovery Kit create | 15,572 / 1,478.8 / 965.1 / 51,235 (1) | 895 / 1,479.4 / 967.7 / 15,324 (1) |
| Recovery Kit verify | 16,220 / 1,391.4 / 945.5 / 31,900 (1) | 761 / 1,563.7 / 1,007.8 / 2,792 (1) |
| Offline reader, same Noble code in both builds | 7,530 / 999.5 / 919.4 / 13,632 (1) | 7,963 / 1,006.4 / 860.2 / 14,360 (1) |
| Encrypted backup export | 2,906 / 1,287.1 / 916.9 / 5,732 (1) | 729 / 1,275.8 / 894.9 / 1,860 (1) |
| Encrypted backup restore | 3,144 / 1,084.5 / 938.1 / 7,386 (1) | 634 / 1,354.8 / 981.7 / 2,180 (1) |
| Vault item encrypt and save | 495 / 1,346.4 / 1,001.8 / 1,284 (2) | 507 / 1,499.4 / 1,051.2 / 1,536 (2) |
| Vault item open and decrypt | 75 / 1,251.8 / 952.3 / 193 (5) | 84 / 1,381.3 / 1,000.4 / 405 (5) |
| Lock | 34 / 1,289.1 / 994.4 / 152 (2) | 42 / 1,407.2 / 1,031.0 / 195 (2) |
| Logout | 792 / 1,317.7 / 966.2 / 1,952 (4) | 787 / 1,408.9 / 1,032.5 / 2,061 (4) |

Across all measured phases, Noble versus OpenPGP had peak browser working set **1,478.8 / 1,619.8 MiB**, peak private commit **1,128.2 / 1,052.1 MiB**, and median phase-mean working set **1,093.5 / 1,294.7 MiB**. Browser observed CPU across measured phases was **654.0 / 143.1 CPU seconds**. CPU summed by observations includes background activity and different phase durations. Node API and fixture CPU was **23.64 / 20.96 CPU seconds**, peak Node RSS **334.6 / 359.6 MiB**, peak Node private commit **383.3 / 497.8 MiB**, and maximum per-phase Node event-loop p99 **59 / 84 ms**. The two app profiles reached at most two server hash workers and recorded no queued jobs at completion. The minimum sampled host availability was **681 / 730 MiB**. Every guarded dispatch started above its floor. Short-lived dips during admitted work do not make a subsequent request eligible until the guard sees enough headroom again.

OpenPGP reduced KDF-heavy latency and CPU. Browser RAM moved in both directions across metrics, so this run supports no total-RAM saving claim. Web Crypto item encryption, decryption and lock showed small absolute differences within this small set. Accounting for warm state, browser process churn and activity elsewhere on the host needs longer matched runs.

The instrumented fixture captures each admitted workflow separately with before, after, peak and mean process memory, browser and Node CPU, server worker queue and Node event-loop delay. Its distinct phases cover registration, sign-in, MFA, lock-screen unlock, vault item save/decrypt, account recovery, Settings KDF upgrade, encrypted kit create/verify/offline open, encrypted archive export and restore, lock, logout and the settled state after a closed browser context. Archive restoration uses the second synthetic account. Two-tab unlock checks the 828 MiB guard immediately before dispatch. The runner retains partial observations if later work is deferred. A phase stopped before dispatch supplies no latency or memory numbers.

Previous matched Edge/PostgreSQL workflow timings provide historical context from their own builds and conditions. [Earlier timings and receipts](ARGON2_COMPATIBILITY_REFINEMENT.md#measured-application-workflows)

| Workflow | Noble | OpenPGP |
| --- | ---: | ---: |
| Sign-in and MFA to unlocked vault, active time | 16.31 s | 3.58 s |
| Lock-screen unlock | 8.12 s | 0.97 s |
| Account recovery | 28.87 s | 4.97 s |
| KDF upgrade and committed-root verification | 22.93 s | 3.26 s |
| Recovery Kit creation | 10.76 s | 1.00 s |
| Recovery Kit saved-copy verification | 7.27 s | 0.77 s |

WASM linear memory is separate from browser working set and private commit. At the pinned OpenPGP worker, initial linear memory is 1,040 64-KiB pages (65 MiB) and its configured maximum is 1,042 pages (65.125 MiB). The Noble worker uses JavaScript allocations. The earlier matched mixed-profile primitive recorded approximately 65.06 MiB of OpenPGP linear memory. The current release retains the identical WASM binaries. This bound and the primitive trace cannot be used as desktop browser RAM totals.

An initial exact-worker-only OpenPGP probe stopped at 633 MiB before dispatch. A later matched pair ran the packaged worker from each entry, one at a time in a fresh Edge 158.0.4370.45 profile, with the same synthetic input, 33-byte recovery associated data, v19, `m=65536`, `t=3`, `p=1` and 32 output bytes. Both matched the independent native result on three admitted derivations. [Initial admission receipt](../../../runtime/milestone-02-exact-openpgp-worker-resources-fd2fb5c920e847d195b5bcb0ed25dc.json) · [OpenPGP worker](../../../runtime/milestone-02-current-worker-openpgp-4ae90d8808f6471b917d03d41375d8.json) · [Noble worker](../../../runtime/milestone-02-current-worker-noble-bac8f7a6a13549879c84d7ba77f5b5.json)

| Exact packaged worker observation | Noble JS | OpenPGP WASM |
| --- | ---: | ---: |
| Derivation median | 10,137 ms | 638 ms |
| Observed browser CPU median per derivation | 10,112 ms | 1,563 ms |
| Browser peak working set sampled during derivations | 1,000.6 MiB | 1,022.5 MiB |
| Browser peak private commit sampled during derivations | 595.6 MiB | 602.9 MiB |
| Working set before worker / 1.5 s after termination | 855.9 / 385.2 MiB | 847.8 / 942.1 MiB |
| Private commit before worker / 1.5 s after termination | 489.1 / 340.3 MiB | 481.5 / 524.1 MiB |
| Lowest host availability observed during derivations | 353 MiB | 882 MiB |

Each derivation was admitted above 700 MiB. Noble’s host availability fell below that floor during its last admitted derivation, with a concurrent decline from 13 to 7 observed browser processes. No additional derivation followed. Windows paging, process churn and unequal sample counts limit browser RAM attribution. The data show a clear CPU and latency difference for this input. They do not establish a browser RAM saving or a leak. Browser working-set sums include shared pages, and CPU is accumulated for observed Chromium processes, including background browser activity. An unobserved process can make the CPU estimate incomplete.

## Cleanup and reproducibility

The lightweight admission regression passed queue bounding, one active derivation, cancellation, worker termination/restart, stale output wiping and fail-closed integrity checks. It uses a synthetic worker transport. The exact packaged worker probe observed the real worker after termination. Windows process sampling was independently checked on a known local test process. In the app runs the peak working set decreased from repeat one to two for both providers. Post-logout and closed-context private commit measured across four settled samples ranged **754.5–780.3 MiB for Noble** and **712.0–760.3 MiB for OpenPGP**. Browser startup background processes and retained runtime allocations remain in those totals. Two repeats showed no monotonic peak growth. A long-lived same-context memory leak or sustained resource limit remains unqualified.

### Working-set peak attribution

The earlier **1,619.8 MiB OpenPGP** peak was already present at the snapshot **before** the first vault unlock. The measurement fell to **1,448.3 MiB** by the end of that unlock as the sampled process tree fell from **18 to 14** processes. Private commit moved from **1,052.1 to 976.7 MiB**. The Noble **1,478.8 MiB** overall peak occurred in its **Recovery Kit creation** phase and began at 1,415.8 MiB with 17 processes. The two maxima thus describe different workload phases and process mixes. They cannot isolate an allocation made by either KDF.

The closest retained first-vault-unlock snapshots were 1,217.3 → 1,254.5 MiB for Noble with 8 → 8 sampled processes, and 1,619.8 → 1,448.3 MiB for OpenPGP with 18 → 14. On the second repeat both providers began the first unlock with nine processes. Noble went from 1,079.8 to 1,057.1 MiB and OpenPGP from 1,290.4 to 1,307.7 MiB. The prior measurements show pre-existing process-mix and residency differences and do not establish progressive leakage. A summed Windows working set may count the same shared resident pages in several processes. Private commit is a separate measure and does not identify JS or WASM alone. The exact worker probe measured about 65.06 MiB of OpenPGP WASM linear memory.

The new same-context fixture measures the incremental browser baseline, process roles, page heap/DOM counters, dedicated worker targets and the result of disposing the app context. It updates a single note in each cycle so new rows do not confound the series. The isolated process-role sampler was checked against a known test process. No runtime memory tuning has been justified by the retained samples. [Noble lifecycle receipt](../../../runtime/milestone-02-serial-noble-app-resources-bae9afd6fb364f25b5056d05b8b3/controlled-performance.json) · [OpenPGP lifecycle receipt](../../../runtime/milestone-02-serial-openpgp-app-resources-dfd665a5db9a432d90a097e733a06a/controlled-performance.json)

### Guarded sustained backend check

The 180-second target used the verified 44,389-file release, Node 24.23.0, native 64 MiB Argon2id and a disposable PostgreSQL 16 database. Four synthetic accounts entered the first wave with **805.1 MiB** available. Both login requests and both recovery-unlock requests succeeded. The host reached **699.1 MiB available** during that wave. The existing **700 MiB** guard prevented another dispatch. There were **zero** queue refusals, rate limits, worker failures or unexpected HTTP errors. This is one partial wave, and the older completed burst remains separate evidence.

| Metric | First admitted wave |
| --- | ---: |
| Login response range | 1,914.1–2,890.9 ms |
| Recovery-unlock response range | 1,774.2–2,722.1 ms |
| Maximum observed queue wait | 872.3 ms |
| Peak observed queue / workers / recovery workers | 2 / 2 / 1 |
| Node CPU across the request window | 5,532 ms |
| API and fixture process RSS, pre-wave / peak / after 15 s idle | 234.9 / 317.2 / 183.9 MiB |
| Event-loop delay p99, short window | 117.8 ms |
| Host CPU utilization across the sample interval | 71.6% |

After the fixture exited Windows reported **974 MiB** available out of 7,955 MiB, with no matching test descendants. A later check after allowing time to free memory showed **796 MiB** available and 16 Brave processes. That leaves **96 MiB** above the dispatch floor before starting the isolated browser, PostgreSQL and sampler. The same-context browser soak was deferred on this host. The partial backend run gives idle memory recovery evidence. Sustained capacity and same-context memory stability remain open. [Partial sustained receipt](../../../runtime/milestone-02-soak-auth-e0a75dfdbf11407e996f5ff450569889/auth-http-sustained.json)

Both exact packaged workers also passed forced cancellation after dispatch of the same synthetic 64 MiB recovery input. Each terminated worker produced zero stale replies. The replacement worker matched the native reference on its first derivation. Available host memory after cancellation was 1,218 MiB for OpenPGP and 1,168 MiB for Noble. These browser integration checks exercised real worker instances. The separate transport fixture covers application-side queue cancellation and buffer wiping. [OpenPGP forced cancellation](../../../runtime/milestone-02-worker-cancel-openpgp-6e93a9fea42e4e4aa39d4351f2e51.json) · [Noble forced cancellation](../../../runtime/milestone-02-worker-cancel-noble-abaf0178446446b6ad818bb6cab2.json)

Start each provider after the previous fixture exits. On this laptop, close unused browser windows and other heavy user applications manually, then recheck free memory. The full application fixture requires 700 MiB available after browser startup and at measured admission points, and 828 MiB before two-tab unlock. Aim for about 2 GiB available **before** starting so browser, database, measurement probe and crypto allocations have headroom. For the remaining high-concurrency and sustained tests, use an idle Windows host with 16 GiB or more and the same verified Node 24, Edge and PostgreSQL versions. Run the exact candidate/rollback commands in the [operator procedure](OPERATIONAL_ACCEPTANCE.md#resource-and-device-qualification). Extend capacity only through admitted waves. Leave both thresholds and all work factors unchanged.
