import assert from 'node:assert/strict';
import { channel } from 'node:diagnostics_channel';
import { createRequire, registerHooks } from 'node:module';
import { cpus, freemem, totalmem } from 'node:os';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const require = createRequire(import.meta.url);
const mib = 1024 ** 2;
const minimumHeadroom = 700 * mib;
const round = n => Math.round(n * 10) / 10;
const profile = { memoryKib: 65536, iterations: 3, parallelism: 1 };

function percentiles(samples) {
    if (!samples.length) return null;
    const sorted = samples.toSorted((left, right) => left - right);
    const at = quantile => round(sorted[Math.ceil(sorted.length * quantile) - 1]);
    return { p50: at(.5), p95: at(.95), p99: at(.99) };
}

async function sample(run) {
    const lag = monitorEventLoopDelay({ resolution: 20 });
    const cpu = process.cpuUsage();
    let peakRss = process.memoryUsage.rss();
    let minimumFreeMemory = freemem();
    const resources = setInterval(() => {
        peakRss = Math.max(peakRss, process.memoryUsage.rss());
        minimumFreeMemory = Math.min(minimumFreeMemory, freemem());
    }, 100);
    lag.enable();
    const startedAt = performance.now();
    try {
        const result = await run();
        const elapsed = performance.now() - startedAt;
        const used = process.cpuUsage(cpu);
        return {
            ...result, wallMs: round(elapsed), cpuMs: round((used.user + used.system) / 1000),
            cpuCorePercent: round((used.user + used.system) / elapsed / 10),
            peakRssMiB: round(peakRss / mib), minimumFreeMiB: round(minimumFreeMemory / mib),
            eventLoopP99Ms: round(lag.percentile(99) / 1e6),
        };
    } finally {
        clearInterval(resources);
        lag.disable();
    }
}

async function loadClientCrypto() {
    registerHooks({ resolve(specifier, context, next) {
        if (!specifier.startsWith('@/')) return next(specifier, context);
        return next(new URL('../../frontend/src/' + specifier.slice(2) + '.ts', import.meta.url).href, context);
    } });
    return {
        crypto: await import('../../frontend/src/lib/vaultCrypto.ts'),
        ...(await import('../../frontend/src/lib/accountKey.ts')),
    };
}

async function readbacks(fullCost = false) {
    const { crypto, generateAccountKey } = await loadClientCrypto();
    const recoveryKey = crypto.generateRecoveryKey();
    const accountKey = generateAccountKey();
    const password = '  Synthetic readback ∑𐐷 passphrase  ';
    const fixtureProfile = fullCost ? profile : { memoryKib: 1024, iterations: 1, parallelism: 1 };
    const signup = await crypto.prepareVaultBootstrap(password, recoveryKey, accountKey, fixtureProfile);
    const material = JSON.parse(JSON.stringify(signup.kdfMaterial));
    assert.ok(crypto.matchesRegisteredVaultProfile(signup.kdfMaterial, material));
    const signupBefore = await sample(async () => {
        assert.equal(await crypto.verifyOriginalRecoveryKey(password, recoveryKey, material, accountKey), true);
    });
    const signupAfter = await sample(async () => {
        assert.equal(await signup.verifyCommittedRoot(material), true);
    });

    const wrongRecovery = { ...material, recoveryWrapNonce: randomBytes(12).toString('base64') };
    assert.equal(crypto.matchesRegisteredVaultProfile(signup.kdfMaterial, wrongRecovery), false);
    await assert.rejects(signup.verifyCommittedRoot(wrongRecovery));
    if (!fullCost) await assert.rejects(crypto.unwrapVaultKeyBytesWithMaster(password.trim(), material, accountKey));

    const target = fullCost ? { memoryKib: 66560, iterations: 4, parallelism: 2 }
        : { memoryKib: 2048, iterations: 2, parallelism: 2 };
    const { payload, verifyCommittedRoot } = await crypto.prepareKdfProfileUpgrade(password, material, target, accountKey);
    const committed = { ...material, keyVersion: material.keyVersion + 1,
        vaultKeyWrappedByMaster: payload.newVaultKeyWrappedByMaster, masterWrapNonce: payload.newMasterWrapNonce,
        masterWrapProfile: payload.masterWrapProfile, recoveryWrapProfile: payload.recoveryWrapProfile,
        argon2MemoryKib: target.memoryKib, argon2Iterations: target.iterations, argon2Parallelism: target.parallelism };
    const upgradeBefore = await sample(async () => {
        assert.equal(await crypto.verifyVaultRootUnchanged(password, material, committed, accountKey), true);
    });
    const upgradeAfter = await sample(async () => {
        assert.equal(await verifyCommittedRoot(committed), true);
    });
    if (!fullCost) assert.equal(await crypto.verifyOriginalRecoveryKey(password, recoveryKey, committed, accountKey), true);
    await assert.rejects(verifyCommittedRoot({ ...committed, rootGeneration: committed.rootGeneration + 1 }));
    await assert.rejects(verifyCommittedRoot({ ...committed, masterWrapNonce: material.masterWrapNonce }));
    if (fullCost) console.log(JSON.stringify({ fixtureProfile, target, signupBefore, signupAfter, upgradeBefore, upgradeAfter }));
    console.log('PASS: signup and KDF readbacks authenticate committed bytes, preserve the recovery root and reject altered data.');
}

