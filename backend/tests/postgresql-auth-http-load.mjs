import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { channel } from 'node:diagnostics_channel';
import { cpus } from 'node:os';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import memory from '../../scripts/qualification-memory.cjs';
import qualification from './browser-qualification-contract.cjs';

const { availableMemoryBytes } = memory;
const { authLoadWaves, browserMinimumMiB } = qualification;

const mib = 1024 ** 2;
const encode = bytes => randomBytes(bytes).toString('base64');
const round = value => Math.round(value * 10) / 10;
const profile = { memoryKib: 65536, iterations: 3, parallelism: 1 };

function percentiles(samples) {
    if (!samples.length) return null;
    const ordered = samples.toSorted((a, b) => a - b);
    const at = rank => round(ordered[Math.ceil(ordered.length * rank) - 1]);
    return { p50: at(.5), p95: at(.95), p99: at(.99) };
}

export async function checkAuthHttpLoad(origin, prisma, sustained) {
    assert.equal(new URL(origin).hostname, '127.0.0.1');
    assert.equal(process.env.PGDATABASE, 'kdf_profile_fixture');
    const [{ database }] = await prisma.$queryRaw`SELECT current_database() AS database`;
    assert.equal(database, 'kdf_profile_fixture');
    for (const prefix of ['AUTH_VERIFIER', 'RECOVERY_VERIFIER']) {
        process.env[prefix + '_ARGON2_MEMORY_KIB'] = String(profile.memoryKib);
        process.env[prefix + '_ARGON2_ITERATIONS'] = String(profile.iterations);
        process.env[prefix + '_ARGON2_PARALLELISM'] = String(profile.parallelism);
    }
    const accounts = [];
    const post = (route, data, device) => fetch(origin + '/api/auth/' + route, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-device-id': device, origin },
        body: JSON.stringify(data), signal: AbortSignal.timeout(90_000),
    });

    async function addAccount() {
        const email = `auth-load-${randomUUID()}@example.test`;
        const device = randomUUID();
        const password = encode(32);
        const recoverySecret = encode(32);
        const authSalt = encode(16);
        const wrap = purpose => ({ ...profile, salt: encode(16), version: 1, purpose, generation: 1, algorithm: 'argon2id' });
        // The HTTP-only fixture measures server work. The separate browser lifecycle authenticates real root wraps.
        const response = await post('register', {
            email, password, recoverySecret, authSalt, kdfMaterial: {
                kdfAlgorithm: 'argon2id+account-key', kdfSalt: authSalt, rootGeneration: 1, keyVersion: 1,
                argon2MemoryKib: profile.memoryKib, argon2Iterations: profile.iterations, argon2Parallelism: profile.parallelism,
                vaultKeyWrappedByMaster: encode(48), masterWrapNonce: encode(12), masterWrapProfile: wrap('master'),
                vaultKeyWrappedByRecovery: encode(48), recoveryWrapNonce: encode(12), recoveryWrapProfile: wrap('recovery'),
            },
        }, device);
        await response.body?.cancel();
        if (response.status !== 201) console.error(`Synthetic load baseline registration returned HTTP ${response.status}.`);
        assert.equal(response.status, 201, 'Synthetic fixture registration failed');
        accounts.push({ email, device, password, recoverySecret });
    }

    async function request(account, kind) {
        const data = kind === 'login' ? { email: account.email, password: account.password }
            : { email: account.email, recoverySecret: account.recoverySecret };
        const start = performance.now();
        try {
            const response = await post(kind, data, account.device);
            const code = response.status === 503 ? (await response.json()).code : undefined;
            if (!response.bodyUsed) await response.body?.cancel();
            return { kind, status: response.status, busy: code === 'SECRET_HASH_BUSY', ms: performance.now() - start };
        } catch (error) {
            return { kind, status: ['TimeoutError', 'AbortError'].includes(error.name) ? 'timeout' : 'transport-failure' };
        }
    }
    if (sustained) return checkSustainedAuth({ accounts, addAccount, request, prisma, ...sustained });

    const results = [];
    let admissionStopped = null;
    function checkAdmission(concurrency, phase) {
        const availableMiB = Math.floor(availableMemoryBytes() / mib);
        if (availableMiB >= browserMinimumMiB) return true;
        admissionStopped = { concurrency, phase, availableMiB, minimumMiB: browserMinimumMiB };
        console.log(`Host memory guard stopped the ${concurrency}-request wave with ${availableMiB} MiB free (${phase}).`);
        return false;
    }
    for (const concurrency of authLoadWaves) {
        while (accounts.length < concurrency && checkAdmission(concurrency, 'fixture setup')) await addAccount();
        if (admissionStopped || !checkAdmission(concurrency, 'request dispatch')) break;
        const events = [];
        const record = event => events.push(event);
        const metrics = channel('zerokey.secret-hash.timing');
        const lag = monitorEventLoopDelay({ resolution: 20 });
        let peakRss = process.memoryUsage.rss();
        let minFree = availableMemoryBytes();
        let peakDbConnections = 0;
        let connectionSamplingFailed = false;
        let sampleConnections;
        const timer = setInterval(() => {
            peakRss = Math.max(peakRss, process.memoryUsage.rss());
            minFree = Math.min(minFree, availableMemoryBytes());
            if (!sampleConnections) sampleConnections = prisma.$queryRaw`SELECT count(*)::int AS count
                FROM pg_stat_activity WHERE datname = current_database()`
                .then(([{ count }]) => { peakDbConnections = Math.max(peakDbConnections, count); })
                .catch(() => { connectionSamplingFailed = true; })
                .finally(() => { sampleConnections = undefined; });
        }, 100);
        metrics.subscribe(record);
        lag.enable();
        const cpuStart = process.cpuUsage();
        const start = performance.now();
        let responses;
        try {
            responses = await Promise.all(accounts.slice(0, concurrency).map((account, index) =>
                request(account, index % 2 ? 'login' : 'recovery/unlock')));
        } finally {
            metrics.unsubscribe(record);
            lag.disable();
            clearInterval(timer);
            await sampleConnections;
        }
        const wallMs = performance.now() - start;
        const cpu = process.cpuUsage(cpuStart);
        const completed = responses.filter(response => response.status === 200);
        const busy = responses.filter(response => response.busy).length;
        const rateLimited = responses.filter(response => response.status === 429).length;
        const failures = responses.length - completed.length - busy - rateLimited;
        const result = { concurrency, completed: completed.length, busy, rateLimited, failures,
            throughputPerSecond: round(completed.length * 1000 / wallMs), wallMs: round(wallMs),
            loginMs: percentiles(completed.filter(response => response.kind === 'login').map(response => response.ms)),
            recoveryUnlockMs: percentiles(completed.filter(response => response.kind !== 'login').map(response => response.ms)),
            workerWaitMs: percentiles(events.map(event => event.queueMs)),
            peakQueue: Math.max(0, ...events.map(event => event.queuedJobs)),
            peakRecoveryWorkers: Math.max(0, ...events.map(event => event.activeRecoveryWorkers)),
            peakWorkers: Math.max(0, ...events.map(event => event.activeWorkers)),
            cpuMs: round((cpu.user + cpu.system) / 1000), peakRssMiB: round(peakRss / mib), minFreeMiB: round(minFree / mib),
            eventLoopP99Ms: round(lag.percentile(99) / 1e6), peakDbConnections };
        console.log('Isolated auth HTTP load ' + JSON.stringify(result));
        results.push(result);
        assert.equal(connectionSamplingFailed, false, 'PostgreSQL connection sampling failed');
        assert.equal(failures, 0, 'Unexpected HTTP failure in the isolated load run');
        assert.ok(result.peakRecoveryWorkers <= 1 && result.peakWorkers <= 2);
        if (minFree < browserMinimumMiB * mib) {
            admissionStopped = { afterConcurrency: concurrency, phase: 'during admitted wave', availableMiB: result.minFreeMiB, minimumMiB: browserMinimumMiB };
            console.log(`Host memory guard deferred further waves after ${result.minFreeMiB} MiB free was observed.`);
            break;
        }
        if (busy || rateLimited) break;
    }
    if (!admissionStopped || results.length) assert.equal(results[0]?.completed, 1, 'No successful HTTP baseline');
    return { waves: results, admissionStopped, baselineVerified: results[0]?.completed === 1 };
}

