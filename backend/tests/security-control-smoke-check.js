const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomBytes, createCipheriv, createDecipheriv } = require('node:crypto');
const { once } = require('node:events');
const { parseArgs } = require('node:util');
const Database = require('better-sqlite3');

const { values } = parseArgs({ options: { schema: { type: 'string' } } });
if (!values.schema) throw new Error('Supply --schema for a fresh, disposable SQLite fixture.');
const runtime = path.resolve(__dirname, '../runtime');
fs.mkdirSync(runtime, { recursive: true });
const directory = fs.mkdtempSync(path.join(runtime, 'security-smoke-'));
const filename = path.join(directory, 'fixture.sqlite');
process.env.DATABASE_URL = 'file:' + filename.replaceAll('\\', '/');
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = randomBytes(32).toString('hex');
process.env.DATA_AT_REST_KEY = randomBytes(32).toString('hex');
process.env.EMAIL_ENCRYPTION_KEY = randomBytes(32).toString('hex');
process.env.AUTH_VERIFIER_PEPPER = randomBytes(32).toString('hex');
// The route fixture checks transaction and session behavior. The standalone hash suite uses the normal KDF profile.
process.env.AUTH_VERIFIER_ARGON2_MEMORY_KIB = '8192';
process.env.AUTH_VERIFIER_ARGON2_ITERATIONS = '1';
process.env.AUTH_ATTEMPT_DB_PATH = path.join(directory, 'attempts.sqlite');
process.env.REDIS_URL = '';
process.env.TRUST_PROXY = 'false';
process.env.APP_ORIGINS = 'https://audit-fixture.example.test';

const originalConfigure = require('dotenv').config;
let createApp;
try {
    require('dotenv').config = () => ({ parsed: {} });
    ({ createApp } = require('../server'));
} finally {
    require('dotenv').config = originalConfigure;
}
const prisma = require('../prisma/client');
const { createCsrfToken, createSessionToken, hashSessionToken, CSRF_COOKIE_NAME, SESSION_COOKIE_NAME } = require('../lib/session');
const { encryptEmail } = require('../lib/security');
const { hashAuthVerifier, verifyAuthVerifier } = require('../lib/secretHashWorker');
const { storeStepUpGrant } = require('../middleware/stepUp');
const { closeAuthThrottle } = require('../lib/authThrottle');
const pass = [];

// Plaintext and this key exist only in the fixture process.
const key = randomBytes(32);
function envelope(plaintext) {
    const nonce = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, nonce);
    return {
        ciphertext: Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final(), cipher.getAuthTag()]).toString('base64'),
        nonce: nonce.toString('base64'),
    };
}
function openEnvelope(item, selectedKey) {
    const value = Buffer.from(item.ciphertext, 'base64');
    const decipher = createDecipheriv('aes-256-gcm', selectedKey, Buffer.from(item.nonce, 'base64'));
    decipher.setAuthTag(value.subarray(-16));
    return Buffer.concat([decipher.update(value.subarray(0, -16)), decipher.final()]).toString('utf8');
}

async function user(name) {
    const userId = 'fixture-account-' + name;
    const id = 'fixture-device-' + name;
    const created = await prisma.user.create({ data: {
        id: userId, emailLookupHash: userId, emailEncrypted: encryptEmail(name + '@example.test'), passwordHash: 'fixture-verifier', recoveryHash: 'fixture-recovery-verifier',
    } });
    const device = await prisma.userDevice.create({ data: { userId, deviceId: id, deviceNumber: 1, label: 'Synthetic device' } });
    const token = createSessionToken();
    const session = await prisma.userSession.create({ data: {
        userId, deviceId: device.id, sessionTokenHash: hashSessionToken(token),
        csrfTokenHash: 'synthetic-csrf', expiresAt: new Date(Date.now() + 3600000),
    } });
    const plaintext = 'ZERO_KEY_FIXTURE_CANARY_' + randomBytes(16).toString('hex');
    const sealed = envelope(plaintext);
    const vault = await prisma.vaultPassword.create({ data: {
        userId, siteEncrypted: 'fixture-site', siteNonce: 'fixture-nonce', usernameEncrypted: 'fixture-account',
        usernameNonce: 'fixture-nonce', passwordEncrypted: sealed.ciphertext, passwordNonce: sealed.nonce,
    } });
    const note = await prisma.notification.create({ data: {
        userId, category: 'security', type: 'audit_fixture', title: 'Synthetic notification', message: 'Synthetic notification',
    } });
    return {
        id: created.id, sessionId: session.id, vaultId: vault.id, noteId: note.id,
        plaintext, sealed, headers: { cookie: SESSION_COOKIE_NAME + '=' + token, 'x-device-id': id },
    };
}

