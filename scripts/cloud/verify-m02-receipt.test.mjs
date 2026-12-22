import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import contract from '../../backend/tests/browser-qualification-contract.cjs';
import { verifyReceipt } from './verify-m02-receipt.mjs';

const { verifyWorkloadEvidence, selectWorkload, QualificationBlocked } = contract;
const workers = { peakWorkers: 2, peakRecoveryWorkers: 1, peakQueue: 1 };
const outcomes = { busy: 0, rateLimited: 0, failures: 0 };
const point = { availableMiB: 900, rssMiB: 128 };

function sustained() {
    const waves = [0, 1].map(turn => ({
        ...outcomes, ...workers, completed: 4,
        response: [0, 1, 2, 3].map(i => ({
            status: 200, busy: false, ms: 100, kind: (i + turn) % 2 ? 'login' : 'recovery/unlock',
        })),
    }));
    return { requestedSeconds: 180, concurrency: 4, complete: true, stopped: null,
        preWorkload: point, samples: [point], end: point, settled: [point, point, point], waves,
        summary: { ...outcomes, ...workers, completed: 8, requested: 8, workerFailures: 0,
            minAvailableMiB: 900, durationMs: 180000 } };
}

test('a completion flag cannot substitute for duration, samples or reconciled HTTP outcomes', () => {
    const mode = selectWorkload({ 'auth-http-sustained': '180' });
    const check = report => verifyWorkloadEvidence(mode, report);
    check(sustained());
    assert.throws(() => check({ complete: true }));
    for (const invalidate of [
        r => r.requestedSeconds = 120, r => r.summary.durationMs--, r => r.waves.length = 0,
        r => r.waves[1].response.pop(), r => r.waves[0].response[1].status = 429,
        r => r.waves[0].response[0].kind = 'login', r => r.waves[0].completed--,
        r => r.summary.requested++, r => r.summary.completed--, r => r.summary.workerFailures++,
        r => r.waves[0].peakQueue = 17, r => r.summary.peakWorkers = 3, r => r.summary.peakRecoveryWorkers = 2,
        r => r.samples.length = 0, r => r.settled.pop(), r => r.summary.minAvailableMiB++,
        r => r.stopped = { reason: 'http outcome' },
    ]) {
        const report = sustained();
        invalidate(report);
        assert.throws(() => check(report), assert.AssertionError, String(invalidate));
    }
    assert.throws(() => check({ stopped: { reason: 'memory' } }), QualificationBlocked);
});

test('capacity results account for every request and end at the first refusal or last wave', () => {
    const mode = selectWorkload({ 'auth-http-load': true });
    const check = waves => verifyWorkloadEvidence(mode, { baselineVerified: true, waves });
    const waves = contract.authLoadWaves.map(concurrency => ({
        ...workers, ...outcomes, concurrency, completed: concurrency, wallMs: 100, minFreeMiB: 900,
    }));
    check(waves);
    const limited = [...waves.slice(0, 3), { ...waves[3], completed: 18, busy: 7 }];
    check(limited);
    check([waves[0], { ...waves[1], completed: 4, rateLimited: 1 }]);
    assert.throws(() => check([...limited, ...waves.slice(4)]));
    for (const change of [{ completed: 19 }, { completed: undefined }, { completed: 26, busy: -1 },
        { rateLimited: 1 }, { failures: 1 }, { peakQueue: 17 }, { wallMs: 0 }]) {
        assert.throws(() => check([...limited.slice(0, 3), { ...limited[3], ...change }]));
    }
    assert.throws(() => check([{ ...waves[0], minFreeMiB: 699 }]), QualificationBlocked);
});

test('soak cycles must each have real measurements for the requested duration', () => {
    const mode = selectWorkload({ 'browser-memory-soak': '180' });
    const phases = Array.from({ length: 6 }, (_, index) => ({ phase: 'settled after logout', cycle: index + 1,
        browser: { browserWorkingSetBytes: 512 }, page: { heap: { usedSize: 50 } } }));
    const report = { complete: true, completedCycles: 6, sameDocumentDuringCycles: true,
        requestedSeconds: 180, activeDurationMs: 180002, hostSamples: [point, point], phases };
    verifyWorkloadEvidence(mode, report);
    assert.throws(() => verifyWorkloadEvidence(mode, { ...report, requestedSeconds: 120 }));
    phases[2].page.heap = {};
    assert.throws(() => verifyWorkloadEvidence(mode, report));
});

function fixture(t, name, report, options = {}) {
    const directory = mkdtempSync(join(tmpdir(), 'm02-receipt-'));
    t.after(() => rmSync(directory, { recursive: true, force: true }));
    const args = { inventory: 'a'.repeat(64), commit: 'b'.repeat(40), mode: name,
        engine: 'chromium', readback: 'rust', seconds: '180', ...options };
    const workload = selectWorkload({ [name]: args.seconds });
    const bytes = JSON.stringify({ releaseInventorySha256: args.inventory, ...report });
    const path = join(directory, workload.receipt);
    writeFileSync(path, bytes, { flag: 'wx' });
    const result = { status: 'passed', workload: name, sourceModified: options.modified ?? false, sourceCommit: args.commit,
        engine: workload.browser ? args.engine : null, requestedSeconds: workload.seconds,
        releaseVariant: 'candidate', releaseInventorySha256: args.inventory, receipt: workload.receipt,
        receiptSha256: createHash('sha256').update(bytes).digest('hex') };
    writeFileSync(join(directory, 'qualification-result.json'), JSON.stringify(result), { flag: 'wx' });
    return { check: changes => verifyReceipt(directory, { ...args, ...changes }), path };
}

