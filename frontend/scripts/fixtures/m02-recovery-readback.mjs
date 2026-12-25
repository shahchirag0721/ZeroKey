import assert from 'node:assert/strict';
import { basename } from 'node:path';
import target from '../../../backend/tests/fixtures/m02-target.js';
import verifier from '../../../backend/lib/secretHash.js';
import { matchesVaultProfileReadback } from '../../../backend/lib/vaultProfileContract.mjs';
import { attachReadbackWorker, buildClientFixture } from './m02-website-harness.mjs';

export async function runRecoveryReadback(tools) {
    try {
        return await exerciseRecovery(tools);
    } catch (error) {
        // No payloads, verifiers, Axios configs or database values in test output.
        console.error('Recovery fixture failed', error.name, error.stack?.match(/m02-[a-z-]+[.]mjs:[0-9]+/g));
        throw error;
    }
}

export async function prepareRecoveryFixture({ prisma, actor, request }) {
    const database = await target.assertScenarioTarget(prisma);
    const { built, app } = await buildClientFixture('recovery');
    const label = 'website-recovery';
    const owner = await actor(label);
    const where = { userId: owner.userId };
    const email = label + '@example.test';
    const device = { headers: { 'content-type': 'application/json', 'x-device-id': label + '-new' } };
    const accountKey = app.generateAccountKey();
    const oldPhrase = 'Synthetic original e\u0301 \u9375';
    const nextPhrase = '  Synthetic replacement e\u0301 \u{1f511}\u3000';
    const oldKey = app.generateRecoveryKey();
    const nextKey = app.generateRecoveryKey();
    const { kdfMaterial: initial } = await app.prepareVaultBootstrap(oldPhrase, oldKey, accountKey,
        { memoryKib: 1025, iterations: 1, parallelism: 1 });
    const recoverySecret = await app.deriveRecoverySecret(oldKey, email);
    const recoveryHash = await verifier.hashRecoveryVerifier(recoverySecret);
    const originalProof = await app.deriveAuthSecret(oldPhrase, initial.kdfSalt, undefined, accountKey);
    const passwordHash = await verifier.hashAuthVerifier(originalProof);
    await prisma.user.update({ where: { id: owner.userId }, data: { passwordHash, recoveryHash } });
    await prisma.userKdfMaterial.create({ data: {
        ...where, ...initial, masterWrapProfile: JSON.stringify(initial.masterWrapProfile),
        recoveryWrapProfile: JSON.stringify(initial.recoveryWrapProfile),
    } });

    const unlock = '/api/auth/recovery/unlock';
    const reset = '/api/auth/recovery/reset';
    const opened = await request(device, 'POST', unlock, 200, { email, recoverySecret });
    const previous = opened.kdfMaterial;
    assert.ok(matchesVaultProfileReadback(initial, previous));
    const challenge = opened.recoveryResetChallengeId;
    assert.ok(challenge);
    const prepared = await app.prepareRecoveryReset(oldKey, nextPhrase, previous, accountKey, nextKey);
    const newAuthSecret = await app.deriveAuthSecret(nextPhrase, opened.authSalt || previous.kdfSalt,
        app.resolveSafeAuthArgon2Profile(opened), accountKey);
    const newRecoverySecret = await app.deriveRecoverySecret(nextKey, email);
    const begin = () => app.withWebsiteVaultReadback(AbortSignal.timeout(120000), (selected, signal) => {
        assert.ok(selected);
        return app.commitRecoveryReset({
            email, recoverySecret, recoveryResetChallengeId: challenge, newAuthSecret,
            newRecoverySecret, previous, prepared, signal,
        }, undefined, selected);
    });
    return { app, built, database, owner, device, where, challenge, reset, unlock, begin, email,
        oldPhrase, nextPhrase, accountKey, oldKey, nextKey, initial, recoverySecret, newRecoverySecret, newAuthSecret };
}

