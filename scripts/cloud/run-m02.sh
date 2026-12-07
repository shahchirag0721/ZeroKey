#!/usr/bin/env bash
set -euo pipefail
umask 077
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.."
[[ $(uname -s) == Linux && $(uname -m) == x86_64 && $(id -u) != 0 ]] || {
  echo 'Use an isolated Linux x86-64 host as a non-root user.' >&2; exit 2;
}
tools="$PWD/runtime/m02-cloud-tools"
export PATH="$tools/node-v24.23.0-linux-x64/bin:$PATH"
node22="$tools/node-v22.18.0-linux-x64/bin/node"
[[ $(node --version) == v24.23.0 && $("$node22" --version) == v22.18.0 ]] || {
  echo 'Run bash scripts/cloud/setup-m02.sh first.' >&2; exit 2;
}
if [[ -n ${DATABASE_URL:-}${REDIS_URL:-}${PGHOST:-}${PGSERVICE:-}${PGPORT:-}${PGDATABASE:-}${PGPASSWORD:-} ]]; then
  echo 'Start from a fixture shell without application database or Redis settings.' >&2; exit 2
fi
shopt -s nullglob
for envfile in .env .env.* backend/.env backend/.env.* frontend/.env frontend/.env.*; do
  case "$envfile" in
    *.example|*.sample|*.template) continue ;;
  esac
  [[ ! -e $envfile && ! -L $envfile ]] || { echo "Use a clean checkout without $envfile." >&2; exit 2; }
done

