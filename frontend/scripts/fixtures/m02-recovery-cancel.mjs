import assert from 'node:assert/strict';
import { basename } from 'node:path';
import overlap from '../../../backend/tests/fixtures/m02-session-overlap.js';
import { attachReadbackWorker } from './m02-website-harness.mjs';
import { prepareRecoveryFixture } from './m02-recovery-readback.mjs';

export async function runCancelledRecovery(tools) {
    try {
        return await exerciseCancellation(tools);
    } catch (error) {
        // Never emit Axios config, profile or credential values.
        console.error('Recovery cancellation failed', error.name, error.stack?.match(/m02-[a-z-]+[.]mjs:[0-9]+/g));
        throw error;
    }
}

async function exerciseCancellation(tools) {
    const { prisma, grant, request } = tools;
    const { app, built, database, owner, device, where, challenge, reset, begin,
        oldPhrase, nextPhrase, accountKey, oldKey, nextKey, initial } = await prepareRecoveryFixture(tools);
    const cancelFirst = database === 'sqlite';
    await grant(owner, 'recovery_settings_change');
    const cancel = code => request(owner, 'POST', '/api/auth/recovery/cancel-active', code, {});
    const snapshot = () => prisma.user.findUniqueOrThrow({
        where: { id: owner.userId },
        select: { passwordHash: true, recoveryHash: true, kdfMaterial: true, keyEnvelope: true },
    });
    const before = await snapshot();
    const transport = app.axios.defaults.adapter;
    const worker = attachReadbackWorker(built);
    const calls = [];
    let committed;
    try {
        app.axios.defaults.adapter = async config => {
            calls.push(config.url);
            assert.equal(config.url, reset);
            assert.equal(config.method, 'post');
            assert.ok(config.signal && !config.signal.aborted);
            assert.equal(calls.length, 1);
            const body = JSON.parse(config.data);
            assert.ok(body.recoveryResetChallengeId === challenge);
            const submit = code => request(device, 'POST', reset, code, body);
            if (cancelFirst) {
                // Settings cancels after Login has read a valid challenge.
                const [denied, cancelled] = await overlap.interleave(prisma.loginTwoFactorChallenge, 'findUnique',
                    (args, row) => args.where.id === challenge && row?.consumedAt === null,
                    () => cancel(200), () => submit(409));
                assert.deepEqual(cancelled, { ok: true, cancelledChallenges: 1 });
                assert.equal(denied.error, 'Account recovery state changed. Restart recovery.');
                throw new app.axios.AxiosError('Conflict', 'ERR_BAD_REQUEST', config, undefined,
                    { status: 409, data: denied, headers: {}, config });
            }
            // Here Settings has checked its grant but the completed reset
            // revokes its session before it can cancel.
            const [denied, saved] = await overlap.interleave(prisma.stepUpChallenge, 'findFirst',
                (args, row) => args.where.sessionId === owner.sessionId && row?.action === 'grant:recovery_settings_change:totp',
                () => submit(200), () => cancel(401));
            assert.ok(denied.error);
            committed = saved.kdfMaterial;
            assert.ok(committed);
            worker.browser.dispatchEvent(new Event('pagehide'));
            assert.equal(config.signal.aborted, true);
            return { status: 200, data: saved, headers: {}, config };
        };
        if (cancelFirst) {
            await assert.rejects(begin(), error => app.axios.isAxiosError(error) && error.response?.status === 409);
        } else {
            await assert.rejects(begin(), /recovery change could not be confirmed/);
        }
        assert.deepEqual(calls, [reset]);
        assert.equal(worker.loads, 1);
        assert.equal(worker.threads.size, 0);
        assert.equal(worker.stops.length, 1);
        assert.deepEqual(worker.phases, []);
    } finally {
        app.axios.defaults.adapter = transport;
        await worker.close();
    }

    const after = await snapshot();
    const challengeRow = await prisma.loginTwoFactorChallenge.findUniqueOrThrow({ where: { id: challenge } });
    assert.ok(challengeRow.consumedAt);
    assert.equal(await prisma.userSession.count({ where: { ...where, revokedAt: null } }), Number(cancelFirst));
    if (cancelFirst) {
        assert.deepEqual(after, before);
        assert.ok(await app.verifyOriginalRecoveryKey(oldPhrase, oldKey, initial, accountKey));
    } else {
        assert.equal(after.kdfMaterial.keyVersion, initial.keyVersion + 1);
        assert.equal(after.kdfMaterial.vaultKeyWrappedByMaster, committed.vaultKeyWrappedByMaster);
        assert.equal(after.keyEnvelope.wrappedRootKeyByRecovery, committed.vaultKeyWrappedByRecovery);
        assert.ok(await app.verifyVaultRootUnchanged(nextPhrase, initial, committed, accountKey, oldPhrase));
        assert.ok(await app.verifyOriginalRecoveryKey(nextPhrase, nextKey, committed, accountKey));
    }
    for (const [eventType, type, count] of [
        ['recovery_reset_cancelled', 'recovery_reset_cancelled', Number(cancelFirst)],
        ['recovery_reset_success', 'recovery_reset_completed', Number(!cancelFirst)],
    ]) {
        assert.equal(await prisma.recoveryAuditLog.count({ where: { ...where, eventType } }), count);
        assert.equal(await prisma.activityEvent.count({ where: { ...where, action: eventType } }), count);
        assert.equal(await prisma.notification.count({ where: { ...where, type } }), count);
    }
    const changes = await prisma.activityEvent.findMany({ where: { ...where, action: 'recovery_settings_changed' } });
    assert.equal(changes.length, Number(cancelFirst));
    if (cancelFirst) {
        const details = JSON.parse(changes[0].metadataJson);
        assert.equal(details.changeType, 'recovery_reset_cancelled');
        assert.equal(details.scope, 'all');
        assert.equal(details.cancelledChallenges, 1);
    }
    return { winner: cancelFirst ? 'cancel' : 'reset', cancelStatus: cancelFirst ? 200 : 401,
        resetStatus: cancelFirst ? 409 : 200, pageHidden: !cancelFirst, resetAttempts: calls.length,
        extraUnlocks: 0, callerResolved: false, challengeConsumed: true, rootPreserved: true,
        activeSessions: Number(cancelFirst), workerPhases: worker.phases, workersStopped: worker.stops.length,
        stage: basename(built.output), versions: built.versions, hashes: built.hashes, browser: false };
}
