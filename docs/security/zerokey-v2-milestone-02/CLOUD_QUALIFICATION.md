# M02 cloud qualification

**Local lock update, 24 December.** Cloud testing remains paused. The historical `codespaces-fix` examples apply to the earlier lock pair. For the [new local checkout](PREFERENCES_RUNTIME.md#dependency-findings), run `node docs/security/zerokey-v2-milestone-02/cloud-release-lineage.locks.mjs check-current local-m02-e4eb345-79a550a` to verify the actual files. Only after separate authorization and synchronization, the corresponding stage command is `bash scripts/cloud/run-m02.sh stage local-m02-e4eb345-79a550a`. Bare stage still checks historical inputs. New packages require new receipts.

The initial cloud baseline was `0a3c40ede7835958ac6b6f177a6c9056fdef2e78`. The reviewed clean-checkout repair was published as `ed7fd4820c652b1767b2d24ae3fb9b2842b064f9` on `m02/cloud-qualification`. The runner repair was published as `273e634` and the native workspace as `453bd86`. **Cloud testing is paused.** Commands below are reference material for a separately resumed session. **M02 remains ACTIVE / HOLD.** [Published qualification branch](https://github.com/shahchirag0721/ZeroKey/tree/m02/cloud-qualification) · [Clean-checkout repair](CODESPACES_CLEAN_CHECKOUT.md)

## Existing Codespaces evidence

The operator reported 43,854 verified files for inventory SHA-256 `dd3b499d5b11e3b6201f1337d0353f5a0c9874be15276e1724a58d118f748942`. The exact remote receipts were unavailable in the isolated local checkout.

| Workload | Evidence and provenance |
| --- | --- |
| Package | Strict frontend and backend dependency installs, both Prisma client generations, secure candidate and ESM rollback builds, both SBOMs and package integrity completed. |
| Packaged HTTP and Firefox | PostgreSQL HTTP smoke, Firefox candidate Rust/WASM lifecycle and Firefox ESM rollback lifecycle passed with the temporary TCP-only PostgreSQL startup change. Preserve these as patched-harness results. |
| Other functional and API batches | Offline encrypted Recovery Kit, encrypted backup with separate-account restore, and seven API regression batches completed. Exact harness state for each needs the original receipt. |
| Auth capacity | Waves 1, 5, 10 and 25 completed. At 25, 18 requests completed and 7 received bounded busy responses. |
| Sustained auth | 244 of 244 requests completed in 180.59 seconds. Zero failures and zero busy responses. |
| Heavy browser attempts | A temporary Playwright allowlist edit let the heavy modes reach dispatch. The Firefox 180-second soak had 13,219 MiB before launch, zero cycles, zero samples and `complete: false`. Its prior exit status 0 provides no acceptance evidence. Sandboxed Chromium stopped before application navigation. |

## Testing framework repair

The [December 23 local review](MILESTONE_REVIEW.md) adds fixture result validation beyond the published runner. Future staged results identify the harness commit, modified state, selected release variant, workload and SHA-256 of the measured file. The wrapper checks those fields against the invocation, inventory, actual file and applicable engine, duration and workload observations. A child pass from modified or unknown source cannot qualify the clean revision. Preserve older and patched receipts unchanged with their provenance. The new code has only local synthetic and syntax evidence.

- PostgreSQL bound its TCP listener to loopback but still attempted to create the default Unix socket lock in `/var/run/postgresql`. The fixture now disables Unix sockets explicitly and attests loopback TCP, role, port, data directory and empty socket directories. Windows preserves detached `pg_ctl` output handles. The disposable Windows PostgreSQL 16 transport test verified correct SCRAM authentication, rejection of an incorrect password and clean shutdown.
- The launcher and child share one workload registry. A completed browser soak requires six same-document cycles, the requested elapsed duration and actual host, browser and page samples. Performance verifies two repeats, resource samples and the same-account unlock guard. Independent-account capacity verifies both unlocks and can run on Firefox because those assertions use no CDP. Unsupported measurements and resource admission failures exit 2. Other failures exit 1. Fixture diagnostics use redacted JSON in private scratch directories.
- Playwright Chromium attaches browser and page CDP sessions with the sandbox enabled. Firefox cannot supply the required CDP process, heap and DOM measurements through Playwright. Linux supplies per-process RSS through `/proc`, with discovered and sampled process counts. Summed RSS can double-count shared pages. It is separate from CDP heap and DOM counters, WASM linear memory and Windows private committed memory. Keep Windows private-commit comparisons on a matched Windows host. [Playwright CDP support](https://playwright.dev/docs/api/class-browsercontext#browser-context-new-cdp-session)
- The cloud runner accepts absolute or checkout-relative stage paths and checks the resolved directory, regular inventory file and pinned SHA-256 before the disposable launcher verifies all staged files. A successful exit also requires a matching qualification receipt.

Local verification on December 8 passed all 14 focused tests on Node 24.23.0, including actual Windows PostgreSQL 16 transport and authentication, the blocked Firefox launcher subprocess, symlink containment, browser fixture cleanup and memory-admission coverage. Bash and JavaScript syntax checks passed. The heavy suites were not run on the Windows host, which showed 721 MiB available before local verification.

On 7 December 2026 the owner's GitHub account showed an allowance of 120 core-hours and 15 GB-month of storage and a zero-dollar Codespaces budget with Usage blocked. Check remaining usage before starting or resuming an instance. [Billing evidence](GIT_SECRET_REMEDIATION.md#codespaces-billing-verified-in-github)

## Open an included Codespace after synchronization

1. Check [personal billing and usage](https://github.com/settings/billing) for current included compute and storage, the payer, and a stop control that prevents paid overage. GitHub returned no usage data to the saved Git credential. The published personal Free allowance is 120 core-hours and 15 GB-month storage. GitHub counts four core-hours per hour on a four-core machine, and stopped Codespaces continue to use storage. [GitHub allowance](https://docs.github.com/en/billing/reference/product-usage-included) · [Managing included usage](https://docs.github.com/en/codespaces/troubleshooting/troubleshooting-included-usage)
2. After the branch is available, select `m02/cloud-qualification` in the repository, then **Code → Codespaces → New with options**. Select `.devcontainer/devcontainer.json` and **4 cores, 16 GB RAM, 32 GB storage** (`standardLinux32gb`). The owner’s authenticated machines API listed this option. Choose Southeast Asia if offered and set a 10-minute idle timeout in [Codespaces settings](https://github.com/settings/codespaces). Keep every forwarded port private. [Codespaces CLI reference](https://docs.github.com/en/codespaces/developing-in-a-codespace/using-github-codespaces-with-github-cli)
3. Use one Codespace and run the following batches serially. Stop it when testing pauses. When the reviewed receipts are preserved, delete the disposable Codespace from [Manage Codespaces](https://github.com/codespaces) to stop storage usage.

```bash
bash scripts/cloud/setup-m02.sh
bash scripts/cloud/run-m02.sh install
bash scripts/cloud/run-m02.sh api
bash scripts/cloud/run-m02.sh redis
bash scripts/cloud/run-m02.sh rust
bash scripts/cloud/setup-m02.sh browser
bash scripts/cloud/run-m02.sh stage codespaces-fix
```

The Node archives are pinned to official SHA-256 values. The install step validates peers and generates both Prisma clients from source. The stage defaults to `codespaces-fix`, verifies both build routing configs and the checked-in WASM artifact, and emits strict lockfile CycloneDX SBOMs with development dependencies included. It prints the Linux package directory and inventory digest. Supply that exact pair to each PostgreSQL fixture. Keep the Windows and Linux inventories separate. [Release lineage and lock materialization](cloud-release-lineage.md)

```bash
bash scripts/cloud/run-m02.sh smoke "$STAGE" "$INVENTORY_SHA256" rust
bash scripts/cloud/run-m02.sh browser "$STAGE" "$INVENTORY_SHA256" rust chromium
bash scripts/cloud/run-m02.sh browser "$STAGE" "$INVENTORY_SHA256" esm chromium
bash scripts/cloud/run-m02.sh browser "$STAGE" "$INVENTORY_SHA256" rust firefox
bash scripts/cloud/run-m02.sh recovery-kit "$STAGE" "$INVENTORY_SHA256" rust chromium
bash scripts/cloud/run-m02.sh backup "$STAGE" "$INVENTORY_SHA256" rust chromium
```

Chromium requires the host’s browser sandbox to work. On a sandbox startup error, use an authorized supported Linux runner and preserve the failed receipt. Combined launch needs 2,151 MiB effective available memory. The fixtures retain their 700 MiB runtime and 828 MiB concurrent-dispatch guards. PostgreSQL and Redis use disposable loopback listeners. Run performance comparisons on an authorized host with enough effective memory and use only comparable measurements for browser process telemetry. [Operational acceptance and exact Windows tracks](OPERATIONAL_ACCEPTANCE.md)

## Outstanding heavy workloads

Codespaces reported enabled unprivileged namespaces, but creating one returned `Operation not permitted` and standalone Chromium reported `No usable sandbox!`. Run the Chromium workloads on a supported Linux VM using the commands below. Run one job at a time. Repeat only a previously blocked workload once its host prerequisite is available.

```bash
bash scripts/cloud/setup-m02.sh browser
bash scripts/cloud/run-m02.sh chromium-preflight
# After preflight passes, prepare a clean release on this host if needed.
bash scripts/cloud/run-m02.sh install
bash scripts/cloud/run-m02.sh stage codespaces-fix
# Set STAGE and INVENTORY_SHA256 to the directory and independently recorded digest for this build.
bash scripts/cloud/run-m02.sh browser "$STAGE" "$INVENTORY_SHA256" rust chromium
bash scripts/cloud/run-m02.sh browser "$STAGE" "$INVENTORY_SHA256" esm chromium
bash scripts/cloud/run-m02.sh browser-performance "$STAGE" "$INVENTORY_SHA256" rust chromium
bash scripts/cloud/run-m02.sh browser-memory-soak "$STAGE" "$INVENTORY_SHA256" rust chromium 180
bash scripts/cloud/run-m02.sh browser-unlock-capacity "$STAGE" "$INVENTORY_SHA256" rust chromium
```

Independent unlock capacity can also be exercised on Codespaces by choosing `firefox` in the last command. Keep it labeled with that browser engine. Native Chromium preflight is still required for Chromium lifecycle and resource qualification.

For the focused regression checks on Linux, with the pinned Node 24 binaries on `PATH` and PostgreSQL 16 installed:

```bash
export PATH="$PWD/runtime/m02-cloud-tools/node-v24.23.0-linux-x64/bin:$PATH"
ZEROKEY_TEST_PG_BIN="$(pg_config --bindir)" node --test --test-concurrency=1 \
  backend/tests/browser-qualification-contract.test.cjs backend/tests/postgresql-fixture-transport.test.cjs \
  scripts/cloud/m02-release-stage.test.mjs scripts/qualification-memory.test.cjs scripts/chromium-fixture.test.mjs
```

### Native Rust qualification

The [native parser workspace](../../../crypto/fuzz/README.md) covers Recovery Kit framing, Personal Vault readback and Organization wire decoding. See its Codespaces setup and bounded fixed replay. Stable Windows replay passed. Native sanitizer qualification remains pending genuine Linux execution evidence for all three targets. M02 remains **ACTIVE / HOLD**.

## GitHub Actions and evidence synchronization

GitHub-hosted `ubuntu-24.04` uses a VM with 2 vCPU, 8 GB RAM and 14 GB SSD for private repositories. The listed Free included Actions compute credit is $12 monthly. Check the actual remaining Actions balance, storage, disk space and billing stop control before starting. The available memory and sandbox must still pass the fixture preflight. The manual workflow has read-only repository permissions, one batch per run, fixed timeouts and three-day retention on allowlisted receipts. GitHub requires the workflow on the default branch before it can be dispatched. With `main` outside this authorization, use an approved standalone VM if the workflow is unavailable. [GitHub-hosted runners](https://docs.github.com/en/actions/reference/runners/github-hosted-runners) · [Included usage](https://docs.github.com/en/billing/reference/product-usage-included) · [Manual dispatch](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow)

Record the tested commit, package inventory, browser version and allowed JSON receipts. Keep runtime trees, browser profiles, database files, TLS keys and raw logs out of Git. Review and scan the exact diff before committing cloud fixes. On Windows, fetch the branch and inspect its diff in a separate checkout before integrating reviewed changes. Leave the existing dirty checkout intact.

Exact Windows browser runs, actual Safari and physical-device testing, release signing, protected owner restoration and independent review remain separate acceptance gates. [Acceptance matrix](ACCEPTANCE_MATRIX.md)