async function checkSustainedAuth({ accounts, addAccount, request, prisma, seconds, checkpoint }) {
    const concurrency = 4;
    const pauseMs = 2_500;
    const results = { node: process.version, profile, requestedSeconds: seconds, concurrency, pauseMs,
        preWorkload: null, waves: [], samples: [], settled: [], stopped: null, complete: false };
    const startCpu = process.cpuUsage();
    const start = performance.now();
    function sample(phase) {
        const memory = process.memoryUsage();
        const processor = process.cpuUsage(startCpu);
        const host = cpus().reduce((total, { times }) => {
            total.idle += times.idle;
            total.all += Object.values(times).reduce((sum, value) => sum + value, 0);
            return total;
        }, { idle: 0, all: 0 });
        return { phase, elapsedMs: Math.round(performance.now() - start), availableMiB: round(availableMemoryBytes() / mib),
            rssMiB: round(memory.rss / mib), heapMiB: round(memory.heapUsed / mib), externalMiB: round(memory.external / mib),
            cpuMs: round((processor.user + processor.system) / 1000), host };
    }
    function stopForMemory(point) {
        if (point.availableMiB >= browserMinimumMiB && availableMemoryBytes() >= browserMinimumMiB * mib) return;
        results.stopped ??= { reason: 'memory', phase: point.phase, availableMiB: point.availableMiB, minimumMiB: browserMinimumMiB };
    }
    for (let index = 0; index < concurrency; index++) {
        stopForMemory(sample('synthetic registration'));
        if (results.stopped) {
            checkpoint(results);
            return results;
        }
        await addAccount();
    }
    await delay(1500);
    results.preWorkload = sample('settled before first request');
    stopForMemory(results.preWorkload);
    const events = [];
    const record = event => events.push(event);
    const metrics = channel('zerokey.secret-hash.timing');
    const lag = monitorEventLoopDelay({ resolution: 20 });
    const workStarted = performance.now();
    const minTimer = setInterval(() => {
        const point = sample('workload');
        results.samples.push(point);
        stopForMemory(point);
    }, 1000);
    metrics.subscribe(record);
    lag.enable();
    try {
        while (!results.stopped && performance.now() - workStarted < seconds * 1000) {
            const before = sample('request dispatch');
            stopForMemory(before);
            if (results.stopped) break;
            const from = events.length;
            const turn = results.waves.length;
            const response = await Promise.all(accounts.map((account, index) => request(account,
                (index + turn) % 2 ? 'login' : 'recovery/unlock')));
            const reads = events.slice(from);
            const completed = response.filter(item => item.status === 200);
            const busy = response.filter(item => item.busy).length;
            const rateLimited = response.filter(item => item.status === 429).length;
            const failures = response.length - completed.length - busy - rateLimited;
            results.waves.push({
                response, busy, rateLimited, failures, completed: completed.length,
                peakQueue: Math.max(0, ...reads.map(item => item.queuedJobs)),
                peakWorkers: Math.max(0, ...reads.map(item => item.activeWorkers)),
                peakRecoveryWorkers: Math.max(0, ...reads.map(item => item.activeRecoveryWorkers)),
            });
            if (busy || rateLimited || failures) results.stopped ??= { reason: 'http outcome', busy, rateLimited, failures };
            checkpoint(results);
            if (!results.stopped) await delay(Math.max(0, Math.min(pauseMs, seconds * 1000 - (performance.now() - workStarted))));
        }
    } finally {
        clearInterval(minTimer);
        metrics.unsubscribe(record);
        lag.disable();
    }
    // Exclude database sampling and the post-run idle observations from active time.
    const elapsed = performance.now() - workStarted;
    const end = sample('end of requests');
    stopForMemory(end);
    const memorySamples = [results.preWorkload, ...results.samples, end];
    const response = results.waves.flatMap(wave => wave.response);
    const db = await prisma.$queryRaw`SELECT count(*)::int AS count FROM pg_stat_activity WHERE datname = current_database()`;
    results.summary = {
        durationMs: Math.floor(elapsed), requested: response.length,
        completed: response.filter(item => item.status === 200).length,
        busy: response.filter(item => item.busy).length, rateLimited: response.filter(item => item.status === 429).length,
        failures: results.waves.reduce((sum, wave) => sum + wave.failures, 0),
        loginMs: percentiles(response.filter(item => item.kind === 'login' && item.status === 200).map(item => item.ms)),
        recoveryUnlockMs: percentiles(response.filter(item => item.kind === 'recovery/unlock' && item.status === 200).map(item => item.ms)),
        queueWaitMs: percentiles(events.map(item => item.queueMs)), peakQueue: Math.max(0, ...events.map(item => item.queuedJobs)),
        peakWorkers: Math.max(0, ...events.map(item => item.activeWorkers)),
        peakRecoveryWorkers: Math.max(0, ...events.map(item => item.activeRecoveryWorkers)),
        workerFailures: events.filter(item => !item.succeeded).length, activeDbConnectionsAtEnd: db[0].count,
        peakRssMiB: Math.max(...memorySamples.map(item => item.rssMiB)),
        minAvailableMiB: Math.min(...memorySamples.map(item => item.availableMiB)),
        cpuMs: round(end.cpuMs - results.preWorkload.cpuMs),
        eventLoopP99Ms: lag.count ? round(lag.percentile(99) / 1e6) : null,
    };
    assert.ok(results.summary.peakWorkers <= 2 && results.summary.peakRecoveryWorkers <= 1 && results.summary.peakQueue <= 16);
    results.end = end;
    for (const ms of [2000, 8000, 5000]) {
        await delay(ms);
        results.settled.push(sample('idle after final response'));
        checkpoint(results);
    }
    results.complete = !results.stopped && results.summary.requested > 0
        && results.summary.completed === results.summary.requested && results.summary.workerFailures === 0
        && results.summary.durationMs >= seconds * 1000 && results.samples.length > 0;
    checkpoint(results);
    console.log('Isolated sustained auth ' + JSON.stringify({ ...results.summary, stopped: results.stopped, complete: results.complete }));
    assert.equal(results.summary.failures + results.summary.workerFailures, 0, 'Unexpected sustained workload failure');
    return results;
}
