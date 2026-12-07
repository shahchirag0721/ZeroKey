const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { IncomingMessage, ServerResponse } = require('node:http');
const { Socket } = require('node:net');

if (process.env.NODE_ENV !== 'test' || !process.env.DATABASE_URL) {
    throw new Error('Use NODE_ENV=test and set DATABASE_URL to a disposable test database.');
}
for (const name of ['JWT_SECRET', 'EMAIL_LOOKUP_PEPPER', 'EMAIL_ENCRYPTION_KEY', 'DATA_AT_REST_KEY']) {
    process.env[name] = crypto.randomBytes(32).toString('hex');
}
process.env.SECURITY_ALERT_WEBHOOK_URL = '';

const { createApp } = require('../server');
const prisma = require('../prisma/client');
const { encryptEmail, hashEmailLookup } = require('../lib/security');
const { createSessionToken, createCsrfToken, hashSessionToken } = require('../lib/session');
const { storeStepUpGrant } = require('../middleware/stepUp');

function request(app, method, url, auth) {
    return new Promise((resolve, reject) => {
        const socket = new Socket();
        const req = new IncomingMessage(socket);
        req.method = method;
        req.url = url;
        req.headers = auth.headers;
        const res = new ServerResponse(req);
        res.end = (body) => {
            socket.destroy();
            resolve({ status: res.statusCode, body: JSON.parse(body?.toString() || '{}') });
        };
        app(req, res, (error) => {
            socket.destroy();
            reject(error ?? new Error(`No response from ${method} ${url}.`));
        });
        req.push(null);
    });
}

async function seedIdentity() {
    const email = `${crypto.randomUUID()}@example.test`;
    const user = await prisma.user.create({ data: {
        emailLookupHash: hashEmailLookup(email), emailEncrypted: encryptEmail(email),
        passwordHash: 'disposable-verifier', recoveryHash: 'disposable-verifier', vaultCount: 7,
    } });
    const deviceId = crypto.randomUUID();
    const device = await prisma.userDevice.create({ data: { userId: user.id, deviceId, deviceNumber: 1, label: 'Fixture browser' } });
    const session = createSessionToken();
    const csrf = createCsrfToken();
    const savedSession = await prisma.userSession.create({ data: {
        userId: user.id, deviceId: device.id, sessionTokenHash: hashSessionToken(session),
        csrfTokenHash: hashSessionToken(csrf), expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    } });
    return { user, email, sessionId: savedSession.id, headers: {
        cookie: `zk_sid=${session}; zk_csrf=${csrf}`, 'x-device-id': deviceId, 'x-csrf-token': csrf,
    } };
}

async function grant(identity, action) {
    assert.equal(await prisma.$transaction(tx => storeStepUpGrant(tx, identity.user.id, identity.sessionId, action, 'password')), true);
}

async function main() {
    const app = createApp();
    const owner = await seedIdentity();
    const contact = await seedIdentity();
    try {
        const item = await prisma.vaultPassword.create({ data: {
            userId: owner.user.id, deletedAt: new Date(), siteEncrypted: 'fixture', siteNonce: 'fixture',
            usernameEncrypted: 'fixture', usernameNonce: 'fixture', passwordEncrypted: 'fixture', passwordNonce: 'fixture',
        } });
        const restored = await request(app, 'POST', `/api/vault/${item.id}/restore`, owner);
        assert.equal(restored.status, 200);
        assert.equal((await prisma.user.findUnique({ where: { id: owner.user.id } })).vaultCount, 1);
        await grant(owner, 'vault_item_purge');
        const purged = await request(app, 'DELETE', `/api/vault/${item.id}/purge`, owner);
        assert.equal(purged.status, 200);
        assert.equal((await prisma.user.findUnique({ where: { id: owner.user.id } })).vaultCount, 0);
        assert.equal(await prisma.stepUpChallenge.count({ where: { sessionId: owner.sessionId, action: 'grant:vault_item_purge:password' } }), 0);

        const row = await prisma.emergencyAccessRequest.create({ data: {
            ownerUserId: owner.user.id, granteeUserId: contact.user.id,
            granteeEmailEncrypted: encryptEmail(contact.email), granteeEmailLookupHash: hashEmailLookup(contact.email),
            status: 'approved', waitHours: 1,
            createdAt: new Date(Date.now() - 48 * 60 * 60 * 1000),
            approvedAt: new Date(Date.now() - 24 * 60 * 60 * 1000), expiresAt: new Date(Date.now() + 60 * 60 * 1000),
            emergencyPackageCiphertext: 'encrypted-fixture', emergencyPackageNonce: 'fixture-nonce',
            ownerEphemeralPublicKey: 'fixture-owner-key', granteePublicKey: 'fixture-grantee-key',
        } });
        await grant(contact, 'emergency_approve');
        const released = await request(app, 'GET', `/api/emergency-access/${row.id}/package`, contact);
        assert.equal(released.status, 200);
        assert.ok(released.body.package.releasedAt);
        const same = await request(app, 'GET', `/api/emergency-access/${row.id}/package`, contact);
        assert.equal(same.status, 200);
        assert.equal(same.body.package.releasedAt, released.body.package.releasedAt);
        assert.equal(await prisma.notification.count({ where: { userId: owner.user.id, type: 'emergency_package_released' } }), 1);
        assert.equal(await prisma.activityEvent.count({ where: { userId: owner.user.id, action: 'emergency_package_released' } }), 1);
        console.log('PASS: vault count, action-scoped grant consumption, and emergency release notification.');
    } finally {
        await prisma.user.deleteMany({ where: { id: { in: [owner.user.id, contact.user.id] } } });
    }
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
}).finally(() => prisma.$disconnect());
