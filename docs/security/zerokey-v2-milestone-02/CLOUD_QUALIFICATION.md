# M02 cloud qualification

The existing [private ZeroKey repository](https://github.com/shahchirag0721/ZeroKey) has a verified `main` at `32210c83c1984d0e8f7368180bde81f1217827f1`. The qualification branch has no remote commit. Source review resolved four heuristic findings as false positives. The updated scanner confirmed a separate genuine historical credential exposure. Synchronization is still blocked by credential reconciliation and the outgoing scan. [Finding dispositions and next actions](GIT_SECRET_REMEDIATION.md)

On 7 December 2026, the owner account's GitHub billing UI showed the 120 included core-hours and 15 GB-month storage allowance, no December Codespaces usage data, and a zero-dollar Codespaces budget with Usage blocked. Recheck before starting the first run. The Git gate still prevents activation. [Billing evidence](GIT_SECRET_REMEDIATION.md#codespaces-billing-verified-in-github)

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
bash scripts/cloud/run-m02.sh stage
```

The Node archives are pinned to official SHA-256 values. The Linux build uses the checked-in WASM artifact and verifies its digest through the compiled readback fixture. The stage command prints the package directory and inventory digest. Pass that exact pair to `run-m02.sh`. Each command starts a fresh disposable PostgreSQL cluster and emits its own receipt. Keep the Windows and Linux inventory identifiers separate. The stage command defaults to the first-patch locks. To build the second patch or a historical Noble variant, materialize the variant, copy its manifests and lockfiles into a disposable checkout, install those locks, then pass its name to `bash scripts/cloud/run-m02.sh stage <variant>`. The stage command verifies the exact lockfile and manifest hashes before packaging. [Release lineage and lock materialization](cloud-release-lineage.md)

```bash
bash scripts/cloud/run-m02.sh smoke "$STAGE" "$INVENTORY_SHA256" rust
bash scripts/cloud/run-m02.sh browser "$STAGE" "$INVENTORY_SHA256" rust chromium
bash scripts/cloud/run-m02.sh browser "$STAGE" "$INVENTORY_SHA256" esm chromium
bash scripts/cloud/run-m02.sh browser "$STAGE" "$INVENTORY_SHA256" rust firefox
bash scripts/cloud/run-m02.sh recovery-kit "$STAGE" "$INVENTORY_SHA256" rust chromium
bash scripts/cloud/run-m02.sh backup "$STAGE" "$INVENTORY_SHA256" rust chromium
```

Chromium requires the host’s browser sandbox to work. On a sandbox startup error, use an authorized supported Linux runner and preserve the failed receipt. Combined launch needs 2,151 MiB effective available memory. The fixtures retain their 700 MiB runtime and 828 MiB concurrent-dispatch guards. PostgreSQL and Redis use disposable loopback listeners. Run performance comparisons on an authorized host with enough effective memory and use only comparable measurements for browser process telemetry. [Operational acceptance and exact Windows tracks](OPERATIONAL_ACCEPTANCE.md)

## GitHub Actions and evidence synchronization

The manual workflow has read-only repository permissions, one batch per run, fixed timeouts, and three-day retention on allowlisted browser receipts. GitHub requires the workflow file on the default branch before `workflow_dispatch` can start it. The current synchronization scope preserves `main`, so use the Codespaces commands until the workflow can be enabled through a separately reviewed default-branch change. [GitHub manual dispatch requirements](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow)

Record the tested commit, package inventory, browser version and allowed JSON receipts. Keep runtime trees, browser profiles, database files, TLS keys and raw logs out of Git. Review and scan the exact diff before committing cloud fixes. On Windows, fetch the branch and inspect its diff in a separate checkout before integrating reviewed changes. Leave the existing dirty checkout intact.

Native sanitizer coverage needs a separately pinned nightly toolchain and Linux x86-64, LLVM and `cargo-fuzz`. The stable Rust batch resolves dependencies and runs Shared Core and Platform tests. Native sanitizer receipts, exact Windows browser runs, actual Safari and physical device testing, signing, protected restoration, and independent review each have their own acceptance gate. [Native tooling](https://rust-fuzz.github.io/book/cargo-fuzz/setup.html) · [Acceptance matrix](ACCEPTANCE_MATRIX.md)
