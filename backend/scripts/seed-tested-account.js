require('dotenv').config();
const crypto = require('node:crypto');
const { argon2idAsync } = require('@noble/hashes/argon2.js');
const prisma = require('../prisma/client');
const { normalizeEmail, hashEmailLookup, encryptEmail } = require('../lib/security');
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

const TEST_ACCOUNT = {
    email: process.env.TEST_ACCOUNT_EMAIL || 'tested@example.com',
    masterPassword: process.env.TEST_ACCOUNT_MASTER_PASSWORD || 'Tested@123456',
    recoveryKey: process.env.TEST_ACCOUNT_RECOVERY_KEY || 'TST001-REC001-KEY001-KEEP01',
};
const SHOULD_PRINT_SECRETS = String(process.env.SHOW_TEST_ACCOUNT_SECRETS || '').trim() === '1';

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
    const emailLookupHash = hashEmailLookup(normalizedEmail);

    const material = await createKdfMaterial(TEST_ACCOUNT.masterPassword, TEST_ACCOUNT.recoveryKey);
    const authSecret = await deriveAuthSecret(TEST_ACCOUNT.masterPassword, material.kdfSalt);
    const recoverySecret = await deriveRecoverySecretForEmail(TEST_ACCOUNT.recoveryKey, normalizedEmail);
    const [passwordHash, recoveryHash] = await Promise.all([
        Promise.resolve(hashAuthVerifier(authSecret)),
        Promise.resolve(hashRecoveryVerifier(recoverySecret)),
    ]);

    const user = await prisma.user.upsert({
        where: { emailLookupHash },
        update: {
            emailEncrypted: encryptEmail(normalizedEmail),
            passwordHash,
            recoveryHash,
        },
        create: {
            emailLookupHash,
            emailEncrypted: encryptEmail(normalizedEmail),
            passwordHash,
            recoveryHash,
        },
    });
    const identity = buildFingerprintIdentity(user.id, material.kdfSalt);
    const fingerprintPhrase = generateFingerprintPhrase(identity);
    await prisma.user.update({
        where: { id: user.id },
        data: { fingerprintPhrase },
    });

    await prisma.userKdfMaterial.upsert({
        where: { userId: user.id },
        update: {
            kdfAlgorithm: material.kdfAlgorithm,
            kdfSalt: material.kdfSalt,
            argon2MemoryKib: material.argon2MemoryKib,
            argon2Iterations: material.argon2Iterations,
            argon2Parallelism: material.argon2Parallelism,
            vaultKeyWrappedByMaster: material.vaultKeyWrappedByMaster,
            masterWrapNonce: material.masterWrapNonce,
            vaultKeyWrappedByRecovery: material.vaultKeyWrappedByRecovery,
            recoveryWrapNonce: material.recoveryWrapNonce,
            keyVersion: material.keyVersion,
        },
        create: {
            userId: user.id,
            ...material,
        },
    });

    console.log('Seeded tested account');
    console.log(`Email: ${normalizedEmail}`);
    if (SHOULD_PRINT_SECRETS) {
        console.log(`Master Password: ${TEST_ACCOUNT.masterPassword}`);
        console.log(`Recovery Key: ${TEST_ACCOUNT.recoveryKey}`);
    } else {
        console.log('Secrets hidden. Set SHOW_TEST_ACCOUNT_SECRETS=1 to print the seeded master password and recovery key.');
    }
}

run()
    .catch((error) => {
        console.error(error);
        process.exit(1);
    })
    .finally(async () => {
        await prisma.$disconnect();
    });