async function main() {
    const sqlite = new Database(filename);
    try { sqlite.exec(fs.readFileSync(values.schema, 'utf8')); } finally { sqlite.close(); }
    const owner = await user('owner');
    const member = await user('member');
    const organization = await prisma.organization.create({ data: {
        name: 'Synthetic audit organization', slug: 'synthetic-audit-org', createdByUserId: owner.id,
    } });
    await prisma.organizationMember.createMany({ data: [
        { organizationId: organization.id, userId: owner.id, role: 'owner', status: 'active' },
        { organizationId: organization.id, userId: member.id, role: 'member', status: 'active' },
    ] });

    const server = createApp().listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
        const base = 'http://127.0.0.1:' + server.address().port;
        const call = (route, options = {}) => fetch(base + route, { ...options, signal: AbortSignal.timeout(5000) });
        assert.equal((await call('/api/vault')).status, 401);
        assert.equal((await call('/api/admin/organizations')).status, 401);
        pass.push('Authentication required for personal vault and Admin list');

        const headers = await call('/');
        assert.equal(headers.status, 200);
        assert.equal(headers.headers.get('x-content-type-options'), 'nosniff');
        const allowedOrigin = await call('/', { headers: { origin: 'https://audit-fixture.example.test' } });
        assert.equal(allowedOrigin.headers.get('access-control-allow-origin'), 'https://audit-fixture.example.test');
        assert.equal((await call('/', { headers: { origin: 'https://unrelated-audit-fixture.example.test' } })).status, 403);
        pass.push('Content sniffing header and configured origin policy');

        for (const selected of [owner, member]) {
            const response = await call('/api/vault', { headers: selected.headers });
            assert.equal(response.status, 200);
            const json = await response.json();
            assert.deepEqual(json.map(row => row.id), [selected.vaultId]);
            assert.equal(json[0].passwordEncrypted, selected.sealed.ciphertext);
            const serialized = JSON.stringify(json);
            for (const actor of [owner, member]) assert.equal(serialized.includes(actor.plaintext), false);

            const notices = await call('/api/notifications?status=all&limit=24', { headers: selected.headers });
            assert.equal(notices.status, 200);
            assert.deepEqual((await notices.json()).notifications.map(row => row.id), [selected.noteId]);
        }
        pass.push('Separate authenticated account lists returned their own vault items and notifications');

        const adminOwner = await call('/api/admin/organizations', { headers: owner.headers });
        assert.equal(adminOwner.status, 200);
        assert.ok(JSON.stringify(await adminOwner.json()).includes(organization.id));
        const adminMember = await call('/api/admin/organizations', { headers: member.headers });
        assert.ok([200, 403].includes(adminMember.status));
        assert.equal(JSON.stringify(await adminMember.json()).includes(organization.id), false);
        pass.push('Owner Admin scope and ordinary member separation');

        const secondOrganization = await prisma.organization.create({ data: {
            name: 'Second synthetic audit organization', slug: 'second-audit-org', createdByUserId: member.id,
        } });
        await prisma.organizationMember.create({ data: {
            organizationId: secondOrganization.id, userId: member.id, role: 'owner', status: 'active',
        } });
        for (const [actor, owned] of [[owner, organization], [member, secondOrganization]]) {
            const response = await call('/api/admin/organizations', { headers: actor.headers });
            assert.equal(response.status, 200);
            assert.deepEqual((await response.json()).organizations.map(row => row.id), [owned.id]);
        }
        pass.push('Two independently owned organizations have distinct Admin lists');

        const organizationMembers = prisma.organizationMember;
        const originalFindMany = organizationMembers.findMany;
        const originalConsoleError = console.error;
        const captured = [];
        const canary = 'admin-fixture-error-' + randomBytes(16).toString('hex');
        try {
            organizationMembers.findMany = async () => { throw new Error(canary); };
            console.error = (...entry) => captured.push(entry);
            const failed = await call('/api/admin/organizations', { headers: owner.headers });
            assert.equal(failed.status, 500);
            assert.equal((await failed.json()).code, 'ADMIN_ORGANIZATIONS_FAILED');
            assert.deepEqual(captured, [['admin organizations list failed']]);
        } finally {
            console.error = originalConsoleError;
            organizationMembers.findMany = originalFindMany;
        }
        pass.push('Admin database error is absent from logs and the response');

        const currentSecret = randomBytes(32).toString('base64');
        const nextSecret = randomBytes(32).toString('base64');
        const csrf = createCsrfToken();
        await prisma.user.update({ where: { id: owner.id }, data: { passwordHash: await hashAuthVerifier(currentSecret) } });
        const wrap = () => randomBytes(48).toString('base64');
        const nonce = () => randomBytes(12).toString('base64');
        await prisma.userKdfMaterial.create({ data: {
            userId: owner.id, kdfSalt: nonce(), argon2MemoryKib: 65536, argon2Iterations: 3, argon2Parallelism: 1,
            vaultKeyWrappedByMaster: wrap(), masterWrapNonce: nonce(), vaultKeyWrappedByRecovery: wrap(), recoveryWrapNonce: nonce(),
        } });
        const primarySession = await prisma.userSession.update({
            where: { id: owner.sessionId }, data: { csrfTokenHash: hashSessionToken(csrf) },
        });
        const otherSessionToken = createSessionToken();
        await prisma.userSession.create({ data: {
            userId: owner.id, deviceId: primarySession.deviceId, sessionTokenHash: hashSessionToken(otherSessionToken),
            csrfTokenHash: 'synthetic-other-csrf', expiresAt: new Date(Date.now() + 3600000),
        } });
        assert.equal(await prisma.$transaction(tx => storeStepUpGrant(tx, owner.id, owner.sessionId, 'rotate_master_key', 'fixture')), true);
        const newVaultKeyWrappedByMaster = wrap();
        const rotated = await call('/api/auth/master-key/rotate', {
            method: 'POST',
            headers: { ...owner.headers, cookie: owner.headers.cookie + '; ' + CSRF_COOKIE_NAME + '=' + csrf,
                'x-csrf-token': csrf, 'content-type': 'application/json' },
            body: JSON.stringify({ currentPassword: currentSecret, newPassword: nextSecret,
                newVaultKeyWrappedByMaster, newMasterWrapNonce: nonce(), expectedKeyVersion: 1, expectedRootGeneration: 1 }),
            signal: AbortSignal.timeout(120000),
        });
        assert.equal(rotated.status, 200);
        const rotationResult = await rotated.json();
        assert.equal(rotationResult.kdfMaterial.keyVersion, 2);
        assert.equal(rotationResult.kdfMaterial.vaultKeyWrappedByMaster, newVaultKeyWrappedByMaster);
        const changedUser = await prisma.user.findUniqueOrThrow({ where: { id: owner.id } });
        assert.equal(await verifyAuthVerifier(nextSecret, changedUser.passwordHash), true);
        assert.equal((await call('/api/vault', { headers: owner.headers })).status, 200);
        assert.equal((await call('/api/vault', { headers: { ...owner.headers, cookie: SESSION_COOKIE_NAME + '=' + otherSessionToken } })).status, 401);
        pass.push('Master rotation stores a resolved verifier and revokes other sessions');

        const legacyFolder = 'Synthetic legacy folder';
        await prisma.vaultPassword.update({ where: { id: owner.vaultId }, data: { folder: legacyFolder } });
        const listed = await call('/api/vault', { headers: owner.headers });
        assert.equal(listed.status, 200);
        assert.equal((await listed.json()).find(row => row.id === owner.vaultId).folder, legacyFolder);
        const readStoredFolder = async () => (await prisma.vaultPassword.findUniqueOrThrow({
            where: { id: owner.vaultId }, select: { folder: true },
        })).folder;
        assert.equal(await readStoredFolder(), legacyFolder);
        const runMaintenance = () => call('/api/vault/maintenance', {
            method: 'POST', headers: { ...owner.headers, cookie: owner.headers.cookie + '; ' + CSRF_COOKIE_NAME + '=' + csrf, 'x-csrf-token': csrf },
        });
        assert.equal((await runMaintenance()).status, 403);
        assert.equal(await prisma.$transaction(tx => storeStepUpGrant(tx, owner.id, owner.sessionId, 'vault_maintenance', 'fixture')), true);
        const maintained = await runMaintenance();
        assert.equal(maintained.status, 200);
        assert.equal((await maintained.json()).migratedPlainFolderCount, 1);
        assert.match(await readStoredFolder(), /^enc:v1:/);
        pass.push('Vault list is read-only and legacy folder maintenance requires step-up');

        const missingCsrf = await call('/api/notifications/read-all', { method: 'POST', headers: member.headers });
        assert.equal(missingCsrf.status, 403);
        await prisma.userSession.update({ where: { id: member.sessionId }, data: { expiresAt: new Date(0) } });
        assert.equal((await call('/api/vault', { headers: member.headers })).status, 401);
        await prisma.userSession.update({ where: { id: owner.sessionId }, data: { revokedAt: new Date() } });
        assert.equal((await call('/api/vault', { headers: owner.headers })).status, 401);
        pass.push('CSRF, expiry and revocation controls');

        assert.equal(openEnvelope(owner.sealed, key), owner.plaintext);
        assert.throws(() => openEnvelope(owner.sealed, randomBytes(32)));
        const snapshot = path.join(directory, 'snapshot.sqlite');
        const writer = new Database(filename, { readonly: true, fileMustExist: true });
        try { await writer.backup(snapshot); } finally { writer.close(); }
        const bytes = fs.readFileSync(snapshot);
        for (const actor of [owner, member]) {
            assert.equal(bytes.includes(Buffer.from(actor.plaintext)), false);
            assert.equal(bytes.includes(Buffer.from(actor.sealed.ciphertext)), true);
        }
        pass.push('Synthetic backup retains ciphertext and contains none of the plaintext canaries');
        console.log(JSON.stringify({ passed: pass }, null, 2));
    } finally {
        server.closeAllConnections();
        await new Promise(resolve => server.close(resolve));
    }
}

main().catch((error) => {
    console.error(JSON.stringify({ passed: pass, failure: error.message.split('\n')[0] }));
    process.exitCode = 1;
}).finally(async () => {
    closeAuthThrottle();
    await prisma.$disconnect();
    if (path.dirname(directory) === runtime && path.basename(directory).startsWith('security-smoke-')) {
        fs.rmSync(directory, { force: true, recursive: true });
    }
});
