const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const http = require('node:http');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'jwtsecrettestpepper-0123456789abcdef';
process.env.EMAIL_LOOKUP_PEPPER = process.env.EMAIL_LOOKUP_PEPPER || 'emaillookuptestpepper-0123456789abcdef';
process.env.EMAIL_ENCRYPTION_KEY = process.env.EMAIL_ENCRYPTION_KEY || 'emailencryptiontestkey-0123456789abcdef';
process.env.DATA_AT_REST_KEY = process.env.DATA_AT_REST_KEY || 'atresttestkey-0123456789abcdef';

const { createApp } = require('../server');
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

function randomBase64(bytes = 18) {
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
    const email = `org-incident-tabletop-${label}-${suffix}@example.com`;
    const deviceId = `org-incident-tabletop-device-${label}-${suffix}`;
    const sessionToken = createSessionToken();
    const csrfToken = createCsrfToken();

    const user = await prisma.user.create({
        data: {
            emailLookupHash: hashEmailLookup(email),
            emailEncrypted: encryptEmail(email),
            passwordHash: hashAuthVerifier(`OrgIncidentTabletopPassword!${suffix}`),
            recoveryHash: hashRecoveryVerifier(`ORG-INCIDENT-TABLETOP-RECOVERY-${label}-${suffix}`),
        },
    });

    const device = await prisma.userDevice.create({
        data: {
            userId: user.id,
            deviceId,
            deviceNumber: 1,
            label: `Org Incident Tabletop ${label} Device`,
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
            name: `Org Incident Tabletop ${suffix}`,
            slug: `org-incident-tabletop-${suffix}`.slice(0, 80),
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

async function createVault(organizationId, headers, nameSeed) {
    const response = await request(`/api/orgs/${organizationId}/vaults`, {
        method: 'POST',
        headers,
        body: {
            nameEncrypted: Buffer.from(nameSeed, 'utf8').toString('base64'),
            descriptionEncrypted: Buffer.from(`${nameSeed} description`, 'utf8').toString('base64'),
            departmentTagEncrypted: Buffer.from('security', 'utf8').toString('base64'),
        },
    });
    assert.equal(response.status, 201, 'vault creation should return 201');
    return String(response.body?.id || '');
}

async function getKeyHierarchy(organizationId, headers) {
    const response = await request(`/api/orgs/${organizationId}/security/key-hierarchy`, { headers });
    assert.equal(response.status, 200, 'key hierarchy endpoint should return 200');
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

async function cleanupEntities(entities) {
    if (Array.isArray(entities.organizationIds) && entities.organizationIds.length > 0) {
        await prisma.organization.deleteMany({
            where: { id: { in: entities.organizationIds.filter(Boolean) } },
        }).catch(() => null);
    }
    if (Array.isArray(entities.userIds) && entities.userIds.length > 0) {
        await prisma.user.deleteMany({
            where: { id: { in: entities.userIds.filter(Boolean) } },
        }).catch(() => null);
    }
}

async function run() {
    const app = createApp();
    const server = await new Promise((resolve) => {
        const instance = app.listen(0, () => resolve(instance));
    });
    const address = server.address();
    const actualPort = typeof address === 'object' && address ? address.port : 0;
    baseUrl = `http://127.0.0.1:${actualPort}`;

    const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    const entities = { userIds: [], organizationIds: [] };
    const timings = {};
    const scenarioStart = Date.now();

    try {
        const owner = await seedUserWithSession(suffix, 'owner');
        const member = await seedUserWithSession(suffix, 'member');
        entities.userIds.push(owner.userId, member.userId);

        const org = await seedOrganization(suffix, owner.userId);
        entities.organizationIds.push(org.id);

        const ownerMembership = await seedMembership(org.id, owner.userId, 'owner');
        const memberMembership = await seedMembership(org.id, member.userId, 'member');

        const vaultId = await createVault(org.id, owner.headers, 'Incident Simulation Vault');
        const keyHierarchy = await getKeyHierarchy(org.id, owner.headers);
        const context = resolveVaultContext(keyHierarchy, vaultId);

        const createItem = await request(`/api/orgs/${org.id}/vaults/${vaultId}/items`, {
            method: 'POST',
            headers: owner.headers,
            body: {
                type: 'login',
                ciphertext: buildOrganizationItemCiphertextEnvelopeV2('incident-item'),
                wrappedItemKey: buildOrganizationItemWrapHintV2({
                    organizationId: org.id,
                    vaultId,
                    ...context,
                    actorMemberId: ownerMembership.id,
                }),
            },
        });
        assert.equal(createItem.status, 201, 'tabletop scenario item create should succeed');

        const grantMemberRead = await request(`/api/orgs/${org.id}/vaults/${vaultId}/permissions`, {
            method: 'PUT',
            headers: owner.headers,
            body: {
                subjectType: 'member',
                subjectId: memberMembership.id,
                canRead: true,
                canWrite: false,
                canManage: false,
                canExport: false,
            },
        });
        assert.equal(grantMemberRead.status, 200, 'owner should grant member read access');

        const memberAccessBefore = await request(`/api/orgs/${org.id}/vaults/${vaultId}/items`, {
            headers: member.headers,
        });
        assert.equal(memberAccessBefore.status, 200, 'member should access vault before offboarding');

        const offboardStart = Date.now();
        const offboardMember = await request(`/api/orgs/${org.id}/members/${memberMembership.id}/offboard`, {
            method: 'POST',
            headers: owner.headers,
            body: {
                reason: 'org_incident_tabletop_simulation',
                rotateAffectedVaults: true,
            },
        });
        assert.equal(offboardMember.status, 200, 'offboard should succeed in tabletop simulation');

        const memberAccessAfter = await request(`/api/orgs/${org.id}/vaults/${vaultId}/items`, {
            headers: member.headers,
        });
        assert.ok(
            memberAccessAfter.status === 401 || memberAccessAfter.status === 403,
            'offboarded member must lose access immediately'
        );
        timings.revokeAccessMs = Date.now() - offboardStart;

        const rotateStatusBefore = await request(`/api/orgs/${org.id}/vaults/${vaultId}/keys/rotate-status`, {
            headers: owner.headers,
        });
        assert.equal(rotateStatusBefore.status, 200, 'rotate-status should succeed');
        const keyVersionBefore = Number(rotateStatusBefore.body?.keyState?.keyVersion || 0);

        const rekeyStart = Date.now();
        const rotateStart = await request(`/api/orgs/${org.id}/vaults/${vaultId}/keys/rotate-start`, {
            method: 'POST',
            headers: owner.headers,
            body: {
                reason: 'org_incident_tabletop_rekey',
                expectedAffectedItems: 1,
            },
        });
        assert.equal(rotateStart.status, 201, 'rotate-start should succeed');
        const rotationJobId = String(rotateStart.body?.rotationJob?.jobId || '').trim();
        assert.ok(rotationJobId, 'rotate-start should return rotation job id');

        const rotateResume = await request(`/api/orgs/${org.id}/vaults/${vaultId}/keys/rotate-resume`, {
            method: 'POST',
            headers: owner.headers,
            body: { rotateLockToken: true },
        });
        assert.equal(rotateResume.status, 200, 'rotate-resume should succeed');
        const lockToken = String(rotateResume.body?.rotationJob?.lockToken || '').trim();
        assert.ok(lockToken, 'rotate-resume should return lock token');

        const rotateExecutor = await request(`/api/orgs/${org.id}/vaults/${vaultId}/keys/rotate-executor/run`, {
            method: 'POST',
            headers: owner.headers,
            body: {
                jobId: rotationJobId,
                lockToken,
                batchSize: 10,
                checkpointDigest: randomBase64(24),
                source: 'org_incident_tabletop_simulation',
                note: 'tabletop checkpoint',
            },
        });
        assert.equal(rotateExecutor.status, 200, 'rotate-executor run should succeed');

        const rotatedItemCount = Math.max(1, Number(rotateExecutor.body?.rotationProgress?.rewrappedItems || 0));
        const rotateCommit = await request(`/api/orgs/${org.id}/vaults/${vaultId}/keys/rotate-commit`, {
            method: 'POST',
            headers: owner.headers,
            body: {
                jobId: rotationJobId,
                lockToken,
                commitDigest: randomBase64(24),
                rotatedItemCount,
                grantProvenanceDigest: randomBase64(24),
                reason: 'org_incident_tabletop_commit',
            },
        });
        assert.equal(rotateCommit.status, 200, 'rotate-commit should succeed');
        const keyVersionAfter = Number(rotateCommit.body?.keyState?.keyVersion || 0);
        assert.ok(keyVersionAfter > keyVersionBefore, 'rotation should increment key version');
        timings.rekeyCompletionMs = Date.now() - rekeyStart;

        const verificationStart = Date.now();
        const rotateStatusAfter = await request(`/api/orgs/${org.id}/vaults/${vaultId}/keys/rotate-status`, {
            headers: owner.headers,
        });
        assert.equal(rotateStatusAfter.status, 200, 'rotate-status after commit should succeed');
        assert.equal(
            String(rotateStatusAfter.body?.keyState?.rotationJob?.status || ''),
            'committed',
            'rotation job should be committed'
        );
        assert.equal(
            Number(rotateStatusAfter.body?.rotationProgress?.pendingItems || 0),
            0,
            'rotation should have zero pending items after commit'
        );
        timings.finalVerificationMs = Date.now() - verificationStart;
        timings.totalScenarioMs = Date.now() - scenarioStart;

        console.log(
            `PASS: org incident tabletop simulation checks verified timings=${JSON.stringify(timings)}`
        );
    } finally {
        await cleanupEntities(entities);
        await new Promise((resolve) => server.close(resolve));
    }
}

run().catch((error) => {
    console.error(`FAIL: ${error.stack || error.message}`);
    process.exitCode = 1;
}).finally(async () => {
    try {
        await prisma.$disconnect();
    } catch (_error) {
        // ignore disconnect failures
    }
});
