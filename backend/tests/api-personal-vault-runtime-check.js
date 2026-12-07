const assert = require('node:assert/strict');
const { createCipheriv, createDecipheriv, randomBytes, randomUUID } = require('node:crypto');
const { once } = require('node:events');
const { assertDisposableSqliteTarget } = require('../lib/disposableTestDatabase');
const { buildEmailIdentity } = require('../lib/security');
const { generateSecret } = require('../lib/secretSecurity');
const {
    createCsrfToken, createSessionToken, hashSessionToken, SESSION_COOKIE_NAME, CSRF_COOKIE_NAME,
} = require('../lib/session');

function seal(key, bytes) {
    const nonce = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, nonce);
    const sealed = Buffer.concat([cipher.update(bytes), cipher.final(), cipher.getAuthTag()]);
    return { nonce: nonce.toString('base64'), sealed: sealed.toString('base64') };
}

function open(key, nonce, ciphertext) {
    const bytes = Buffer.from(ciphertext, 'base64');
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(nonce, 'base64'));
    decipher.setAuthTag(bytes.subarray(-16));
    return Buffer.concat([decipher.update(bytes.subarray(0, -16)), decipher.final()]);
}

async function main() {
    assertDisposableSqliteTarget();
    const { createApp } = require('../server');
    const prisma = require('../prisma/client');
    const { storeStepUpGrant } = require('../middleware/stepUp');
    async function actor(label) {
        const user = await prisma.user.create({ data: {
            ...buildEmailIdentity(`${label}-vault-boundary@example.test`), passwordHash: generateSecret(), recoveryHash: generateSecret(),
        } });
        const device = await prisma.userDevice.create({ data: { userId: user.id, deviceId: `${label}-device`, deviceNumber: 1, label } });
        const token = createSessionToken();
        const csrf = createCsrfToken();
        const session = await prisma.userSession.create({ data: {
            userId: user.id, deviceId: device.id, sessionTokenHash: hashSessionToken(token), csrfTokenHash: hashSessionToken(csrf),
            expiresAt: new Date(Date.now() + 300_000),
        } });
        return { id: user.id, sessionId: session.id, headers: {
            cookie: `${SESSION_COOKIE_NAME}=${token}; ${CSRF_COOKIE_NAME}=${csrf}`, 'x-csrf-token': csrf, 'x-device-id': device.deviceId,
        } };
    }

    const server = createApp().listen(0, '127.0.0.1');
    const root = randomBytes(32);
    const otherRoot = randomBytes(32);
    const itemKey = randomBytes(32);
    try {
        await once(server, 'listening');
        const owner = await actor('owner');
        const orgAdmin = await actor('other-admin');
        const organization = await prisma.organization.create({ data: {
            name: 'Vault isolation fixture', slug: 'vault-isolation-fixture', createdByUserId: orgAdmin.id,
        } });
        await prisma.organizationMember.create({ data: { organizationId: organization.id, userId: orgAdmin.id, role: 'owner', status: 'active' } });
        await prisma.organizationMember.create({ data: { organizationId: organization.id, userId: owner.id, role: 'member', status: 'active' } });
        const grant = async (principal, action) => assert.ok(await prisma.$transaction(tx =>
            storeStepUpGrant(tx, principal.id, principal.sessionId, action, 'master_password')));
        const snapshot = () => prisma.$transaction([
            prisma.vaultPassword.findMany({ orderBy: { id: 'asc' }, include: { itemKeyEnvelope: true } }),
            prisma.user.findMany({ select: { id: true, vaultCount: true }, orderBy: { id: 'asc' } }),
        ]);
        async function request(method, route, principal, expected, body) {
            const response = await fetch(`http://127.0.0.1:${server.address().port}/api/vault${route}`, {
                method, headers: { ...principal.headers, ...(body && { 'content-type': 'application/json' }) },
                ...(body && { body: JSON.stringify(body) }), signal: AbortSignal.timeout(5_000),
            });
            assert.equal(response.status, expected, `${method} ${route.replace(/[\da-f-]{36}/g, ':fixture-id')}`);
            assert.equal(response.headers.get('cache-control'), 'no-store');
            return response.json();
        }
        async function unchanged(run) {
            const before = await snapshot();
            await run();
            assert.deepEqual(await snapshot(), before, 'Rejected write changed a vault row, envelope or account count.');
        }

        const clientItemId = randomUUID();
        const title = 'Synthetic vault title';
        const site = seal(itemKey, title);
        const username = seal(itemKey, 'synthetic login');
        const password = seal(itemKey, 'synthetic secret');
        const wrapped = seal(root, itemKey);
        const draft = {
            clientItemId, rootGeneration: 1, itemEncVersion: 1, itemType: 'login',
            siteEncrypted: site.sealed, siteNonce: site.nonce, usernameEncrypted: username.sealed, usernameNonce: username.nonce,
            passwordEncrypted: password.sealed, passwordNonce: password.nonce, wrappedItemKey: wrapped.sealed, itemKeyWrapNonce: wrapped.nonce,
        };
        await unchanged(() => request('POST', '', owner, 409, { ...draft, rootGeneration: 2 }));
        const created = await request('POST', '', owner, 200, draft);
        assert.equal(created.id, clientItemId);
        assert.equal(created.userId, owner.id);
        assert.equal(created.siteEncrypted, site.sealed);
        await unchanged(() => request('POST', '', owner, 409, draft));

        const [listed] = await request('GET', '', owner, 200);
        assert.equal(listed.id, created.id);
        assert.deepEqual(await request('GET', '', orgAdmin, 200), []);
        assert.equal(JSON.stringify(listed).includes(title), false);
        const unwrap = open(root, listed.itemKeyWrapNonce, listed.wrappedItemKey);
        try {
            assert.equal(open(unwrap, listed.siteNonce, listed.siteEncrypted).toString(), title);
            assert.throws(() => open(otherRoot, listed.itemKeyWrapNonce, listed.wrappedItemKey));
            const damaged = Buffer.from(listed.siteEncrypted, 'base64');
            damaged[damaged.length - 1] ^= 1;
            assert.throws(() => open(unwrap, listed.siteNonce, damaged.toString('base64')));
        } finally { unwrap.fill(0); }

        const target = `/${created.id}`;
        await unchanged(() => request('PUT', target, orgAdmin, 404, { favorite: true }));
        await unchanged(() => request('PUT', target, owner, 400, { passwordEncrypted: password.sealed }));
        assert.equal((await request('PUT', target, owner, 200, { favorite: true })).favorite, true);
        await grant(owner, 'vault_item_purge');
        await unchanged(() => request('DELETE', target, owner, 403));
        await grant(orgAdmin, 'vault_item_delete');
        await unchanged(() => request('DELETE', target, orgAdmin, 404));
        await grant(owner, 'vault_item_delete');
        await request('DELETE', target, owner, 200);
        await unchanged(() => request('DELETE', target, owner, 403));
        assert.deepEqual(await request('GET', '?trash=true', orgAdmin, 200), []);
        await unchanged(() => request('POST', `${target}/restore`, orgAdmin, 404));
        const restored = await request('POST', `${target}/restore`, owner, 200);
        assert.equal(restored.wrappedItemKey, draft.wrappedItemKey, 'Restore response must carry the stored item-key envelope.');
        assert.equal(restored.itemKeyWrapNonce, draft.itemKeyWrapNonce);
        assert.equal(restored.itemEncVersion, 1);
        await unchanged(() => request('POST', `${target}/restore`, owner, 404));

        await grant(owner, 'vault_item_delete');
        await request('DELETE', target, owner, 200);
        await grant(orgAdmin, 'vault_item_purge');
        await unchanged(() => request('DELETE', `${target}/purge`, orgAdmin, 404));
        await request('DELETE', `${target}/purge`, owner, 200);
        assert.deepEqual(await snapshot(), [[], [{ id: owner.id, vaultCount: 0 }, { id: orgAdmin.id, vaultCount: 0 }]
            .sort((a, b) => a.id < b.id ? -1 : 1)]);

        await grant(owner, 'export_vault');
        await unchanged(() => request('POST', '/import-start', owner, 403, { rowCount: 10 }));
        await unchanged(async () => {
            const exported = await request('POST', '/export-start', owner, 200);
            assert.deepEqual(Object.keys(exported).sort(), ['authorizedAt', 'expiresAt', 'ok', 'ttlMs']);
            assert.equal(exported.ok, true);
            assert.equal(new Date(exported.expiresAt) - new Date(exported.authorizedAt), exported.ttlMs);
        });
        await unchanged(() => request('POST', '/export-start', orgAdmin, 403));
        await grant(owner, 'import_vault_large');
        await unchanged(async () => {
            const imported = await request('POST', '/import-start', owner, 200, { rowCount: 10.7 });
            assert.deepEqual(Object.keys(imported).sort(), ['authorizedAt', 'ok', 'rowCount']);
            assert.equal(imported.ok, true);
            assert.equal(imported.rowCount, 10);
        });

        const ownBulk = await request('POST', '', owner, 200, { ...draft, clientItemId: randomUUID() });
        const otherBulk = await request('POST', '', orgAdmin, 200, { ...draft, clientItemId: randomUUID() });
        const both = { ids: [ownBulk.id, otherBulk.id] };
        const otherRow = () => prisma.vaultPassword.findUniqueOrThrow({ where: { id: otherBulk.id }, include: { itemKeyEnvelope: true } });
        const beforeBulk = await otherRow();
        await grant(owner, 'vault_bulk_delete');
        await unchanged(() => request('POST', '/bulk-delete', owner, 400, { ids: [] }));
        await grant(owner, 'vault_bulk_delete');
        const bulkDeleted = await request('POST', '/bulk-delete', owner, 200, both);
        assert.deepEqual(bulkDeleted.ids, [ownBulk.id]);
        assert.equal(bulkDeleted.movedCount, 1);
        assert.deepEqual(await otherRow(), beforeBulk);
        await unchanged(() => request('POST', '/bulk-delete', owner, 403, both));

        const old = new Date(Date.now() - 35 * 86400_000);
        await grant(orgAdmin, 'vault_bulk_delete');
        await request('POST', '/bulk-delete', orgAdmin, 200, { ids: [otherBulk.id] });
        await prisma.vaultPassword.updateMany({ where: { id: { in: both.ids } }, data: { deletedAt: old } });
        const agedForeign = await otherRow();
        await unchanged(() => request('POST', '/maintenance', owner, 403));
        await grant(owner, 'vault_maintenance');
        const maintenance = await request('POST', '/maintenance', owner, 200);
        assert.equal(maintenance.purgedTrashCount, 1);
        assert.equal(await prisma.vaultPassword.count({ where: { id: ownBulk.id } }), 0);
        assert.deepEqual(await otherRow(), agedForeign);

        const next = await request('POST', '', owner, 200, { ...draft, clientItemId: randomUUID() });
        await grant(owner, 'vault_bulk_purge');
        const purge = { ids: [next.id, otherBulk.id] };
        const bulkPurged = await request('POST', '/bulk-purge', owner, 200, purge);
        assert.deepEqual(bulkPurged.ids, [next.id]);
        assert.equal(bulkPurged.purgedCount, 1);
        assert.deepEqual(await otherRow(), agedForeign);
        await unchanged(() => request('POST', '/bulk-purge', owner, 403, purge));

        await prisma.userSession.update({ where: { id: owner.sessionId }, data: { revokedAt: new Date() } });
        await unchanged(() => request('POST', '', owner, 403, draft));

        const evidence = {
            'GET /api/vault': 'Owner retrieved ciphertext and item-key envelope. An organization owner in the same tenant saw neither active nor trashed items. Synthetic legacy AEAD opened with the correct root and rejected the wrong root and changed tag.',
            'POST /api/vault': 'Authorized creation and account ownership verified. Mismatched root generation, duplicate ID and revoked session left items, envelopes and counts unchanged.',
            'PUT /api/vault/:id': 'Owner updated metadata. Cross-account update and an incomplete ciphertext pair were denied with unchanged state.',
            'DELETE /api/vault/:id': 'Owner action-specific step-up permitted trash. Wrong action, consumed grant and cross-account delete were denied with unchanged state.',
            'POST /api/vault/:id/restore': 'Owner restored the item with its original envelope in the response. Cross-account and repeat active restore left state unchanged.',
            'DELETE /api/vault/:id/purge': 'Owner purged a trashed item with a matching step-up grant. Organization owner with a separate matching grant was denied with unchanged state.',
            'POST /api/vault/export-start': 'Correct challenge granted only authorization metadata and a bounded TTL. Another authenticated account without step-up was denied. Vault state stayed unchanged.',
            'POST /api/vault/import-start': 'An export grant was rejected. Correct import step-up returned authorized metadata with the normalized count and left vault data unchanged.',
            'POST /api/vault/bulk-delete': 'Invalid input was denied with unchanged state. Mixed IDs only moved the caller’s item to Trash. A consumed grant denied replay.',
            'POST /api/vault/bulk-purge': 'Mixed IDs only purged the caller’s item. The foreign item and key envelope were unchanged. A consumed grant denied replay.',
            'POST /api/vault/maintenance': 'Matching action-specific step-up purged only the caller’s expired Trash. The aged foreign item and its key envelope were unchanged.',
        };
        console.log(JSON.stringify({ scope: 'disposable-sqlite', scenarios: Object.keys(evidence).length, evidence }));
    } finally {
        root.fill(0);
        otherRoot.fill(0);
        itemKey.fill(0);
        server.closeAllConnections();
        await new Promise(resolve => server.close(resolve));
        await prisma.$disconnect();
    }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