async function exerciseRecovery(tools) {
    const { prisma, request } = tools;
    const { app, built, database, owner, device, where, challenge, reset, unlock, begin, email,
        oldPhrase, nextPhrase, accountKey, oldKey, nextKey, initial, recoverySecret, newRecoverySecret, newAuthSecret } =
        await prepareRecoveryFixture(tools);
    const changedReply = database === 'postgresql';
    const calls = [];
    let committed;
    let reread;
    const transport = app.axios.defaults.adapter;
    const worker = attachReadbackWorker(built);
    try {
        app.axios.defaults.adapter = async config => {
            const { method, url, signal } = config;
            assert.equal(method, 'post');
            assert.equal(config.timeout, app.RECOVERY_REQUEST_TIMEOUT_MS);
            assert.ok(signal && !signal.aborted);
            const body = JSON.parse(config.data);
            calls.push(url);
            assert.equal(body.email, email);
            if (url === reset) {
                assert.equal(calls.length, 1);
                assert.ok(body.recoverySecret === recoverySecret && body.newRecoverySecret === newRecoverySecret);
                assert.ok(body.newPassword === newAuthSecret && body.recoveryResetChallengeId === challenge);
                for (const secret of [oldPhrase, nextPhrase, accountKey, oldKey, nextKey]) {
                    assert.ok(!config.data.includes(secret));
                }
                const result = await request(device, 'POST', reset, 200, body);
                committed = result.kdfMaterial;
                // The reconciliation unlock prunes consumed challenges.
                const consumed = await prisma.loginTwoFactorChallenge.findUniqueOrThrow({ where: { id: challenge } });
                assert.ok(consumed.consumedAt);
                // Drop the reply only after the real local transaction has succeeded.
                throw new app.axios.AxiosError('Synthetic lost response', 'ECONNRESET', config);
            }
            assert.equal(url, unlock);
            assert.deepEqual(Object.keys(body).sort(), ['email', 'recoverySecret']);
            assert.ok(body.recoverySecret === newRecoverySecret && body.recoverySecret !== recoverySecret);
            const data = await request(device, 'POST', unlock, 200, body);
            assert.deepEqual(data.kdfMaterial, committed);
            assert.ok(data.recoveryResetChallengeId && data.recoveryResetChallengeId !== challenge);
            reread = structuredClone(data.kdfMaterial);
            if (changedReply) data.kdfMaterial.recoveryWrapProfile.generation++;
            return { data, status: 200, headers: {}, config };
        };
        const operation = begin();
        if (changedReply) {
            await assert.rejects(operation, /recovery change could not be confirmed/);
            assert.deepEqual(worker.phases, [0]);
        } else {
            const accepted = await operation;
            assert.ok(matchesVaultProfileReadback(committed, accepted));
            assert.ok([accepted, accepted.masterWrapProfile, accepted.recoveryWrapProfile].every(Object.isFrozen));
            assert.deepEqual(worker.phases, [0, 1]);
        }
        assert.deepEqual(calls, [reset, unlock]);
        assert.equal(worker.loads, 1);
        assert.equal(worker.threads.size, 0);
        assert.equal(worker.stops.length, 1);
    } finally {
        app.axios.defaults.adapter = transport;
        await worker.close();
    }

    assert.equal(reread.keyVersion, initial.keyVersion + 1);
    assert.equal(reread.rootGeneration, initial.rootGeneration);
    assert.equal(reread.masterWrapProfile.generation, initial.masterWrapProfile.generation + 1);
    assert.equal(reread.recoveryWrapProfile.generation, initial.recoveryWrapProfile.generation + 1);
    assert.ok(await app.verifyVaultRootUnchanged(nextPhrase, initial, reread, accountKey, oldPhrase));
    assert.ok(await app.verifyOriginalRecoveryKey(nextPhrase, nextKey, reread, accountKey));
    await assert.rejects(app.verifyOriginalRecoveryKey(nextPhrase, oldKey, reread, accountKey), { name: 'OperationError' });
    const saved = await prisma.user.findUniqueOrThrow({ where: { id: owner.userId }, include: { keyEnvelope: true } });
    assert.ok(await verifier.verifyAuthVerifier(newAuthSecret, saved.passwordHash));
    assert.equal(saved.keyEnvelope.wrappedRootKeyByRecovery, reread.vaultKeyWrappedByRecovery);
    assert.equal(saved.keyEnvelope.wrappedRootKeyByUnlock, reread.vaultKeyWrappedByMaster);
    assert.equal(await prisma.loginTwoFactorChallenge.findUnique({ where: { id: challenge } }), null);
    assert.equal(await prisma.userSession.count({ where: { ...where, revokedAt: null } }), 0);
    const denied = await request(device, 'POST', unlock, 400, { email, recoverySecret });
    assert.ok(!denied.kdfMaterial && !denied.recoveryResetChallengeId);
    return { lostAcknowledgement: true, changedReply, resetPosts: 1, unlockPosts: 3, rootPreserved: true,
        challengeConsumedThenPruned: true, activeSessions: 0, oldRecoveryRejected: true, accepted: !changedReply,
        workerPhases: worker.phases, workersStopped: worker.stops.length, stage: basename(built.output),
        versions: built.versions, hashes: built.hashes, browser: false };
}
