const assert = require('node:assert/strict');
if (process.env.NODE_ENV !== 'test' || !process.env.DATABASE_URL) {
    throw new Error('Set NODE_ENV=test and DATABASE_URL to a disposable database before running the log redaction check.');
}

const prisma = require('../prisma/client');
const { logActivityEvent } = require('../lib/activityLogger');
const { hashEmailLookup, encryptEmail } = require('../lib/security');

async function run() {
    const email = `log-redaction-${Date.now()}@example.com`;
    const user = await prisma.user.create({
        data: {
            emailLookupHash: hashEmailLookup(email),
            emailEncrypted: encryptEmail(email),
            passwordHash: 'test-password-hash',
            recoveryHash: 'test-recovery-hash',
        },
    });

    try {
        await logActivityEvent({
            userId: user.id,
            category: 'security',
            action: 'log_redaction_test',
            targetType: 'email',
            targetLabel: email,
            req: {
                headers: {
                    'user-agent': 'log-redaction-test',
                    'x-device-id': 'log-redaction-device',
                },
                ip: '127.0.0.1',
                socket: { remoteAddress: '127.0.0.1' },
            },
            metadata: {
                password: 'super-secret-value',
                recoveryCode: 'ABCD-EFGH-IJKL',
                nested: {
                    token: 'token-should-never-log',
                    vaultCiphertext: 'ciphertext-blob',
                    safeFlag: true,
                },
                list: [
                    { privateKey: 'private-key-value' },
                    { note: 'allowed-value' },
                ],
            },
        });

        const event = await prisma.activityEvent.findFirst({
            where: {
                userId: user.id,
                action: 'log_redaction_test',
            },
            orderBy: { createdAt: 'desc' },
        });

        assert.ok(event, 'activity event should be created');
        assert.ok(typeof event?.metadataJson === 'string' && event.metadataJson.length > 0, 'metadata json should exist');

        const metadata = JSON.parse(String(event.metadataJson || '{}'));
        assert.equal(metadata.password, '[redacted]', 'password metadata must be redacted');
        assert.equal(metadata.recoveryCode, '[redacted]', 'recovery code metadata must be redacted');
        assert.equal(metadata.nested?.token, '[redacted]', 'nested token metadata must be redacted');
        assert.equal(metadata.nested?.vaultCiphertext, '[redacted]', 'ciphertext metadata must be redacted');
        assert.equal(metadata.nested?.safeFlag, true, 'non-sensitive metadata should remain intact');
        assert.equal(metadata.list?.[0]?.privateKey, '[redacted]', 'privateKey metadata must be redacted');
        assert.equal(metadata.list?.[1]?.note, 'allowed-value', 'safe list metadata should remain intact');

        const storedTargetLabel = String(event.targetLabel || '');
        assert.notEqual(storedTargetLabel, email, 'targetLabel should not store raw email');
        assert.ok(storedTargetLabel.includes('***@'), 'targetLabel should use masked email format');

        console.log('PASS: activity metadata redaction verified');
    } finally {
        await prisma.user.delete({ where: { id: user.id } }).catch(() => null);
    }
}

run().catch((error) => {
    console.error(`FAIL: ${error.stack || error.message}`);
    process.exitCode = 1;
});