mode=${1:-}
case "$mode" in
  install)
    NODE_ENV=development npm --prefix frontend ci --include=dev --strict-peer-deps --legacy-peer-deps=false --no-audit --no-fund
    (
      export PATH="$(dirname "$node22"):$PATH"
      NODE_ENV=development npm --prefix backend ci --include=dev --strict-peer-deps --legacy-peer-deps=false --no-audit --no-fund
      npm --prefix backend run prisma:generate
      npm --prefix backend run prisma:generate:postgresql
    )
    ;;
  api)
    for fixture in totp-login recovery-e2e api-tenant api-personal-vault api-account-services emergency-flow share-lifecycle; do
      "$node22" backend/scripts/run-disposable-sqlite.js "$fixture"
    done
    ;;
  rust)
    export CARGO_BUILD_JOBS=2
    if [[ -x $tools/cargo/bin/rustup ]]; then
      export CARGO_HOME="$tools/cargo" RUSTUP_HOME="$tools/rustup"
      export PATH="$CARGO_HOME/bin:$PATH"
    elif ! command -v rustup >/dev/null; then
      installer="$tools/downloads/rustup-init"
      release=https://static.rust-lang.org/rustup/archive/1.28.2/x86_64-unknown-linux-gnu/rustup-init
      curl --fail --silent --show-error --proto '=https' --max-time 60 "$release" -o "$installer"
      curl --fail --silent --show-error --proto '=https' --max-time 30 "$release.sha256" -o "$installer.sha256"
      expected_rustup=$(cut -d ' ' -f 1 "$installer.sha256")
      [[ $expected_rustup =~ ^[0-9a-f]{64}$ ]] || exit 2
      printf '%s  %s\n' "$expected_rustup" "$installer" | sha256sum --check --status
      chmod 0700 "$installer"
      export CARGO_HOME="$tools/cargo" RUSTUP_HOME="$tools/rustup"
      "$installer" -y --profile minimal --no-modify-path --default-toolchain none
      export PATH="$CARGO_HOME/bin:$PATH"
    fi
    rustup toolchain install 1.94.1 --profile minimal --target wasm32-unknown-unknown
    cargo +1.94.1 test --locked --workspace --manifest-path crypto/Cargo.toml
    cargo +1.94.1 metadata --locked --all-features --manifest-path crypto/native/Cargo.toml --filter-platform x86_64-unknown-linux-gnu --format-version 1 >runtime/cloud-native-metadata.json
    cargo +1.94.1 metadata --locked --all-features --manifest-path crypto/platform/uniffi/Cargo.toml --filter-platform x86_64-unknown-linux-gnu --format-version 1 >runtime/cloud-uniffi-metadata.json
    ;;
  redis)
    "$node22" backend/tests/redis-tls-acl-qualification.mjs
    ;;
  chromium-preflight)
    export PLAYWRIGHT_BROWSERS_PATH="$tools/browsers"
    receipt_dir=$(mktemp -d "$PWD/runtime/m02-linux-preflight.XXXXXXXX")
    node --input-type=module - "$tools/playwright/node_modules/playwright/index.mjs" "$receipt_dir/chromium-preflight.json" <<'NODE'
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import memory from './scripts/qualification-memory.cjs';
import qualification from './backend/tests/browser-qualification-contract.cjs';
const [, , modulePath, receipt] = process.argv;
const availableMiB = Math.floor(memory.availableMemoryBytes() / 1048576);
const { combinedMinimumMiB: minimumMiB } = qualification;
const report = { status: 'failed', chromiumSandbox: true, availableMiB, minimumMiB };
let browser;
try {
    if (availableMiB < minimumMiB) throw new qualification.QualificationBlocked('memory-admission', 'Insufficient effective available memory');
    const { chromium } = await import(pathToFileURL(modulePath).href);
    browser = await chromium.launch({ headless: true, chromiumSandbox: true, timeout: 30_000 });
    const page = await browser.newPage();
    await page.goto('data:text/plain,ZeroKey%20sandbox%20probe');
    if ((await page.locator('body').innerText()) !== 'ZeroKey sandbox probe') throw new Error('Unexpected probe document');
    const cdp = await browser.newBrowserCDPSession();
    const { processInfo } = await cdp.send('SystemInfo.getProcessInfo');
    if (!processInfo.some(({ type }) => type === 'browser')) throw new Error('Missing browser CDP target');
    report.browser = browser.version();
    report.status = 'passed';
} catch (error) {
    const sandbox = qualification.chromiumSandboxUnavailable(error);
    report.reason = sandbox ? 'chromium-sandbox-unavailable' : error.reason || 'chromium-preflight-failed';
    report.status = sandbox || error instanceof qualification.QualificationBlocked ? 'blocked' : 'failed';
} finally {
    try { await browser?.close(); }
    catch { report.status = 'failed'; report.reason = 'browser-cleanup-failed'; }
    writeFileSync(receipt, JSON.stringify(report, null, 2), { flag: 'wx' });
    console.log(`Chromium preflight ${report.status}${report.reason ? ' (' + report.reason + ')' : ''}. Receipt ${receipt}`);
    process.exitCode = report.status === 'passed' ? 0 : report.status === 'blocked' ? 2 : 1;
}
NODE
    ;;
  stage)
    build=$(mktemp -d "$PWD/runtime/m02-linux-build.XXXXXXXX")
    node docs/security/zerokey-v2-milestone-02/cloud-release-lineage.locks.mjs check-current "${2:-codespaces-fix}"
    ZEROKEY_RUST_VAULT_READBACK=candidate npm --prefix frontend run build:secure
    npm --prefix frontend run verify:deployment-routing
    mv -- frontend/dist "$build/candidate"
    env -u ZEROKEY_RUST_VAULT_READBACK npm --prefix frontend run build:secure
    npm --prefix frontend run verify:deployment-routing
    mv -- frontend/dist "$build/rollback"
    node frontend/scripts/verify-website-readback-candidate.mjs "$build/candidate"
    node frontend/scripts/verify-website-readback-candidate.mjs "$build/rollback" --esm
    for project in frontend backend; do
      mkdir -p -- "$build/dependencies/$project"
      cp -- "$project/package-lock.json" "$build/dependencies/$project/"
      cp -a -- "$project/node_modules" "$build/dependencies/$project/"
      (
        if [[ $project == backend ]]; then export PATH="$(dirname "$node22"):$PATH"; fi
        cd "$project"
        NODE_ENV=development npm sbom --include=dev --package-lock-only --sbom-format cyclonedx --offline --legacy-peer-deps=false
      ) > "$build/$project.cdx.json"
    done
    stage="runtime/${build##*/}-stage"
    node scripts/stage-crypto-release.mjs --stage "$stage" --candidate "$build/candidate" \
      --rollback "$build/rollback" --dependencies-from "$build/dependencies"
    node scripts/stage-crypto-release.mjs --verify "$stage"
    sha256sum "$stage/crypto-release-inventory.json" "$build/"*.cdx.json
    ;;
  smoke|browser|recovery-kit|backup|browser-performance|browser-unlock-capacity|browser-memory-soak|auth-http-load|auth-http-sustained)
    expected=${3:-}
    stage=$(node scripts/cloud/m02-release-stage.mjs "${2:-}" "$expected") || exit 2
    readback=${4:-rust}
    engine=${5:-chromium}
    [[ $(pg_config --version 2>/dev/null) =~ ^PostgreSQL\ 16\. ]] || { echo 'PostgreSQL 16 tools are required.' >&2; exit 2; }
    rollback=()
    case "$readback" in
      rust) ;;
      esm) rollback+=(--release-rollback) ;;
      *) echo 'Select the rust or esm release build.' >&2; exit 2 ;;
    esac
    receipt_dir=$(mktemp -d "$PWD/runtime/m02-linux-run.XXXXXXXX")
    scratch="$receipt_dir/fixture"
    export ZEROKEY_ARGON2_PROVIDER=native ZEROKEY_EXPECT_WEBSITE_READBACK="$readback"
    export ORG_INTEGRATION_QUEUE_WORKER_ENABLED=false ORG_ROTATION_WORKER_ENABLED=false
    export ZEROKEY_FIXTURE_BROWSER_WASM=true ZEROKEY_FIXTURE_VAULT_RESTORE=true
    case "$mode" in
      smoke) flags=(--release-smoke); receipt=packaged-http-smoke.json ;;
      browser) flags=(--browser-lifecycle); receipt=browser-lifecycle-result.json ;;
      recovery-kit) flags=(--browser-recovery-kit); receipt=browser-lifecycle-result.json ;;
      backup) flags=(--browser-backup); receipt=browser-backup-result.json ;;
      browser-performance|browser-unlock-capacity|auth-http-load) flags=("--$mode") ;;
      browser-memory-soak|auth-http-sustained) flags=("--$mode" "${6:-180}") ;;
    esac
    if [[ $mode != smoke && $mode != auth-http-* ]]; then
      [[ $engine == chromium || $engine == firefox ]] || { echo 'Select the installed chromium or firefox engine.' >&2; exit 2; }
      export PLAYWRIGHT_BROWSERS_PATH="$tools/browsers"
      flags+=(--playwright-module "$tools/playwright/node_modules/playwright/index.mjs" --playwright-engine "$engine")
    fi
    status=0
    node backend/tests/secret-rotation-postgresql-check.js --pg-bin "$(pg_config --bindir)" \
      --schema-dir database/postgresql --scratch "$scratch" --release-stage "$stage" "${flags[@]}" "${rollback[@]}" || status=$?
    if (( status != 0 )); then
      echo "Fixture exited with status $status. Review the redacted JSON receipts under $receipt_dir." >&2
      exit "$status"
    fi
    node --input-type=module - "$scratch/qualification-result.json" "$expected" <<'NODE'
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const [, , file, expected] = process.argv;
const report = JSON.parse(readFileSync(file, 'utf8'));
assert.equal(report.status, 'passed');
assert.equal(report.releaseInventorySha256, expected);
NODE
    if [[ $mode == browser || $mode == recovery-kit || $mode == backup ]]; then
      node --input-type=module - "$scratch/$receipt" "$expected" "$readback" "$mode" <<'NODE'
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const [, , file, expected, readback, mode] = process.argv;
const report = JSON.parse(readFileSync(file, 'utf8'));
assert.equal(report.passed, true);
assert.equal(report.releaseInventorySha256, expected);
if (mode === 'backup') {
    assert.equal(report.encryptedExportAndDecryption, true);
} else {
    assert.ok(report.documentWasmBlocked && report.websiteReadback === readback);
    assert.deepEqual(report.vaultRestore, { envelopeVersions: [2, 1], decryptedAfterFreshMfa: true });
    if (mode === 'recovery-kit') assert.ok(report.recoveredWithOfflineReaderKeys && report.rejectedWrongKitAndPassphrase);
}
NODE
    fi
    printf 'Verified Linux fixture receipt: %s\n' "$scratch/qualification-result.json"
    ;;
  *) echo 'Usage: bash scripts/cloud/run-m02.sh install|api|rust|redis|stage|chromium-preflight|smoke|browser|recovery-kit|backup|browser-performance|browser-unlock-capacity|browser-memory-soak|auth-http-load|auth-http-sustained [stage SHA256 rust|esm engine seconds]' >&2; exit 2 ;;
esac
