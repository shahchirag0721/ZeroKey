const { assertDisposableSqliteTarget } = require('../lib/disposableTestDatabase');
try {
    assertDisposableSqliteTarget();
} catch {
    console.error('Test seeding requires a verified disposable SQLite database.');
    process.exit(1);
}

const TEST_ACCOUNT = {
    email: process.env.TEST_ACCOUNT_EMAIL,
    masterPassword: process.env.TEST_ACCOUNT_MASTER_PASSWORD,
    recoveryKey: process.env.TEST_ACCOUNT_RECOVERY_KEY,
};
if (Object.values(TEST_ACCOUNT).some((value) => !value?.trim())) {
    console.error('Set TEST_ACCOUNT_EMAIL, TEST_ACCOUNT_MASTER_PASSWORD, and TEST_ACCOUNT_RECOVERY_KEY to seed an isolated test account.');
    process.exit(1);
}

const crypto = require('node:crypto');
const { argon2idAsync } = require('@noble/hashes/argon2.js');
const prisma = require('../prisma/client');
const { normalizeEmail } = require('../lib/security');
const { createAccount } = require('../lib/accountIdentity');
const { hashAuthVerifier, hashRecoveryVerifier } = require('../lib/secretHash');
const { buildFingerprintIdentity, generateFingerprintPhrase } = require('../security/fingerprint');

const KEY_LENGTH_BYTES = 32;
const SALT_LENGTH_BYTES = 16;
const NONCE_LENGTH_BYTES = 12;

const AUTH_PROFILE = {
    memoryKib: 32 * 1024,
    iterations: 2,
    parallelism: 1,
};

const WRAP_PROFILE = {
    memoryKib: 64 * 1024,
    iterations: 3,
    parallelism: 1,
};

function toBase64(bytes) {
    return Buffer.from(bytes).toString('base64');
}

async function deriveArgon2Bytes(secret, saltBytes, profile) {
    const bytes = await argon2idAsync(secret, saltBytes, {
        t: profile.iterations,
        m: profile.memoryKib,
        p: profile.parallelism,
        dkLen: KEY_LENGTH_BYTES,
        maxmem: 2 ** 32 - 1,
        asyncTick: 10,
        version: 0x13,
    });
    return Buffer.from(bytes);
}

async function deriveAuthSecret(masterPassword, authSaltBase64) {
    const authSalt = Buffer.from(authSaltBase64, 'base64');
    const authBytes = await deriveArgon2Bytes(masterPassword, authSalt, AUTH_PROFILE);
    return toBase64(authBytes);
}

function buildRecoverySalt(normalizedEmail) {
    return new TextEncoder().encode(`recovery:${normalizedEmail}:zerokey:v2`);
}

async function deriveRecoverySecretForEmail(recoveryKey, normalizedEmail) {
    const bytes = await argon2idAsync(recoveryKey, buildRecoverySalt(normalizedEmail), {
        t: AUTH_PROFILE.iterations,
        m: AUTH_PROFILE.memoryKib,
        p: AUTH_PROFILE.parallelism,
        dkLen: KEY_LENGTH_BYTES,
        maxmem: (2 ** 32) - 1,
        asyncTick: 10,
        version: 19,
    });
    return Buffer.from(bytes).toString('base64');
}

function encryptWithAesGcm(plaintextBytes, keyBytes) {
    const nonce = crypto.randomBytes(NONCE_LENGTH_BYTES);
    const cipher = crypto.createCipheriv('aes-256-gcm', keyBytes, nonce);
    const ciphertext = Buffer.concat([cipher.update(plaintextBytes), cipher.final()]);
    const authTag = cipher.getAuthTag();
    return {
        ciphertext: toBase64(Buffer.concat([ciphertext, authTag])),
        nonce: toBase64(nonce),
    };
}

async function createKdfMaterial(masterPassword, recoveryKey) {
    const kdfSalt = crypto.randomBytes(SALT_LENGTH_BYTES);
    const vaultKey = crypto.randomBytes(KEY_LENGTH_BYTES);

    const [masterWrapKey, recoveryWrapKey] = await Promise.all([
        deriveArgon2Bytes(masterPassword, kdfSalt, WRAP_PROFILE),
        deriveArgon2Bytes(recoveryKey, kdfSalt, WRAP_PROFILE),
    ]);

    const wrappedByMaster = encryptWithAesGcm(vaultKey, masterWrapKey);
    const wrappedByRecovery = encryptWithAesGcm(vaultKey, recoveryWrapKey);

    return {
        kdfAlgorithm: 'argon2id',
        kdfSalt: toBase64(kdfSalt),
        argon2MemoryKib: WRAP_PROFILE.memoryKib,
        argon2Iterations: WRAP_PROFILE.iterations,
        argon2Parallelism: WRAP_PROFILE.parallelism,
        vaultKeyWrappedByMaster: wrappedByMaster.ciphertext,
        masterWrapNonce: wrappedByMaster.nonce,
        vaultKeyWrappedByRecovery: wrappedByRecovery.ciphertext,
        recoveryWrapNonce: wrappedByRecovery.nonce,
        keyVersion: 1,
    };
}

async function run() {
    const normalizedEmail = normalizeEmail(TEST_ACCOUNT.email);

    const material = await createKdfMaterial(TEST_ACCOUNT.masterPassword, TEST_ACCOUNT.recoveryKey);
    const authSecret = await deriveAuthSecret(TEST_ACCOUNT.masterPassword, material.kdfSalt);
    const recoverySecret = await deriveRecoverySecretForEmail(TEST_ACCOUNT.recoveryKey, normalizedEmail);
    const [passwordHash, recoveryHash] = await Promise.all([
        Promise.resolve(hashAuthVerifier(authSecret)),
        Promise.resolve(hashRecoveryVerifier(recoverySecret)),
    ]);

    const id = crypto.randomUUID();
    const fingerprintPhrase = generateFingerprintPhrase(buildFingerprintIdentity(id, material.kdfSalt));
    await createAccount(prisma, {
        email: normalizedEmail,
        data: {
            id,
            passwordHash,
            recoveryHash,
            fingerprintPhrase,
            kdfMaterial: { create: material },
        },
    });

    console.log('Disposable test account created.');
}

run()
    .catch(() => {
        console.error('Disposable fixture account could not be created.');
        process.exitCode = 1;
    })
    .finally(async () => {
        await prisma.$disconnect();
    });
