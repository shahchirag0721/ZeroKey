const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { mkdtempSync, readFileSync, rmSync } = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { parseArgs } = require('node:util');
const { launcherOptions, childOptions, selectWorkload, checkBrowserCapability, postgresStartupOptions,
    verifyWorkloadEvidence, QualificationBlocked } = require('./browser-qualification-contract.cjs');

test('one registry dispatches every launcher mode to the matching child mode', () => {
    for (const [name, { type }] of Object.entries(launcherOptions)) {
        const mode = selectWorkload(parseArgs({ options: launcherOptions, args: [`--${name}`, ...(type === 'string' ? ['180'] : [])] }).values);
        assert.deepEqual(selectWorkload(parseArgs({ options: childOptions, args: mode.args }).values, { child: true }), mode);
    }
    assert.throws(() => selectWorkload({ 'browser-lifecycle': true, 'browser-performance': true }));
    assert.throws(() => selectWorkload({ 'browser-memory-soak': '119' }));
    assert.throws(() => selectWorkload({ 'browser-memory-soak': '601' }));
});

test('CDP workloads allow Chromium, while independent unlocks and functional journeys allow Firefox', () => {
    for (const mode of ['browser-memory-soak', 'browser-performance']) {
        const spec = selectWorkload({ [mode]: mode.endsWith('soak') ? '180' : true });
        assert.doesNotThrow(() => checkBrowserCapability(spec, 'chromium'));
        for (const engine of ['firefox', 'webkit']) assert.throws(() => checkBrowserCapability(spec, engine), QualificationBlocked);
    }
    for (const mode of ['browser-unlock-capacity', 'browser-lifecycle']) {
        assert.doesNotThrow(() => checkBrowserCapability(selectWorkload({ [mode]: true }), 'firefox'));
    }
});

test('the actual launcher returns a blocked status and durable receipt before starting unsupported Firefox soak', () => {
    const directory = mkdtempSync(path.join(os.tmpdir(), 'zk-qualification-unit-'));
    try {
        const fixture = path.join(directory, 'fixture');
        const result = spawnSync(process.execPath, [path.join(__dirname, 'secret-rotation-postgresql-check.js'),
            '--pg-bin', 'unavailable', '--schema-dir', 'unavailable', '--scratch', fixture, '--release-stage', 'unavailable',
            '--playwright-module', 'unavailable', '--playwright-engine', 'firefox', '--browser-memory-soak', '180'],
        { encoding: 'utf8', timeout: 20_000, windowsHide: true });
        assert.equal(result.status, 2, result.stderr);
        assert.match(result.stderr, /requires sandboxed Chromium/);
        const receipt = JSON.parse(readFileSync(path.join(fixture, 'qualification-result.json'), 'utf8'));
        assert.equal(receipt.status, 'blocked');
        assert.equal(receipt.reason, 'unsupported-browser-capability');
    } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('empty, immature, unmeasured and memory-stopped soak results cannot pass', () => {
    const mode = selectWorkload({ 'browser-memory-soak': '180' });
    const empty = { requestedSeconds: 180, availableBeforeBrowserMiB: 13219,
        completedCycles: 0, phases: [], hostSamples: [], stopped: null, complete: false };
    assert.throws(() => verifyWorkloadEvidence(mode, empty));
    assert.throws(() => verifyWorkloadEvidence(mode, { ...empty, stopped: { reason: 'memory' } }), QualificationBlocked);
    const complete = { ...empty, complete: true, activeDurationMs: 180_015, sameDocumentDuringCycles: true,
        completedCycles: 6, hostSamples: [{ availableMiB: 850 }, { availableMiB: 840 }], phases: Array.from({ length: 6 }, (_, index) =>
            ({ phase: 'settled after logout', cycle: index + 1, browser: { browserWorkingSetBytes: 100 }, page: { heap: { usedSize: 5 } } })) };
    assert.doesNotThrow(() => verifyWorkloadEvidence(mode, complete));
    for (const change of [{ activeDurationMs: 179_999 }, { completedCycles: 5 }, { phases: [] }, { hostSamples: [] }, { sameDocumentDuringCycles: false }]) {
        assert.throws(() => verifyWorkloadEvidence(mode, { ...complete, ...change }));
    }
});

test('adjacent workloads require real outcomes and retain memory blocks', () => {
    const capacity = selectWorkload({ 'browser-unlock-capacity': true });
    const report = { completed: 0, admission: { availableMiB: 827, minimumMiB: 828 } };
    assert.throws(() => verifyWorkloadEvidence(capacity, report), QualificationBlocked);
    assert.throws(() => verifyWorkloadEvidence(capacity, { ...report, admission: { availableMiB: 900, minimumMiB: 828 } }));
    assert.doesNotThrow(() => verifyWorkloadEvidence(capacity, { ...report, admission: { availableMiB: 900, minimumMiB: 828 },
        completed: 2, wallMs: 2000, minAvailableMiB: 800 }));
    const performance = selectWorkload({ 'browser-performance': true });
    assert.throws(() => verifyWorkloadEvidence(performance, { completedRepeats: 0, resources: [] }));
    assert.throws(() => verifyWorkloadEvidence(performance, { processSamplingErrors: 1 }), QualificationBlocked);
    const auth = selectWorkload({ 'auth-http-load': true });
    const waves = [1, 5, 10, 25].map(concurrency => ({ concurrency, completed: concurrency === 25 ? 18 : concurrency,
        failures: 0, busy: concurrency === 25 ? 7 : 0, rateLimited: 0, wallMs: 800, minFreeMiB: 850,
        peakRecoveryWorkers: 1, peakWorkers: Math.min(2, concurrency), peakQueue: 0 }));
    assert.doesNotThrow(() => verifyWorkloadEvidence(auth, { baselineVerified: true, waves }));
    assert.throws(() => verifyWorkloadEvidence(auth, { baselineVerified: true, waves: waves.slice(0, 2) }));
});

test('disposable PostgreSQL startup binds to TCP loopback and disables Unix sockets', () => {
    assert.equal(postgresStartupOptions(42591), '-p 42591 -h 127.0.0.1 -c unix_socket_directories=');
    assert.throws(() => postgresStartupOptions('42591 -h *'));
});
