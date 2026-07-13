const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');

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
    isArgon2Hash,
} = require('../lib/secretHash');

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

async function run() {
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


