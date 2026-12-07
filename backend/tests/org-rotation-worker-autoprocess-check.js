const assert = require('node:assert/strict');
const { grantFixtureActions } = require('./fixtures/scopedStepUp');
const crypto = require('node:crypto');
const http = require('node:http');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'jwtsecrettestpepper-0123456789abcdef';
process.env.EMAIL_LOOKUP_PEPPER = process.env.EMAIL_LOOKUP_PEPPER || 'emaillookuptestpepper-0123456789abcdef';
process.env.EMAIL_ENCRYPTION_KEY = process.env.EMAIL_ENCRYPTION_KEY || 'emailencryptiontestkey-0123456789abcdef';
process.env.DATA_AT_REST_KEY = process.env.DATA_AT_REST_KEY || 'atresttestkey-0123456789abcdef';

const { createApp } = require('../server');
const orgRoutes = require('../routes/orgs');
const prisma = require('../prisma/client');
const { encryptEmail, hashEmailLookup } = require('../lib/security');
const { hashAuthVerifier, hashRecoveryVerifier } = require('../lib/secretHash');
const { createCsrfToken, createSessionToken, hashSessionToken } = require('../lib/session');

let baseUrl = 'http://127.0.0.1:0';

function buildCookieHeader(cookieMap) {
    return Object.entries(cookieMap || {})
        .filter(([, value]) => typeof value === 'string' && value.length > 0)
        .map(([key, value]) => `${key}=${value}`)
        .join('; ');
}

function request(path, options = {}) {
    const url = new URL(`${baseUrl}${path}`);
    const method = options.method || 'GET';
    const headers = { ...(options.headers || {}) };
    const body = options.body || null;
    const payload = body ? (typeof body === 'string' ? body : JSON.stringify(body)) : null;

    if (payload && !headers['Content-Length'] && !headers['content-length']) {
        headers['Content-Length'] = Buffer.byteLength(payload);
    }
    if (payload && !headers['Content-Type'] && !headers['content-type']) {
        headers['Content-Type'] = 'application/json';
    }
    headers.Connection = 'close';

    return new Promise((resolve, reject) => {
        const req = http.request(
            {
                hostname: url.hostname,
                port: url.port,
                path: `${url.pathname}${url.search}`,
                method,
                headers,
            },
            (res) => {
                const chunks = [];
                res.on('data', (chunk) => chunks.push(chunk));
                res.on('end', () => {
                    const rawBody = Buffer.concat(chunks).toString('utf8');
                    let parsedBody = rawBody;
                    try {
                        parsedBody = JSON.parse(rawBody);
                    } catch (_error) {
                        // Keep raw body for non-JSON responses.
                    }
                    resolve({
                        status: res.statusCode || 0,
                        headers: res.headers,
                        body: parsedBody,
                    });
                });
            }
        );
        req.on('error', reject);
        if (payload) req.write(payload);
        req.end();
    });
}

function randomBase64(bytes = 24) {
    return crypto.randomBytes(bytes).toString('base64');
}

function encodeBase64Json(payload) {
    return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64');
}

function buildEncryptedField(seed) {
    return {
        ciphertext: Buffer.from(`${seed}:${Date.now()}:${Math.random()}`, 'utf8').toString('base64'),
        nonce: randomBase64(12),
    };
}

function buildOrganizationItemCiphertextEnvelopeV2(seed) {
    const suffix = String(seed || 'item');
    return encodeBase64Json({
        v: 2,
        kind: 'organization-item-envelope-v2',
        scope: 'organization-item',
        alg: 'AES-256-GCM',
        fields: {
            title: buildEncryptedField(`${suffix}:title`),
            username: buildEncryptedField(`${suffix}:username`),
            password: buildEncryptedField(`${suffix}:password`),
            url: buildEncryptedField(`${suffix}:url`),
            notes: buildEncryptedField(`${suffix}:notes`),
            totpSeed: buildEncryptedField(`${suffix}:totp`),
        },
    });
}

function buildOrganizationItemWrapHintV2(options) {
    const binding = {
        organizationId: String(options.organizationId || '').trim(),
        vaultId: String(options.vaultId || '').trim(),
        hierarchySchemaVersion: Number(options.hierarchySchemaVersion || 0),
        organizationRootKeyVersion: Number(options.organizationRootKeyVersion || 0),
        vaultKeyVersion: Number(options.vaultKeyVersion || 0),
        grantVersion: Number(options.grantVersion || 0),
        actorMemberId: String(options.actorMemberId || '').trim(),
    };
    const grantProvenanceDigest = String(options.grantProvenanceDigest || '').trim();
    if (grantProvenanceDigest) {
        binding.grantProvenanceDigest = grantProvenanceDigest;
    }
    return encodeBase64Json({
        v: 2,
        kind: 'organization-item-wrap-hint',
        scope: 'organization-item',
        organizationId: binding.organizationId,
        vaultId: binding.vaultId,
        binding,
        wrappedKeyCiphertext: randomBase64(48),
        wrappedKeyNonce: randomBase64(12),
    });
}

