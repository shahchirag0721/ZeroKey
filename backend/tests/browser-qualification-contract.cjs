const assert = require('node:assert/strict');

const workloads = {
    'release-smoke': { argument: 'release-smoke', receipt: 'packaged-http-smoke.json', release: 'stage' },
    'browser-lifecycle': { browser: true, receipt: 'browser-lifecycle-result.json', release: 'dist' },
    'browser-recovery-kit': { browser: true, argument: 'recovery-kit', receipt: 'browser-lifecycle-result.json', release: 'dist' },
    'browser-backup': { browser: true, argument: 'backup-only', receipt: 'browser-backup-result.json', release: 'dist' },
    'browser-session': { browser: true, argument: 'session-only', release: 'dist' },
    'browser-mfa-management': { browser: true, argument: 'mfa-management-only' },
    'browser-mfa-audit': { browser: true, argument: 'mfa-audit-only', release: 'dist' },
    'browser-performance': { browser: true, cdp: true, argument: 'performance-only', receipt: 'controlled-performance.json', release: 'stage' },
    'browser-unlock-capacity': { browser: true, argument: 'unlock-capacity-only', receipt: 'independent-unlock-capacity.json', release: 'stage' },
    'browser-memory-soak': { browser: true, cdp: true, argument: 'browser-memory-soak', receipt: 'browser-memory-soak.json', release: 'stage', duration: true },
    'auth-http-load': { argument: 'auth-http-load', release: 'dist', receipt: 'auth-http-load.json' },
    'auth-http-sustained': { argument: 'auth-http-sustained', release: 'stage', duration: true, receipt: 'auth-http-sustained.json' },
};
const launcherOptions = Object.fromEntries(Object.entries(workloads).map(([name, { duration }]) =>
    [name, { type: duration ? 'string' : 'boolean' }]));
const childOptions = Object.fromEntries(Object.values(workloads).filter(({ argument }) => argument)
    .map(({ argument, duration }) => [argument, { type: duration ? 'string' : 'boolean' }]));
const engines = ['chromium', 'firefox', 'webkit'];
const combinedMinimumMiB = Math.ceil(2.1 * 1024);
const browserMinimumMiB = 700;
const unlockMinimumMiB = 828;
const authLoadWaves = [1, 5, 10, 25, 50, 100];

class QualificationBlocked extends Error {
    constructor(reason, message) {
        super(message);
        this.reason = reason;
    }
}

function selectWorkload(values, { child = false } = {}) {
    const selected = Object.entries(workloads).filter(([name, mode]) => values[child ? mode.argument : name] !== undefined);
    assert.ok(selected.length <= 1, 'Run one isolated workload per fixture.');
    const [name, mode] = selected[0] ?? (child ? ['browser-lifecycle', workloads['browser-lifecycle']] : []);
    if (!mode) return null;
    const seconds = mode.duration ? Number(values[child ? mode.argument : name]) : undefined;
    if (mode.duration) assert.ok(Number.isInteger(seconds) && seconds >= 120 && seconds <= 600,
        'Specify a workload duration of 120 to 600 seconds.');
    return { ...mode, name, seconds, args: mode.argument ? ['--' + mode.argument, ...(mode.duration ? [String(seconds)] : [])] : [] };
}

function checkBrowserCapability(mode, engine) {
    assert.ok(engines.includes(engine), 'Select chromium, firefox or webkit.');
    if (mode.cdp && engine !== 'chromium') {
        throw new QualificationBlocked('unsupported-browser-capability', `${mode.name} requires sandboxed Chromium with CDP resource instrumentation. Use the chromium engine on a supported host.`);
    }
}

function chromiumSandboxUnavailable(error) {
    return /no usable sandbox|failed to move to new namespace|sandbox.*operation not permitted/i.test(String(error?.message));
}

function postgresStartupOptions(port) {
    assert.ok(Number.isInteger(port) && port > 0 && port <= 65535, 'Invalid disposable PostgreSQL port.');
    return `-p ${port} -h 127.0.0.1 -c unix_socket_directories=`;
}

function verifyWorkerBounds(measurement) {
    assert.ok(measurement.peakRecoveryWorkers <= measurement.peakWorkers);
    if (measurement.completed > 0) assert.ok(measurement.peakWorkers > 0, 'No worker timing observations.');
    for (const [key, limit] of [['peakWorkers', 2], ['peakRecoveryWorkers', 1], ['peakQueue', 16]]) {
        assert.ok(Number.isSafeInteger(measurement[key]) && measurement[key] >= 0 && measurement[key] <= limit,
            'Missing or out-of-bounds HTTP worker measurement: ' + key);
    }
}