async function client() {
    const { crypto, generateAccountKey } = await loadClientCrypto();
    const recoveryKey = crypto.generateRecoveryKey();
    const accountKey = generateAccountKey();
    const password = 'Synthetic independent password Ω ' + randomBytes(16).toString('hex');
    const { value: material, ...bootstrap } = await sample(async () => ({
        value: await crypto.createVaultBootstrap(password, recoveryKey, accountKey, profile),
    }));
    const authProof = await sample(async () => {
        assert.ok(await crypto.deriveAuthSecret(password, material.kdfSalt, undefined, accountKey));
    });
    const { value: root, ...unlock } = await sample(async () => ({
        value: await crypto.unwrapVaultKeyBytesWithMaster(password, material, accountKey),
    }));
    const itemEncrypt = [];
    const itemDecrypt = [];
    const itemText = 'synthetic vault note';
    try {
        for (let index = 0; index < 24; index++) {
            const aad = crypto.buildVaultFieldAad({
                itemId: 'fixture-note-' + index, itemType: 'note', fieldName: 'notes',
                encryptionVersion: crypto.VAULT_ITEM_ENCRYPTION_VERSION_AAD,
            });
            let mark = performance.now();
            const { itemKey, envelope } = await crypto.createVaultItemCryptoContext(root);
            const item = await crypto.encryptSecretWithKey(itemText, itemKey, aad);
            itemEncrypt.push(performance.now() - mark);

            mark = performance.now();
            const readKey = await crypto.unwrapVaultItemKeyFromEnvelope(root, envelope);
            assert.equal(await crypto.decryptSecretWithKey(item.ciphertext, item.nonce, readKey, aad), itemText);
            itemDecrypt.push(performance.now() - mark);
        }
    } finally {
        root.fill(0);
    }
    const upgradePreparation = await sample(async () => {
        await crypto.createKdfProfileUpgradePayload(password, material, profile, accountKey);
    });
    const prepared = await sample(async () => {
        return { value: await crypto.prepareRecoveryReset(recoveryKey, password, material, accountKey) };
    });
    const { value: { payload, verifyCommittedRoot }, ...preparation } = prepared;
    const committed = {
        ...material,
        keyVersion: material.keyVersion + 1,
        vaultKeyWrappedByMaster: payload.newVaultKeyWrappedByMaster,
        masterWrapNonce: payload.newMasterWrapNonce,
        masterWrapProfile: payload.masterWrapProfile,
    };
    const before = await sample(async () => {
        assert.equal(await crypto.verifyOriginalRecoveryKey(password, recoveryKey, committed, accountKey), true);
    });
    const after = await sample(async () => {
        assert.equal(await verifyCommittedRoot(committed), true);
    });
    console.log(JSON.stringify({
        profile, bootstrap, authProof, unlock, upgradePreparation,
        itemEncryptMs: percentiles(itemEncrypt), itemDecryptMs: percentiles(itemDecrypt),
        preparation, before, after,
    }));
}

