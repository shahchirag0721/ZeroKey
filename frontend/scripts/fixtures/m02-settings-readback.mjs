import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { basename, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import target from '../../../backend/tests/fixtures/m02-target.js';
import verifier from '../../../backend/lib/secretHash.js';
import { matchesVaultProfileReadback } from '../../../backend/lib/vaultProfileContract.mjs';
import { attachReadbackWorker } from './m02-website-harness.mjs';

// Exercise the Settings caller, compiled worker, real loopback HTTP handlers and
// disposable store in one operation. No secrets or records leave this process
// except the normal API payload sent to the attested loopback fixture.
export async function runSettingsReadback(tools) {
    try {
        return await exerciseSettings(tools);
    } catch (error) {
        // Keep request data, database responses and credentials out of logs.
        const lines = error.stack?.match(/m02-[a-z-]+[.]mjs:[0-9]+/g);
        console.error('Settings fixture failed', error.name, lines);
        throw error;
    }
}

async function exerciseSettings({ prisma, actor, grant, request }) {
    const database = await target.assertScenarioTarget(prisma);
    const changedReply = database === 'postgresql';
    const builder = fileURLToPath(new URL('./m02-website-harness.mjs', import.meta.url));
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) =>
        /^(?:PATH|SYSTEMROOT|WINDIR|TEMP|TMP|TMPDIR|HOME|USERPROFILE|LOCALAPPDATA|APPDATA|SYSTEMDRIVE|COMSPEC|PATHEXT)$/i.test(name)));
    const built = JSON.parse(execFileSync(process.execPath, ['--max-old-space-size=192', builder, '--settings'], {
        encoding: 'utf8', env: { ...env, GOMAXPROCS: '1' }, timeout: 60000, windowsHide: true,
    }));
    const { output, versions, hashes } = built;
    const app = await import(pathToFileURL(join(output, 'entry.mjs')));
    const owner = await actor('settings-upgrade');
    const where = { userId: owner.userId };
    const phrase = '  Synthetic e\u0301 \u9375 \u{1f511}\u3000';
    const recovery = 'ABCDEF-GHJKLM-NPQRST-UVWXYZ';
    const accountKey = app.generateAccountKey();
    const prepared = await app.prepareVaultBootstrap(phrase, recovery, accountKey,
        { memoryKib: 1025, iterations: 1, parallelism: 1 });
    const previous = prepared.kdfMaterial;
    const proof = await app.deriveAuthSecret(phrase, previous.kdfSalt, undefined, accountKey);
    const passwordHash = await verifier.hashAuthVerifier(proof);
    await prisma.user.update({ where: { id: owner.userId }, data: { passwordHash } });
    await prisma.userKdfMaterial.create({ data: {
        ...where, ...previous, masterWrapProfile: JSON.stringify(previous.masterWrapProfile),
        recoveryWrapProfile: JSON.stringify(previous.recoveryWrapProfile),
    } });
    await grant(owner, 'upgrade_kdf_profile');

    const status = '/api/auth/kdf/profile/status';
    const upgrade = '/api/auth/kdf/profile/upgrade';
    const calls = [];
    const writes = [];
    let committed;
    let reread;
    const transport = app.axios.defaults.adapter;
    const globals = new Map(['localStorage', 'location'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
    const worker = attachReadbackWorker(built);
    try {
        // Select the normal local Noble provider for the KDF. Only the profile
        // verifier is a Node-hosted website worker in this test.
        Object.defineProperty(globalThis, 'location', { configurable: true, value: { protocol: 'file:' } });
        Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
            setItem(key, value) {
                writes.push({ key, material: JSON.parse(value), phases: [...worker.phases] });
            },
        } });
        worker.browser.document = { cookie: 'zk_csrf=' + owner.headers['x-csrf-token'] };
        app.axios.defaults.adapter = async config => {
            const { method, url, signal } = config;
            assert.ok(signal && !signal.aborted);
            calls.push(method + ' ' + url);
            if (method === 'get') {
                assert.equal(url, status);
                const data = await request(owner, 'GET', status, 200);
                if (committed) {
                    assert.deepEqual(data.kdfMaterial, committed);
                    reread = structuredClone(data.kdfMaterial);
                    if (changedReply) data.kdfMaterial.keyVersion++;
                }
                return { data, status: 200, headers: {}, config };
            }
            assert.equal(method, 'post');
            assert.equal(url, upgrade);
            assert.equal(committed, undefined);
            const body = JSON.parse(config.data);
            assert.ok(body.currentPassword === proof);
            assert.deepEqual(Object.keys(body).sort(), ['currentPassword', 'expectedKeyVersion', 'expectedRootGeneration',
                'masterWrapProfile', 'newMasterWrapNonce', 'newVaultKeyWrappedByMaster', 'targetArgonProfileVersion']);
            const result = await request(owner, 'POST', upgrade, 200, body);
            assert.equal(result.upgraded, true);
            committed = result.kdfMaterial;
            // The transaction has already succeeded. Simulate only loss of its acknowledgement.
            throw new app.axios.AxiosError('Synthetic lost response', 'ECONNRESET', config);
        };
        const operation = app.withWebsiteVaultReadback(AbortSignal.timeout(90000), (selected, signal) => {
            assert.ok(selected);
            return app.upgradeKdfProfile(phrase, accountKey, signal, selected);
        });
        if (changedReply) {
            await assert.rejects(operation, /upgraded profile did not pass vault verification/);
            assert.equal(writes.length, 0);
            assert.deepEqual(worker.phases, [0]);
        } else {
            assert.equal(await operation, true);
            assert.equal(writes.length, 1);
            assert.equal(writes[0].key, 'zerokey_vault_kdf_material');
            assert.ok(matchesVaultProfileReadback(committed, writes[0].material));
            assert.deepEqual(writes[0].phases, [0, 1]);
            assert.deepEqual(worker.phases, [0, 1]);
        }
        assert.deepEqual(calls, ['get ' + status, 'post ' + upgrade, 'get ' + status]);
        assert.equal(worker.loads, 1);
        assert.equal(worker.threads.size, 0);
        assert.equal(worker.stops.length, 1);
        assert.equal(reread.keyVersion, previous.keyVersion + 1);
        assert.equal(reread.rootGeneration, previous.rootGeneration);
        assert.equal(reread.masterWrapProfile.generation, previous.masterWrapProfile.generation + 1);
        assert.deepEqual(reread.recoveryWrapProfile, previous.recoveryWrapProfile);
        assert.equal(reread.vaultKeyWrappedByRecovery, previous.vaultKeyWrappedByRecovery);
        assert.equal(reread.recoveryWrapNonce, previous.recoveryWrapNonce);
        assert.ok(await prepared.verifyCommittedRoot(previous));
        assert.ok(await app.verifyOriginalRecoveryKey(phrase, recovery, reread, accountKey));
        const saved = await prisma.userKdfMaterial.findUniqueOrThrow({ where });
        const envelope = await prisma.userKeyEnvelope.findUniqueOrThrow({ where });
        assert.equal(saved.keyVersion, reread.keyVersion);
        assert.equal(saved.vaultKeyWrappedByMaster, reread.vaultKeyWrappedByMaster);
        assert.equal(envelope.wrappedRootKeyByUnlock, saved.vaultKeyWrappedByMaster);
        assert.equal(envelope.wrappedRootKeyByRecovery, previous.vaultKeyWrappedByRecovery);
        return { lostAcknowledgement: true, changedReply, posts: 1, statusReads: 2, cacheWrites: writes.length,
            verifiedRecovery: true, workerPhases: worker.phases, workersStopped: worker.stops.length,
            target: { memoryKib: saved.argon2MemoryKib, iterations: saved.argon2Iterations, parallelism: saved.argon2Parallelism },
            stage: basename(output), versions, hashes, browser: false };
    } finally {
        app.axios.defaults.adapter = transport;
        for (const [key, descriptor] of globals) {
            if (descriptor) Object.defineProperty(globalThis, key, descriptor);
            else delete globalThis[key];
        }
        await worker.close();
    }
}
