const assert = require('node:assert/strict');
const { setImmediate } = require('node:timers/promises');
const bcrypt = require('bcryptjs');
const { argon2id } = require('@noble/hashes/argon2.js');
const { deriveArgon2id } = require('../lib/argon2Provider');

process.env.AUTH_VERIFIER_PEPPER = process.env.AUTH_VERIFIER_PEPPER || 'authtestpepper-0123456789abcdef';
process.env.RECOVERY_VERIFIER_PEPPER = process.env.RECOVERY_VERIFIER_PEPPER || 'recoverytestpepper-0123456789abcdef';
process.env.HUMAN_CODE_PEPPER = process.env.HUMAN_CODE_PEPPER || 'humancodetestpepper-0123456789abcdef';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'jwtsecrettestpepper-0123456789abcdef';

const {
    ARGON2_HASH_PREFIX,
    hashHumanCode,
    hashAuthVerifier,
    hashRecoveryVerifier,
    verifyHumanCode,
    verifyAuthVerifier,
    verifyRecoveryVerifier,
    authVerifierTransitionStatus,
    classifyAuthVerifier,
    isArgon2Hash,
} = require('../lib/secretHash');
const worker = require('../lib/secretHashWorker');
const { generateRecoveryCodes, hashRecoveryCodes, consumeRecoveryCode } = require('../lib/twoFactor');

function resolvePepper(envName) {
    const fromDedicated = String(process.env[envName] || '').trim();
    if (fromDedicated.length >= 16) return fromDedicated;
    const fallbackJwt = String(process.env.JWT_SECRET || '').trim();
    if (fallbackJwt.length >= 16) return fallbackJwt;
    return `zerokey-${String(envName || 'secret-pepper').toLowerCase()}-dev`;
}

function buildScopedInput(secret, scope, pepperEnvName) {
    return `${scope}\u241f${secret}\u241f${resolvePepper(pepperEnvName)}`;
}

async function checkWorkerCapacity() {
    const pending = Array.from({ length: 18 }, () => worker.verifyHumanCode('', ''));
    try {
        await assert.rejects(worker.verifyHumanCode('', ''), (error) => {
            const response = {
                headers: {},
                set(name, value) { this.headers[name] = value; return this; },
                status(code) { this.statusCode = code; return this; },
                json(body) { this.body = body; return this; },
            };
            assert.equal(worker.respondToSecretHashBusy(response, error), true);
            assert.equal(response.statusCode, 503);
            assert.ok(Number(response.headers['Retry-After']) > 0);
            assert.equal(worker.respondToSecretHashBusy(response, new Error('unrelated')), false);
            return error.code === 'SECRET_HASH_BUSY';
        });
    } finally {
        assert.ok((await Promise.all(pending)).every((result) => result === false));
    }
    assert.equal(await worker.verifyHumanCode('', ''), false, 'worker capacity should recover');
}

async function checkWorkerRecoveryCodes() {
    const [code, nextCode] = generateRecoveryCodes(2);
    const previousHashes = hashRecoveryCodes([code]);
    let finished = false;
    const verification = worker.consumeRecoveryCode(code, previousHashes).then((result) => {
        finished = true;
        return result;
    });
    await setImmediate();
    assert.equal(finished, false, 'the main event loop should continue while a recovery code is verified');
    assert.deepEqual(await verification, { valid: true, nextHashes: [] });
    const nextHashes = await worker.hashRecoveryCodes([nextCode]);
    assert.deepEqual(consumeRecoveryCode(nextCode, nextHashes), { valid: true, nextHashes: [] });
}

async function checkRecoveryIsolation() {
    const recovery = Array.from({ length: 16 }, () => worker.recoveryHashing.verifyRecoveryVerifier('', ''));
    const outcomes = Promise.allSettled(recovery);
    const interactiveResult = await worker.verifyHumanCode('', '');
    assert.equal(interactiveResult, false, 'recovery saturation must leave capacity for interactive calls');
    const results = await outcomes;
    const accepted = results.filter(result => result.status === 'fulfilled');
    assert.ok(accepted.length >= 12 && accepted.length <= 13);
    assert.ok(results.every(result => result.status === 'fulfilled' ? result.value === false
        : result.reason.code === 'SECRET_HASH_BUSY'));
}