async function workers() {
    // No application, database, credential configuration, or network request.
    if (freemem() < minimumHeadroom) {
        console.log(JSON.stringify({ stoppedBefore: 1, reason: 'host memory headroom' }));
        return;
    }
    process.env.NODE_ENV = 'test';
    for (const prefix of ['AUTH_VERIFIER', 'RECOVERY_VERIFIER']) {
        process.env[prefix + '_PEPPER'] = randomBytes(32).toString('hex');
        process.env[prefix + '_PEPPER_VERSION'] = 'performance-fixture';
        process.env[prefix + '_ARGON2_MEMORY_KIB'] = String(profile.memoryKib);
        process.env[prefix + '_ARGON2_ITERATIONS'] = String(profile.iterations);
        process.env[prefix + '_ARGON2_PARALLELISM'] = String(profile.parallelism);
    }
    const worker = require('../lib/secretHashWorker');
    const proof = randomBytes(32).toString('base64');
    const recoveryHash = await worker.hashRecoveryVerifier(proof);
    const authHash = await worker.hashAuthVerifier(proof);
    const max = Number(process.argv[3] || 25);
    assert.ok([1, 5, 10, 25, 50, 100].includes(max));
    console.log(JSON.stringify({ profile, cores: cpus().length, totalMiB: round(totalmem() / mib), workload: 'isolated hashing worker callers' }));
    const metrics = channel('zerokey.secret-hash.timing');
    for (const concurrency of [1, 5, 10, 25, 50, 100].filter(level => level <= max)) {
        if (freemem() < minimumHeadroom) {
            console.log(JSON.stringify({ stoppedBefore: concurrency, reason: 'host memory headroom' }));
            break;
        }
        const events = [];
        const receive = event => events.push(event);
        metrics.subscribe(receive);
        let busy = 0;
        let failures = 0;
        const durations = { login: [], reset: [] };
        try {
            const observed = await sample(async () => {
                await Promise.all(Array.from({ length: concurrency }, async (_, i) => {
                    const start = performance.now();
                    const kind = i % 2 === 0 ? 'reset' : 'login';
                    try {
                        if (kind === 'reset') {
                            assert.equal(await worker.recoveryHashing.verifyRecoveryVerifier(proof, recoveryHash), true);
                            await worker.recoveryHashing.hashAuthVerifier(randomBytes(32).toString('base64'));
                        } else {
                            assert.equal(await worker.verifyAuthVerifier(proof, authHash), true);
                        }
                        durations[kind].push(performance.now() - start);
                    } catch (error) {
                        if (error.code === 'SECRET_HASH_BUSY') busy++;
                        else failures++;
                    }
                }));
            });
            const completed = durations.login.length + durations.reset.length;
            console.log(JSON.stringify({
                concurrency, completed, busy, failures, throughput: round(completed * 1000 / observed.wallMs),
                loginMs: percentiles(durations.login), resetMs: percentiles(durations.reset),
                queueMs: percentiles(events.map(event => event.queueMs)),
                computeMs: percentiles(events.map(event => event.computeMs)),
                executionMs: percentiles(events.map(event => event.executionMs)),
                maxActiveWorkers: Math.max(0, ...events.map(event => event.activeWorkers)),
                maxQueuedJobs: Math.max(0, ...events.map(event => event.queuedJobs)),
                ...observed,
            }));
            if (busy || failures || observed.minimumFreeMiB < minimumHeadroom / mib) {
                console.log(JSON.stringify({ stoppedAfter: concurrency, reason: 'queue backpressure, worker error, or available memory guard' }));
                break;
            }
        } finally {
            metrics.unsubscribe(receive);
        }
        await delay(300);
    }
}

try {
    if (process.argv[2] === '--client') await client();
    else if (process.argv[2] === '--readbacks') await readbacks();
    else if (process.argv[2] === '--readback-timing') await readbacks(true);
    else if (process.argv[2] === '--workers') await workers();
    else throw new Error('Select --client, --readbacks, --readback-timing or --workers.');
} catch {
    console.error('Synthetic recovery benchmark failed.');
    process.exitCode = 1;
}
