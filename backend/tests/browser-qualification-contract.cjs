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

function verifyWorkloadEvidence(mode, report) {
    if (mode.name === 'browser-memory-soak') {
        if (report.stopped?.reason === 'memory') throw new QualificationBlocked('memory-admission', 'The browser soak reached the RAM floor.');
        if (report.unsampledProcessPhases) throw new QualificationBlocked('process-memory-unavailable', 'Chromium process memory sampling is unavailable.');
        assert.ok(report.complete === true && report.completedCycles >= 6 && report.activeDurationMs >= mode.seconds * 1000
            && report.sameDocumentDuringCycles === true && report.hostSamples?.length >= 2
            && report.phases?.some(point => point.browser && point.page?.heap)
            && report.phases?.filter(point => point.phase === 'settled after logout').length === report.completedCycles,
        'Browser soak did not complete its required cycles, duration and resource samples.');
    } else if (mode.name === 'browser-unlock-capacity') {
        if (report.admission.availableMiB < report.admission.minimumMiB) {
            throw new QualificationBlocked('memory-admission', 'Independent unlocks were deferred at the RAM floor.');
        }
        if (report.minAvailableMiB < browserMinimumMiB) {
            throw new QualificationBlocked('memory-admission', 'The admitted unlocks reached the runtime RAM floor.');
        }
        assert.ok(report.completed === 2 && Number.isFinite(report.wallMs) && Number.isFinite(report.minAvailableMiB),
            'Both independent browser unlocks must complete with elapsed time and memory samples.');
    } else if (mode.name === 'browser-performance') {
        if (report.admissionStopped || report.simultaneousUnlock?.availableMiB < unlockMinimumMiB) {
            throw new QualificationBlocked('memory-admission', 'The browser performance workload was deferred at the RAM floor.');
        }
        if (report.processSamplingErrors) throw new QualificationBlocked('process-memory-unavailable', 'Chromium process memory sampling is unavailable.');
        assert.ok(report.completedRepeats === 2 && report.simultaneousUnlock?.sequentialRetry === true && report.resources?.length
            && report.resources.every(point => point.passed && point.peakBrowserWorkingSetBytes > 0 && Number.isFinite(point.browserObservedCpuMs)),
        'Browser performance did not complete its workflows, concurrency check and resource samples.');
    } else if (mode.name === 'auth-http-sustained') {
        if (report.stopped?.reason === 'memory') throw new QualificationBlocked('memory-admission', 'The HTTP soak reached the RAM floor.');
        assert.equal(report.complete, true, 'Sustained HTTP authentication did not complete.');
    } else if (mode.name === 'auth-http-load') {
        if (report.admissionStopped) throw new QualificationBlocked('memory-admission', 'The HTTP load was deferred at the RAM floor.');
        assert.deepEqual(report.waves.map(wave => wave.concurrency), authLoadWaves.slice(0, report.waves.length));
        const finalWave = report.waves.at(-1);
        assert.ok(report.baselineVerified && report.waves.every(wave => !wave.failures)
            && (finalWave?.concurrency === authLoadWaves.at(-1) || finalWave?.busy || finalWave?.rateLimited),
        'HTTP load did not reach a measured capacity limit or finish all waves.');
    } else if (mode.browser && mode.receipt) {
        assert.equal(report.passed, true, 'Browser fixture did not report a passing result.');
    }
}

module.exports = { QualificationBlocked, browserMinimumMiB, combinedMinimumMiB, unlockMinimumMiB,
    authLoadWaves, launcherOptions, childOptions, selectWorkload, checkBrowserCapability, chromiumSandboxUnavailable,
    postgresStartupOptions, verifyWorkloadEvidence };