function verifyAuthLoad(report) {
    if (report.admissionStopped) throw new QualificationBlocked('memory-admission', 'The HTTP load was deferred at the RAM floor.');
    const { waves } = report;
    assert.ok(report.baselineVerified === true && waves[0]?.completed === 1, 'No successful single-request baseline.');
    assert.deepEqual(waves.map(wave => wave.concurrency), authLoadWaves.slice(0, waves.length));
    for (const [index, wave] of waves.entries()) {
        verifyWorkerBounds(wave);
        assert.equal(wave.failures, 0);
        assert.ok([wave.completed, wave.busy, wave.rateLimited].every(n => Number.isSafeInteger(n) && n >= 0));
        assert.equal(wave.completed + wave.busy + wave.rateLimited, wave.concurrency, 'Unaccounted HTTP requests.');
        assert.ok(Number.isFinite(wave.wallMs) && wave.wallMs > 0 && Number.isFinite(wave.minFreeMiB));
        if (wave.minFreeMiB < browserMinimumMiB) throw new QualificationBlocked('memory-admission', 'HTTP wave reached the RAM floor.');
        const limitReached = wave.busy > 0 || wave.rateLimited > 0 || wave.concurrency === authLoadWaves.at(-1);
        assert.equal(limitReached, index === waves.length - 1, 'HTTP load must stop at the first measured limit or finish all waves.');
    }
}

function verifySustainedAuth(mode, report) {
    if (report.stopped?.reason === 'memory') throw new QualificationBlocked('memory-admission', 'The HTTP soak reached the RAM floor.');
    const { summary, waves, samples, settled, preWorkload, end } = report;
    assert.ok(report.complete === true && report.stopped === null, 'Sustained HTTP authentication did not complete.');
    assert.equal(report.requestedSeconds, mode.seconds);
    assert.equal(report.concurrency, 4);
    assert.ok(Number.isSafeInteger(summary.durationMs) && summary.durationMs >= mode.seconds * 1000);
    assert.ok(Array.isArray(waves) && waves.length > 0, 'No sustained requests.');
    for (const [turn, wave] of waves.entries()) {
        verifyWorkerBounds(wave);
        assert.ok(Array.isArray(wave.response) && wave.response.length === report.concurrency);
        for (const [index, item] of wave.response.entries()) {
            assert.equal(item.status, 200);
            assert.equal(item.busy, false);
            assert.equal(item.kind, (index + turn) % 2 ? 'login' : 'recovery/unlock');
            assert.ok(Number.isFinite(item.ms) && item.ms >= 0);
        }
        assert.equal(wave.completed, wave.response.length);
        for (const key of ['busy', 'rateLimited', 'failures']) assert.equal(wave[key], 0);
    }
    verifyWorkerBounds(summary);
    assert.equal(summary.requested, waves.length * report.concurrency);
    assert.equal(summary.completed, summary.requested);
    for (const key of ['busy', 'rateLimited', 'failures', 'workerFailures']) assert.equal(summary[key], 0);
    assert.ok(Array.isArray(samples) && samples.length > 0 && Array.isArray(settled) && settled.length === 3,
        'Missing active or post-workload samples.');
    const active = [preWorkload, ...samples, end];
    for (const point of [...active, ...settled]) {
        assert.ok(Number.isFinite(point.availableMiB) && point.availableMiB >= 0 && Number.isFinite(point.rssMiB) && point.rssMiB > 0);
    }
    assert.equal(summary.minAvailableMiB, Math.min(...active.map(point => point.availableMiB)));
    if (summary.minAvailableMiB < browserMinimumMiB) throw new QualificationBlocked('memory-admission', 'The HTTP soak reached the RAM floor.');
}