async function run() {
    await checkWorkerCapacity();
    await checkWorkerRecoveryCodes();
    await checkRecoveryIsolation();
    const salt = Buffer.from('000102030405060708090a0b0c0d0eff', 'hex');
    const input = '  Synthetic verifier α𐐷  ';
    const options = { m: 1025, t: 3, p: 2, dkLen: 32, version: 19 };
    assert.deepEqual(Buffer.from(deriveArgon2id(input, salt, options)), Buffer.from(argon2id(input, salt, options)));
    const secret = 'Share-Code-9482';
    const wrongSecret = 'Share-Code-0000';

    const hashed = hashHumanCode(secret);
    assert.ok(hashed.startsWith(`${ARGON2_HASH_PREFIX}$`), 'argon2 hash prefix missing');
    assert.equal(isArgon2Hash(hashed), true, 'argon2 hash detection failed');
    assert.equal(await verifyHumanCode(secret, hashed), true, 'argon2 verification should pass');
    assert.equal(await verifyHumanCode(wrongSecret, hashed), false, 'argon2 verification should fail for wrong secret');

    // Legacy compatibility: existing bcrypt records should still validate.
    const legacyRawBcryptHash = await bcrypt.hash(secret, 8);
    assert.equal(await verifyHumanCode(secret, legacyRawBcryptHash), true, 'legacy bcrypt verification should pass');
    assert.equal(await verifyHumanCode(wrongSecret, legacyRawBcryptHash), false, 'legacy bcrypt wrong secret should fail');

    const authVerifier = hashAuthVerifier(secret);
    assert.ok(authVerifier.startsWith(`${ARGON2_HASH_PREFIX}$`), 'auth verifier argon2 hash prefix missing');
    assert.equal(isArgon2Hash(authVerifier), true, 'auth verifier argon2 hash detection failed');
    assert.equal(await verifyAuthVerifier(secret, authVerifier), true, 'auth verifier should pass');
    assert.equal(await verifyAuthVerifier(wrongSecret, authVerifier), false, 'auth verifier wrong secret should fail');
    const originalAuthPepper = process.env.AUTH_VERIFIER_PEPPER;
    const originalAuthLegacyPeppers = process.env.AUTH_VERIFIER_LEGACY_PEPPERS;
    process.env.AUTH_VERIFIER_PEPPER = 'rotatedauthtestpepper-0123456789abcdef';
    process.env.AUTH_VERIFIER_LEGACY_PEPPERS = originalAuthPepper;
    assert.equal(await verifyAuthVerifier(secret, authVerifier), true, 'auth verifier should support legacy pepper fallback');
    assert.equal(await verifyAuthVerifier(wrongSecret, authVerifier), false, 'auth verifier legacy pepper wrong secret should fail');
    process.env.AUTH_VERIFIER_PEPPER = originalAuthPepper;
    process.env.AUTH_VERIFIER_LEGACY_PEPPERS = originalAuthLegacyPeppers || '';
    const legacyAuthScopedBcryptHash = await bcrypt.hash(
        buildScopedInput(secret, 'auth-verifier', 'AUTH_VERIFIER_PEPPER'),
        8
    );
    assert.equal(await verifyAuthVerifier(secret, legacyAuthScopedBcryptHash), true, 'auth verifier should support legacy scoped bcrypt');
    assert.equal(await verifyAuthVerifier(secret, legacyRawBcryptHash), true, 'auth verifier should support legacy raw bcrypt');
    const encryptionPepper = require('../lib/secretSecurity').generateSecret;
    process.env.AUTH_VERIFIER_PEPPER = encryptionPepper();
    process.env.AUTH_VERIFIER_PEPPER_VERSION = 'previous-fixture';
    const taggedLegacy = hashAuthVerifier(secret);
    const bcryptLegacy = await bcrypt.hash(buildScopedInput(secret, 'auth-verifier', 'AUTH_VERIFIER_PEPPER'), 8);
    process.env.AUTH_VERIFIER_PREVIOUS_PEPPER = process.env.AUTH_VERIFIER_PEPPER;
    process.env.AUTH_VERIFIER_PEPPER = encryptionPepper();
    process.env.AUTH_VERIFIER_PEPPER_VERSION = 'active-fixture';
    process.env.AUTH_VERIFIER_PEPPER_PREVIOUS_VERSION = 'previous-fixture';
    process.env.AUTH_VERIFIER_PREVIOUS_PEPPER_UNTIL = new Date(Date.now() + 60_000).toISOString();
    const active = hashAuthVerifier(secret);
    assert.equal(authVerifierTransitionStatus(), 'active');
    assert.equal(classifyAuthVerifier(active), 'current');
    assert.equal(classifyAuthVerifier(taggedLegacy), 'olderVersion');
    assert.equal(classifyAuthVerifier(bcryptLegacy), 'legacyBcrypt');
    assert.equal(await verifyAuthVerifier(secret, taggedLegacy), true);
    assert.equal(await verifyAuthVerifier(secret, bcryptLegacy), true);
    assert.equal(await verifyAuthVerifier(wrongSecret, taggedLegacy), false);
    process.env.AUTH_VERIFIER_PREVIOUS_PEPPER_UNTIL = new Date(Date.now() - 1000).toISOString();
    assert.equal(authVerifierTransitionStatus(), 'expired');
    assert.equal(await verifyAuthVerifier(secret, taggedLegacy), false);
    assert.equal(await verifyAuthVerifier(secret, bcryptLegacy), false);
    assert.equal(await verifyAuthVerifier(secret, active), true);

    const recoveryVerifier = hashRecoveryVerifier(secret);
    assert.ok(recoveryVerifier.startsWith(`${ARGON2_HASH_PREFIX}$`), 'recovery verifier argon2 hash prefix missing');
    assert.equal(isArgon2Hash(recoveryVerifier), true, 'recovery verifier argon2 hash detection failed');
    assert.equal(await verifyRecoveryVerifier(secret, recoveryVerifier), true, 'recovery verifier should pass');
    assert.equal(await verifyRecoveryVerifier(wrongSecret, recoveryVerifier), false, 'recovery verifier wrong secret should fail');
    const originalRecoveryPepper = process.env.RECOVERY_VERIFIER_PEPPER;
    const originalRecoveryLegacyPeppers = process.env.RECOVERY_VERIFIER_LEGACY_PEPPERS;
    process.env.RECOVERY_VERIFIER_PEPPER = 'rotatedrecoverytestpepper-0123456789abcdef';
    process.env.RECOVERY_VERIFIER_LEGACY_PEPPERS = originalRecoveryPepper;
    assert.equal(await verifyRecoveryVerifier(secret, recoveryVerifier), true, 'recovery verifier should support legacy pepper fallback');
    assert.equal(await verifyRecoveryVerifier(wrongSecret, recoveryVerifier), false, 'recovery verifier legacy pepper wrong secret should fail');
    process.env.RECOVERY_VERIFIER_PEPPER = originalRecoveryPepper;
    process.env.RECOVERY_VERIFIER_LEGACY_PEPPERS = originalRecoveryLegacyPeppers || '';
    const legacyRecoveryScopedBcryptHash = await bcrypt.hash(
        buildScopedInput(secret, 'recovery-verifier', 'RECOVERY_VERIFIER_PEPPER'),
        8
    );
    assert.equal(await verifyRecoveryVerifier(secret, legacyRecoveryScopedBcryptHash), true, 'recovery verifier should support legacy scoped bcrypt');
    assert.equal(await verifyRecoveryVerifier(secret, legacyRawBcryptHash), true, 'recovery verifier should support legacy raw bcrypt');

    console.log('PASS: secret hash checks verified');
}

run().catch((error) => {
    console.error(`FAIL: ${error.stack || error.message}`);
    process.exitCode = 1;
});