async function seedUserWithSession(suffix, label) {
    const email = `org-rotation-worker-${label}-${suffix}@example.com`;
    const deviceId = `org-rotation-worker-device-${label}-${suffix}`;
    const sessionToken = createSessionToken();
    const csrfToken = createCsrfToken();

    const user = await prisma.user.create({
        data: {
            emailLookupHash: hashEmailLookup(email),
            emailEncrypted: encryptEmail(email),
            passwordHash: hashAuthVerifier(`OrgRotationWorkerPassword!${suffix}`),
            recoveryHash: hashRecoveryVerifier(`ORG-ROTATION-WORKER-RECOVERY-${label}-${suffix}`),
        },
    });
    const device = await prisma.userDevice.create({
        data: {
            userId: user.id,
            deviceId,
            deviceNumber: 1,
            label: `Org Rotation Worker ${label} Device`,
        },
    });
    await prisma.userSession.create({
        data: {
            userId: user.id,
            deviceId: device.id,
            sessionTokenHash: hashSessionToken(sessionToken),
            csrfTokenHash: hashSessionToken(csrfToken),
            expiresAt: new Date(Date.now() + (60 * 60 * 1000)),
            stepUpAt: new Date(),
            stepUpMethod: 'totp',
        },
    });

    return {
        userId: user.id,
        headers: {
            Cookie: buildCookieHeader({ zk_sid: sessionToken, zk_csrf: csrfToken }),
            'x-device-id': deviceId,
            'x-csrf-token': csrfToken,
        },
    };
}

async function seedOrganization(suffix, ownerUserId) {
    return prisma.organization.create({
        data: {
            name: `Org Rotation Worker ${suffix}`,
            slug: `org-rotation-worker-${suffix}`.slice(0, 80),
            createdByUserId: ownerUserId,
        },
    });
}

async function seedMembership(organizationId, userId, role, status = 'active') {
    return prisma.organizationMember.create({
        data: {
            organizationId,
            userId,
            role,
            status,
            joinedAt: status === 'active' ? new Date() : null,
        },
    });
}

async function createVault(organizationId, headers) {
    const response = await request(`/api/orgs/${organizationId}/vaults`, {
        method: 'POST',
        headers,
        body: {
            nameEncrypted: Buffer.from('Rotation Worker Vault', 'utf8').toString('base64'),
            descriptionEncrypted: Buffer.from('rotation worker integration test vault', 'utf8').toString('base64'),
            departmentTagEncrypted: Buffer.from('security', 'utf8').toString('base64'),
        },
    });
    assert.equal(response.status, 201, 'vault creation should return 201');
    return String(response.body?.id || '');
}

async function getKeyHierarchy(organizationId, headers) {
    const response = await request(`/api/orgs/${organizationId}/security/key-hierarchy`, {
        headers,
    });
    assert.equal(response.status, 200, 'key hierarchy should return 200');
    return response.body?.keyHierarchy || null;
}

function resolveVaultContext(keyHierarchy, vaultId) {
    const rows = Array.isArray(keyHierarchy?.vaultKeys) ? keyHierarchy.vaultKeys : [];
    const state = rows.find((entry) => String(entry?.vaultId || '') === String(vaultId || ''));
    assert.ok(state, 'vault key context should be available');
    return {
        hierarchySchemaVersion: Number(keyHierarchy?.schemaVersion || 0),
        organizationRootKeyVersion: Number(keyHierarchy?.organizationRootKey?.keyVersion || 0),
        vaultKeyVersion: Number(state?.keyVersion || 0),
        grantVersion: Number(state?.grantVersion || 0),
        grantProvenanceDigest: String(state?.grantProvenanceDigest || '').trim(),
    };
}

async function createItem(organizationId, vaultId, ownerMembershipId, headers, context, seed) {
    const response = await request(`/api/orgs/${organizationId}/vaults/${vaultId}/items`, {
        method: 'POST',
        headers,
        body: {
            type: 'login',
            ciphertext: buildOrganizationItemCiphertextEnvelopeV2(seed),
            wrappedItemKey: buildOrganizationItemWrapHintV2({
                organizationId,
                vaultId,
                ...context,
                actorMemberId: ownerMembershipId,
            }),
        },
    });
    assert.equal(response.status, 201, 'item create should return 201');
}