function verifyWorkloadEvidence(mode, report, expected) {
    if (expected?.releaseInventorySha256) {
        assert.equal(report.releaseInventorySha256, expected.releaseInventorySha256, 'Wrong release inventory for workload.');
        if (mode.browser) assert.equal(report.browserEngine, expected.engine, 'Wrong browser engine for workload.');
    }
    if (mode.name === 'browser-memory-soak') {
        if (report.stopped?.reason === 'memory') throw new QualificationBlocked('memory-admission', 'The browser soak reached the RAM floor.');
        if (report.unsampledProcessPhases) throw new QualificationBlocked('process-memory-unavailable', 'Chromium process memory sampling is unavailable.');
        assert.equal(report.requestedSeconds, mode.seconds);
        const settled = report.phases?.filter(point => point.phase === 'settled after logout');
        assert.ok(report.complete === true && !report.stopped && Number.isSafeInteger(report.completedCycles)
            && report.completedCycles >= 6 && Number.isFinite(report.activeDurationMs) && report.activeDurationMs >= mode.seconds * 1000
            && report.sameDocumentDuringCycles === true && report.hostSamples?.length >= 2
            && report.hostSamples.every(point => Number.isFinite(point.availableMiB) && point.availableMiB >= browserMinimumMiB)
            && settled?.length === report.completedCycles && settled.every((point, index) => point.cycle === index + 1
                && Number.isFinite(point.browser?.browserWorkingSetBytes) && point.browser.browserWorkingSetBytes > 0
                && Number.isFinite(point.page?.heap?.usedSize) && point.page.heap.usedSize >= 0),
        'Browser soak did not complete its required cycles, duration and resource samples.');
    } else if (mode.name === 'browser-unlock-capacity') {
        assert.ok(Number.isFinite(report.admission.availableMiB));
        if (report.admission.availableMiB < unlockMinimumMiB || report.admission.availableMiB < report.admission.minimumMiB) {
            throw new QualificationBlocked('memory-admission', 'Independent unlocks were deferred at the RAM floor.');
        }
        if (report.minAvailableMiB < browserMinimumMiB) {
            throw new QualificationBlocked('memory-admission', 'The admitted unlocks reached the runtime RAM floor.');
        }
        assert.ok(report.admission.minimumMiB === unlockMinimumMiB && report.completed === 2 && report.wallMs > 0 && Number.isFinite(report.wallMs) && Number.isFinite(report.minAvailableMiB),
            'Both independent browser unlocks must complete with elapsed time and memory samples.');
    } else if (mode.name === 'browser-performance') {
        if (report.admissionStopped || report.simultaneousUnlock?.availableMiB < unlockMinimumMiB) {
            throw new QualificationBlocked('memory-admission', 'The browser performance workload was deferred at the RAM floor.');
        }
        if (report.processSamplingErrors) throw new QualificationBlocked('process-memory-unavailable', 'Chromium process memory sampling is unavailable.');
        assert.ok(report.completedRepeats === 2 && report.simultaneousUnlock?.sequentialRetry === true
            && report.simultaneousUnlock.completed === 1 && report.simultaneousUnlock.rejected === 1
            && Number.isFinite(report.simultaneousUnlock.availableMiB) && report.resources?.length
            && [1, 2].every(repeat => ['account-recovery', 'logout'].every(name =>
                report.resources.some(point => point.repeat === repeat && point.name === name)))
            && report.resources.every(point => point.passed === true && point.peakBrowserWorkingSetBytes > 0 && Number.isFinite(point.browserObservedCpuMs)),
        'Browser performance did not complete its workflows, concurrency check and resource samples.');
    } else if (mode.name === 'auth-http-sustained') {
        verifySustainedAuth(mode, report);
    } else if (mode.name === 'auth-http-load') {
        verifyAuthLoad(report);
    } else if (mode.name === 'release-smoke') {
        if (report.previewSource === 'aligned-tools' || expected?.entryHtmlSha256 !== undefined) {
            assert.equal(report.previewSource, 'aligned-tools');
            assert.equal(report.readbackDocumentCspHeaders, true);
            assert.ok(['candidate', 'rollback'].includes(report.releaseVariant));
            assert.match(report.entryHtmlSha256, /^[0-9a-f]{64}$/);
            const { graphs } = require('../../docs/security/zerokey-v2-milestone-02/ALIGNED_RESULTS.json');
            assert.equal(report.runtimeLockSha256, graphs['runtime-backend'].lockSHA256, 'Wrong runtime lock.');
            assert.equal(report.previewLockSha256, graphs.frontend.lockSHA256, 'Wrong preview lock.');
            if (expected) {
                assert.equal(report.releaseVariant, expected.releaseVariant, 'Wrong website variant.');
                assert.equal(report.entryHtmlSha256, expected.entryHtmlSha256, 'Wrong served entry point.');
            }
        }
        assert.equal(report.htmlRoutes, 5);
        assert.equal(report.protectedRoutes, 6);
        assert.equal(report.missingAssetStatus, 404);
        assert.ok(Number.isSafeInteger(report.verifiedModuleHashes) && report.verifiedModuleHashes > 0);
    } else if (mode.browser && mode.receipt) {
        assert.equal(report.passed, true, 'Browser fixture did not report a passing result.');
    }
}

module.exports = { QualificationBlocked, browserMinimumMiB, combinedMinimumMiB, unlockMinimumMiB,
    authLoadWaves, launcherOptions, childOptions, selectWorkload, checkBrowserCapability, chromiumSandboxUnavailable,
    postgresStartupOptions, verifyWorkloadEvidence };