test('source, variant, digest, workload and duration must match the same receipt', t => {
    const { check, path } = fixture(t, 'auth-http-sustained', sustained());
    check();
    for (const change of [{ commit: 'c'.repeat(40) }, { inventory: 'd'.repeat(64) }, { mode: 'auth-http-load' },
        { readback: 'esm' }, { seconds: '120' }]) assert.throws(() => check(change));
    writeFileSync(path, ' ', { flag: 'a' });
    assert.throws(() => check());
});

test('browser evidence binds the actual engine and selected inventory to the launcher', t => {
    const valid = { completed: 2, browserEngine: 'firefox', admission: { availableMiB: 900, minimumMiB: 828 },
        wallMs: 500, minAvailableMiB: 810 };
    const run = overrides => fixture(t, 'browser-unlock-capacity', { ...valid, ...overrides }, { engine: 'firefox' });
    run({}).check();
    assert.throws(() => run({ browserEngine: 'chromium' }).check());
    assert.throws(() => run({ releaseInventorySha256: 'c'.repeat(64) }).check());
    assert.throws(() => run({ admission: { minimumMiB: 500, availableMiB: 600 } }).check(), QualificationBlocked);
});

test('cloud aliases still require staged smoke, restore, MFA, readback and recovery evidence', t => {
    const smoke = { readbackDocumentCspHeaders: true, htmlRoutes: 5, protectedRoutes: 6, missingAssetStatus: 404, verifiedModuleHashes: 21 };
    fixture(t, 'release-smoke', smoke, { mode: 'smoke' }).check();
    assert.throws(() => fixture(t, 'release-smoke', {}, { mode: 'smoke' }).check());
    const browser = { browserEngine: 'chromium', passed: true, websiteReadback: 'rust', documentWasmBlocked: true,
        finalFreshMfaLoginAndDecryption: true, vaultRestore: { envelopeVersions: [2, 1], decryptedAfterFreshMfa: true } };
    fixture(t, 'browser-lifecycle', browser, { mode: 'browser' }).check();
    const kit = report => fixture(t, 'browser-recovery-kit', report, { mode: 'recovery-kit' }).check();
    assert.throws(() => kit(browser));
    kit({ ...browser, recoveredWithOfflineReaderKeys: true, rejectedWrongKitAndPassphrase: true });
    assert.throws(() => fixture(t, 'browser-backup', browser, { mode: 'backup' }).check());
});

test('strict qualification excludes patched sources and requires the same checks for canonical names', t => {
    const smoke = { htmlRoutes: 5, protectedRoutes: 6, missingAssetStatus: 404,
        verifiedModuleHashes: 16, readbackDocumentCspHeaders: true };
    fixture(t, 'release-smoke', smoke).check();
    assert.throws(() => fixture(t, 'release-smoke', smoke, { modified: true }).check());
    assert.throws(() => fixture(t, 'release-smoke', { ...smoke, readbackDocumentCspHeaders: false }).check());
    const browser = { passed: true, browserEngine: 'chromium' };
    for (const name of ['browser-backup', 'browser-lifecycle', 'browser-recovery-kit']) {
        assert.throws(() => fixture(t, name, browser).check());
    }
    fixture(t, 'browser-backup', { ...browser, encryptedExportAndDecryption: true }).check();
});

test('strict qualification requires measured workers and uniquely numbered browser cycles', () => {
    const auth = selectWorkload({ 'auth-http-sustained': '180' });
    const receipt = sustained();
    verifyWorkloadEvidence(auth, receipt);
    for (const peaks of [{ peakWorkers: 0, peakRecoveryWorkers: 0 }, { peakWorkers: 0, peakRecoveryWorkers: 1 }]) {
        Object.assign(receipt.waves[0], peaks);
        assert.throws(() => verifyWorkloadEvidence(auth, receipt));
    }
    const soak = selectWorkload({ 'browser-memory-soak': '180' });
    const report = { complete: true, sameDocumentDuringCycles: true, activeDurationMs: 181000,
        requestedSeconds: 180, completedCycles: 6, hostSamples: [point, point], phases: [1, 2, 3, 4, 5, 6].map(cycle =>
            ({ cycle, phase: 'settled after logout', browser: { browserWorkingSetBytes: 100 }, page: { heap: { usedSize: 25 } } })) };
    verifyWorkloadEvidence(soak, report);
    report.phases[5].cycle = 5;
    assert.throws(() => verifyWorkloadEvidence(soak, report));
});

test('strict qualification requires recovery and logout resource samples in both repeats', t => {
    const resources = [1, 2].flatMap(repeat => ['account-recovery', 'logout'].map(name =>
        ({ repeat, name, passed: true, peakBrowserWorkingSetBytes: 500, browserObservedCpuMs: 50 })));
    const report = { browserEngine: 'chromium', completedRepeats: 2, resources,
        simultaneousUnlock: { sequentialRetry: true, completed: 1, rejected: 1, availableMiB: 900 } };
    fixture(t, 'browser-performance', report).check();
    assert.throws(() => fixture(t, 'browser-performance', { ...report, browserEngine: 'firefox' }, { engine: 'firefox' }).check(), QualificationBlocked);
    resources.pop();
    assert.throws(() => fixture(t, 'browser-performance', report).check());
});