async function run() {
    const suffix = `${Date.now().toString(36)}${crypto.randomBytes(3).toString('hex')}`;
    const entities = {
        organizationIds: [],
        userIds: [],
    };

    const app = createApp();
    const server = await new Promise((resolve) => {
        const instance = app.listen(0, () => resolve(instance));
    });
    const address = server.address();
    const actualPort = typeof address === 'object' && address ? address.port : 0;
    baseUrl = `http://127.0.0.1:${actualPort}`;

    try {
        assert.equal(typeof orgRoutes.processDueVaultRotationJobs, 'function', 'org route should expose rotation worker helper');

        const owner = await seedUserWithSession(suffix, 'owner');
        entities.userIds.push(owner.userId);
        const organization = await seedOrganization(suffix, owner.userId);
        entities.organizationIds.push(organization.id);
        const ownerMembership = await seedMembership(organization.id, owner.userId, 'owner');

        const vaultId = await createVault(organization.id, owner.headers);
        let keyHierarchy = await getKeyHierarchy(organization.id, owner.headers);
        let context = resolveVaultContext(keyHierarchy, vaultId);

        await createItem(organization.id, vaultId, ownerMembership.id, owner.headers, context, 'item-1');
        await createItem(organization.id, vaultId, ownerMembership.id, owner.headers, context, 'item-2');
        await createItem(organization.id, vaultId, ownerMembership.id, owner.headers, context, 'item-3');

        await grantFixtureActions(prisma, owner, 'org_vault_key_rotate');
        const rotateStart = await request(`/api/orgs/${organization.id}/vaults/${vaultId}/keys/rotate-start`, {
            method: 'POST',
            headers: owner.headers,
            body: {
                reason: 'rotation_worker_test',
                expectedAffectedItems: 3,
            },
        });
        assert.equal(rotateStart.status, 201, 'rotate-start should succeed');
        const keyVersionBefore = Number(rotateStart.body?.keyState?.keyVersion || 0);
        assert.ok(keyVersionBefore >= 1, 'rotate-start should expose pre-rotation keyVersion');

        const workerCheckpointSummary = await orgRoutes.processDueVaultRotationJobs({
            mode: 'live',
            organizationIds: [organization.id],
            organizationLimit: 1,
            perOrganizationVaultLimit: 5,
            batchSize: 2,
            autoCommitWhenComplete: false,
        });
        assert.ok(Number(workerCheckpointSummary?.processedJobs || 0) >= 1, 'rotation worker should process pending job');
        assert.ok(Number(workerCheckpointSummary?.processedItemCount || 0) >= 1, 'rotation worker should process at least one item');
        assert.equal(Number(workerCheckpointSummary?.autoCommittedJobs || 0), 0, 'checkpoint pass should not autocommit');

        const rotateStatusAfterCheckpoint = await request(`/api/orgs/${organization.id}/vaults/${vaultId}/keys/rotate-status`, {
            headers: owner.headers,
        });
        assert.equal(rotateStatusAfterCheckpoint.status, 200, 'rotate-status should succeed after worker checkpoint');
        assert.equal(
            String(rotateStatusAfterCheckpoint.body?.keyState?.rotationJob?.status || ''),
            'pending_commit',
            'job should remain pending_commit after checkpoint-only run'
        );
        assert.ok(
            Number(rotateStatusAfterCheckpoint.body?.rotationProgress?.processedItems || 0) >= 1,
            'rotation progress should show processed items after checkpoint'
        );

        const workerAutocommitSummary = await orgRoutes.processDueVaultRotationJobs({
            mode: 'live',
            organizationIds: [organization.id],
            organizationLimit: 1,
            perOrganizationVaultLimit: 5,
            batchSize: 10,
            autoCommitWhenComplete: true,
        });
        assert.ok(Number(workerAutocommitSummary?.processedJobs || 0) >= 1, 'second worker run should process job');
        assert.ok(Number(workerAutocommitSummary?.autoCommittedJobs || 0) >= 1, 'second worker run should auto-commit completed rotation');

        const rotateStatusAfterAutocommit = await request(`/api/orgs/${organization.id}/vaults/${vaultId}/keys/rotate-status`, {
            headers: owner.headers,
        });
        assert.equal(rotateStatusAfterAutocommit.status, 200, 'rotate-status should succeed after auto-commit');
        assert.equal(
            String(rotateStatusAfterAutocommit.body?.keyState?.rotationJob?.status || ''),
            'committed',
            'rotation job should be committed after worker auto-commit'
        );
        assert.equal(
            String(rotateStatusAfterAutocommit.body?.keyState?.status || ''),
            'rotated',
            'vault key status should be rotated after worker auto-commit'
        );
        assert.ok(
            Number(rotateStatusAfterAutocommit.body?.keyState?.keyVersion || 0) > keyVersionBefore,
            'vault key version should increment after auto-commit'
        );
        assert.equal(
            Number(rotateStatusAfterAutocommit.body?.rotationProgress?.pendingItems || 0),
            0,
            'rotation progress should have zero pending items after auto-commit'
        );

        console.log('PASS: organization rotation worker auto-process checks');
    } finally {
        if (entities.organizationIds.length > 0) {
            await prisma.organization.deleteMany({
                where: {
                    id: {
                        in: entities.organizationIds,
                    },
                },
            });
        }
        if (entities.userIds.length > 0) {
            await prisma.user.deleteMany({
                where: {
                    id: {
                        in: entities.userIds,
                    },
                },
            });
        }
        await new Promise((resolve, reject) => {
            server.close((error) => {
                if (error) reject(error);
                else resolve();
            });
        });
    }
}

run().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
