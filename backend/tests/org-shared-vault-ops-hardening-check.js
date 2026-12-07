const assert = require('node:assert/strict');
const { grantFixtureActions } = require('./fixtures/scopedStepUp');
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
                        // Keep text body for non-JSON payloads.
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
    const email = `org-vault-ops-${label}-${suffix}@example.com`;
    const deviceId = `org-vault-ops-device-${label}-${suffix}`;
    const sessionToken = createSessionToken();
    const csrfToken = createCsrfToken();

    const user = await prisma.user.create({
        data: {
            emailLookupHash: hashEmailLookup(email),
            emailEncrypted: encryptEmail(email),
            passwordHash: hashAuthVerifier(`OrgVaultOpsPassword!${suffix}`),
            recoveryHash: hashRecoveryVerifier(`ORG-VAULT-OPS-RECOVERY-${label}-${suffix}`),
        },
    });

    const device = await prisma.userDevice.create({
        data: {
            userId: user.id,
            deviceId,
            deviceNumber: 1,
            label: `Org Vault Ops ${label} Device`,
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
        email,
        sessionToken,
        csrfToken,
        deviceId,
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
            name: `Org Shared Vault Ops ${suffix}`,
            slug: `org-shared-vault-ops-${suffix}`.slice(0, 80),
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

async function createVault(organizationId, headers, nameSeed, descriptionSeed, departmentSeed) {
    const response = await request(`/api/orgs/${organizationId}/vaults`, {
        method: 'POST',
        headers,
        body: {
            nameEncrypted: Buffer.from(nameSeed, 'utf8').toString('base64'),
            descriptionEncrypted: Buffer.from(descriptionSeed, 'utf8').toString('base64'),
            departmentTagEncrypted: Buffer.from(departmentSeed, 'utf8').toString('base64'),
        },
    });
    assert.equal(response.status, 201, 'vault creation should return 201');
    assert.ok(String(response.body?.id || '').trim(), 'created vault id should be returned');
    return String(response.body.id);
}

async function getKeyHierarchy(organizationId, headers) {
    const response = await request(`/api/orgs/${organizationId}/security/key-hierarchy`, {
        headers,
    });
    assert.equal(response.status, 200, 'key hierarchy endpoint should return 200');
    assert.ok(response.body?.keyHierarchy, 'key hierarchy payload must exist');
    return response.body.keyHierarchy;
}

function resolveVaultBindingContext(keyHierarchy, vaultId) {
    const vaultRows = Array.isArray(keyHierarchy?.vaultKeys) ? keyHierarchy.vaultKeys : [];
    const vaultState = vaultRows.find((entry) => String(entry?.vaultId || '') === String(vaultId || ''));
    assert.ok(vaultState, 'target vault must exist in key hierarchy response');
    return {
        hierarchySchemaVersion: Number(keyHierarchy?.schemaVersion || 0),
        organizationRootKeyVersion: Number(keyHierarchy?.organizationRootKey?.keyVersion || 0),
        vaultKeyVersion: Number(vaultState?.keyVersion || 0),
        grantVersion: Number(vaultState?.grantVersion || 0),
        grantProvenanceDigest: String(vaultState?.grantProvenanceDigest || '').trim(),
    };
}

async function runSharedVaultOpsScenario(suffix, entities) {
    const ownerActor = await seedUserWithSession(suffix, 'owner');
    const memberActor = await seedUserWithSession(suffix, 'member');
    const org = await seedOrganization(suffix, ownerActor.userId);

    entities.userIds.push(ownerActor.userId, memberActor.userId);
    entities.organizationIds.push(org.id);

    const ownerMembership = await seedMembership(org.id, ownerActor.userId, 'owner');
    const memberMembership = await seedMembership(org.id, memberActor.userId, 'member');

    const primaryVaultId = await createVault(
        org.id,
        ownerActor.headers,
        'Primary Shared Vault',
        'Primary vault for shared item lifecycle checks.',
        'security'
    );
    const secondaryVaultId = await createVault(
        org.id,
        ownerActor.headers,
        'Secondary Shared Vault',
        'Secondary vault for move/rotation checks.',
        'operations'
    );

    const keyHierarchy = await getKeyHierarchy(org.id, ownerActor.headers);
    const primaryContext = resolveVaultBindingContext(keyHierarchy, primaryVaultId);
    const secondaryContext = resolveVaultBindingContext(keyHierarchy, secondaryVaultId);

    const ciphertextV2 = buildOrganizationItemCiphertextEnvelopeV2('primary-create');
    const wrongWrapHint = buildOrganizationItemWrapHintV2({
        organizationId: org.id,
        vaultId: secondaryVaultId,
        ...secondaryContext,
        actorMemberId: ownerMembership.id,
    });
    const invalidCreate = await request(`/api/orgs/${org.id}/vaults/${primaryVaultId}/items`, {
        method: 'POST',
        headers: ownerActor.headers,
        body: {
            type: 'login',
            ciphertext: ciphertextV2,
            wrappedItemKey: wrongWrapHint,
        },
    });
    assert.equal(invalidCreate.status, 400, 'item create with wrong wrap-hint vault binding should fail');
    assert.equal(String(invalidCreate.body?.code || ''), 'ORG_VALIDATION_FAILED', 'wrong wrap-hint must return ORG_VALIDATION_FAILED');

    const validPrimaryWrapHint = buildOrganizationItemWrapHintV2({
        organizationId: org.id,
        vaultId: primaryVaultId,
        ...primaryContext,
        actorMemberId: ownerMembership.id,
    });
    const createItem = await request(`/api/orgs/${org.id}/vaults/${primaryVaultId}/items`, {
        method: 'POST',
        headers: ownerActor.headers,
        body: {
            type: 'login',
            ciphertext: ciphertextV2,
            wrappedItemKey: validPrimaryWrapHint,
        },
    });
    assert.equal(createItem.status, 201, 'item create should return 201 with valid v2 envelopes');
    assert.equal(Number(createItem.body?.itemVersion || 0), 1, 'new item should start at version 1');
    const itemId = String(createItem.body?.itemId || '').trim();
    assert.ok(itemId, 'created item id must be returned');

    const listPrimary = await request(`/api/orgs/${org.id}/vaults/${primaryVaultId}/items`, {
        headers: ownerActor.headers,
    });
    assert.equal(listPrimary.status, 200, 'owner should list primary vault items');
    assert.equal(Array.isArray(listPrimary.body?.items), true, 'primary vault list should return items array');
    assert.ok(
        listPrimary.body.items.some((row) => String(row?.id || '') === itemId),
        'created item must be visible in primary vault list'
    );

    const updateCiphertext = buildOrganizationItemCiphertextEnvelopeV2('primary-update');
    const updateWrapHint = buildOrganizationItemWrapHintV2({
        organizationId: org.id,
        vaultId: primaryVaultId,
        ...primaryContext,
        actorMemberId: ownerMembership.id,
    });
    const updateItem = await request(`/api/orgs/${org.id}/items/${itemId}`, {
        method: 'PUT',
        headers: ownerActor.headers,
        body: {
            ciphertext: updateCiphertext,
            wrappedItemKey: updateWrapHint,
            itemVersion: 7,
        },
    });
    assert.equal(updateItem.status, 200, 'item update should succeed');
    assert.equal(Number(updateItem.body?.itemVersion || 0), 7, 'item update should honor requested higher itemVersion');

    const versions = await request(`/api/orgs/${org.id}/items/${itemId}/versions`, {
        headers: ownerActor.headers,
    });
    assert.equal(versions.status, 200, 'item versions endpoint should succeed');
    const versionNumbers = new Set(
        (Array.isArray(versions.body?.versions) ? versions.body.versions : []).map((entry) => Number(entry?.versionNumber || 0))
    );
    assert.ok(versionNumbers.has(1), 'item versions should contain initial version 1');
    assert.ok(versionNumbers.has(7), 'item versions should contain updated version 7');

    const moveWrapHint = buildOrganizationItemWrapHintV2({
        organizationId: org.id,
        vaultId: secondaryVaultId,
        ...secondaryContext,
        actorMemberId: ownerMembership.id,
    });
    const moveWithoutWrapHint = await request(`/api/orgs/${org.id}/items/${itemId}/move`, {
        method: 'POST',
        headers: ownerActor.headers,
        body: {
            targetVaultId: secondaryVaultId,
        },
    });
    assert.equal(moveWithoutWrapHint.status, 400, 'item move without wrappedItemKey should fail');
    assert.equal(
        String(moveWithoutWrapHint.body?.code || ''),
        'ORG_VALIDATION_FAILED',
        'item move without wrappedItemKey should return ORG_VALIDATION_FAILED'
    );

    const moveItem = await request(`/api/orgs/${org.id}/items/${itemId}/move`, {
        method: 'POST',
        headers: ownerActor.headers,
        body: {
            targetVaultId: secondaryVaultId,
            wrappedItemKey: moveWrapHint,
        },
    });
    assert.equal(moveItem.status, 200, 'item move should succeed');
    assert.equal(String(moveItem.body?.status || ''), 'moved', 'item move should return moved status');
    assert.equal(String(moveItem.body?.vaultId || ''), secondaryVaultId, 'item move should update vault id');

    const listPrimaryAfterMove = await request(`/api/orgs/${org.id}/vaults/${primaryVaultId}/items`, {
        headers: ownerActor.headers,
    });
    assert.equal(listPrimaryAfterMove.status, 200, 'primary vault list after move should succeed');
    assert.equal(
        listPrimaryAfterMove.body.items.some((row) => String(row?.id || '') === itemId),
        false,
        'moved item should no longer appear in source vault'
    );

    const listSecondaryAfterMove = await request(`/api/orgs/${org.id}/vaults/${secondaryVaultId}/items`, {
        headers: ownerActor.headers,
    });
    assert.equal(listSecondaryAfterMove.status, 200, 'target vault list after move should succeed');
    assert.equal(
        listSecondaryAfterMove.body.items.some((row) => String(row?.id || '') === itemId),
        true,
        'moved item should appear in target vault'
    );

    const deleteItem = await request(`/api/orgs/${org.id}/items/${itemId}`, {
        method: 'DELETE',
        headers: ownerActor.headers,
    });
    assert.equal(deleteItem.status, 200, 'item delete should succeed');
    assert.equal(String(deleteItem.body?.status || ''), 'deleted', 'item delete should return deleted status');

    const listSecondaryWithoutDeleted = await request(`/api/orgs/${org.id}/vaults/${secondaryVaultId}/items`, {
        headers: ownerActor.headers,
    });
    assert.equal(listSecondaryWithoutDeleted.status, 200, 'target vault active list should succeed');
    assert.equal(
        listSecondaryWithoutDeleted.body.items.some((row) => String(row?.id || '') === itemId),
        false,
        'soft-deleted item should be hidden by default list'
    );

    const listSecondaryWithDeleted = await request(`/api/orgs/${org.id}/vaults/${secondaryVaultId}/items?includeDeleted=true`, {
        headers: ownerActor.headers,
    });
    assert.equal(listSecondaryWithDeleted.status, 200, 'target vault includeDeleted list should succeed');
    const deletedRow = listSecondaryWithDeleted.body.items.find((row) => String(row?.id || '') === itemId);
    assert.ok(deletedRow, 'includeDeleted list should include soft-deleted item');
    assert.ok(deletedRow?.deletedAt, 'soft-deleted row should expose deletedAt');

    const restoreItem = await request(`/api/orgs/${org.id}/items/${itemId}/restore`, {
        method: 'POST',
        headers: ownerActor.headers,
    });
    assert.equal(restoreItem.status, 200, 'item restore should succeed');
    assert.equal(String(restoreItem.body?.status || ''), 'active', 'item restore should return active status');

    const listSecondaryAfterRestore = await request(`/api/orgs/${org.id}/vaults/${secondaryVaultId}/items`, {
        headers: ownerActor.headers,
    });
    assert.equal(listSecondaryAfterRestore.status, 200, 'target vault list after restore should succeed');
    assert.equal(
        listSecondaryAfterRestore.body.items.some((row) => String(row?.id || '') === itemId),
        true,
        'restored item should return to active list'
    );

    const grantMemberRead = await request(`/api/orgs/${org.id}/vaults/${secondaryVaultId}/permissions`, {
        method: 'PUT',
        headers: ownerActor.headers,
        body: {
            subjectType: 'member',
            subjectId: memberMembership.id,
            canRead: true,
            canWrite: false,
            canManage: false,
            canExport: false,
        },
    });
    assert.equal(grantMemberRead.status, 200, 'owner should grant direct member read permission');

    const memberListBeforeOffboard = await request(`/api/orgs/${org.id}/vaults/${secondaryVaultId}/items`, {
        headers: memberActor.headers,
    });
    assert.equal(memberListBeforeOffboard.status, 200, 'member should access shared vault before offboarding');

    await grantFixtureActions(prisma, ownerActor, 'org_member_offboard');
    const offboardMember = await request(`/api/orgs/${org.id}/members/${memberMembership.id}/offboard`, {
        method: 'POST',
        headers: ownerActor.headers,
        body: {
            reason: 'org_shared_vault_ops_test',
            rotateAffectedVaults: true,
        },
    });
    assert.equal(offboardMember.status, 200, 'owner should offboard member');
    assert.equal(String(offboardMember.body?.status || ''), 'removed', 'offboard should remove membership');
    assert.ok(
        Number(offboardMember.body?.removedDirectVaultPermissionCount || 0) >= 1,
        'offboard should remove direct vault permissions'
    );

    const memberListAfterOffboard = await request(`/api/orgs/${org.id}/vaults/${secondaryVaultId}/items`, {
        headers: memberActor.headers,
    });
    assert.ok(
        memberListAfterOffboard.status === 401 || memberListAfterOffboard.status === 403,
        'offboarded member must lose vault access immediately'
    );

    const rotateStatusBefore = await request(`/api/orgs/${org.id}/vaults/${secondaryVaultId}/keys/rotate-status`, {
        headers: ownerActor.headers,
    });
    assert.equal(rotateStatusBefore.status, 200, 'vault rotate-status should succeed before rotation flow');
    const keyVersionBeforeRotate = Number(rotateStatusBefore.body?.keyState?.keyVersion || 0);
    assert.ok(keyVersionBeforeRotate >= 1, 'rotate-status should include keyVersion');

    await grantFixtureActions(prisma, ownerActor, 'org_vault_key_rotate');
    const rotateStart = await request(`/api/orgs/${org.id}/vaults/${secondaryVaultId}/keys/rotate-start`, {
        method: 'POST',
        headers: ownerActor.headers,
        body: {
            reason: 'org_shared_vault_ops_rotation',
            expectedAffectedItems: 1,
        },
    });
    assert.equal(rotateStart.status, 201, 'rotate-start should create pending rotation job');
    const rotationJobId = String(rotateStart.body?.rotationJob?.jobId || '').trim();
    assert.ok(rotationJobId, 'rotate-start should return rotation job id');

    const rotateResume = await request(`/api/orgs/${org.id}/vaults/${secondaryVaultId}/keys/rotate-resume`, {
        method: 'POST',
        headers: ownerActor.headers,
        body: {
            rotateLockToken: true,
        },
    });
    assert.equal(rotateResume.status, 200, 'rotate-resume should succeed for pending job');
    assert.equal(
        String(rotateResume.body?.rotationJob?.jobId || ''),
        rotationJobId,
        'rotate-resume should keep the same job id'
    );
    const resumedLockToken = String(rotateResume.body?.rotationJob?.lockToken || '').trim();
    assert.ok(resumedLockToken, 'rotate-resume should return lock token');
    const rotateExecutorRun = await request(`/api/orgs/${org.id}/vaults/${secondaryVaultId}/keys/rotate-executor/run`, {
        method: 'POST',
        headers: ownerActor.headers,
        body: {
            jobId: rotationJobId,
            lockToken: resumedLockToken,
            batchSize: 2,
            checkpointDigest: randomBase64(24),
            source: 'org_shared_vault_ops_executor',
            note: 'executor checkpoint',
        },
    });
    assert.equal(rotateExecutorRun.status, 200, 'rotate-executor run should succeed for pending job');
    assert.equal(
        String(rotateExecutorRun.body?.rotationJob?.jobId || ''),
        rotationJobId,
        'rotate-executor run should preserve active rotation job id'
    );
    assert.ok(
        Array.isArray(rotateExecutorRun.body?.executor?.processedItemIds),
        'rotate-executor run should return processed item id list'
    );
    const progressAfterExecutor = Number(rotateExecutorRun.body?.rotationProgress?.processedItems || 0);
    assert.ok(progressAfterExecutor >= 0, 'rotate-executor should expose processed item count');
    const rotateStatusAfterExecutor = await request(`/api/orgs/${org.id}/vaults/${secondaryVaultId}/keys/rotate-status`, {
        headers: ownerActor.headers,
    });
    assert.equal(rotateStatusAfterExecutor.status, 200, 'rotate-status should succeed after executor checkpoint');
    assert.ok(
        Number(rotateStatusAfterExecutor.body?.rotationProgress?.checkpointCount || 0) >= 1,
        'rotate-status should expose rotation progress checkpoints'
    );
    const rotatedItemCountForCommit = Math.max(
        1,
        Number(rotateExecutorRun.body?.rotationProgress?.rewrappedItems || 0)
    );

    const rotateCommit = await request(`/api/orgs/${org.id}/vaults/${secondaryVaultId}/keys/rotate-commit`, {
        method: 'POST',
        headers: ownerActor.headers,
        body: {
            jobId: rotationJobId,
            lockToken: resumedLockToken,
            commitDigest: randomBase64(24),
            rotatedItemCount: rotatedItemCountForCommit,
            grantProvenanceDigest: randomBase64(24),
            reason: 'org_shared_vault_ops_rotation_commit',
        },
    });
    assert.equal(rotateCommit.status, 200, 'rotate-commit should succeed with resumed lock token');
    const keyVersionAfterRotate = Number(rotateCommit.body?.keyState?.keyVersion || 0);
    assert.ok(
        keyVersionAfterRotate > keyVersionBeforeRotate,
        'rotate-commit should increment vault key version'
    );

    const rotateResumeAfterCommit = await request(`/api/orgs/${org.id}/vaults/${secondaryVaultId}/keys/rotate-resume`, {
        method: 'POST',
        headers: ownerActor.headers,
        body: {
            rotateLockToken: true,
        },
    });
    assert.equal(rotateResumeAfterCommit.status, 409, 'rotate-resume after commit should fail without pending job');
}

async function cleanupEntities(entities) {
    if (Array.isArray(entities.organizationIds) && entities.organizationIds.length > 0) {
        await prisma.organization.deleteMany({
            where: {
                id: {
                    in: entities.organizationIds.filter(Boolean),
                },
            },
        }).catch(() => null);
    }

    if (Array.isArray(entities.userIds) && entities.userIds.length > 0) {
        await prisma.user.deleteMany({
            where: {
                id: {
                    in: entities.userIds.filter(Boolean),
                },
            },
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

    const entities = {
        userIds: [],
        organizationIds: [],
    };

    try {
        const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
        await runSharedVaultOpsScenario(suffix, entities);
        console.log('PASS: organization shared vault operations hardening checks');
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
        // Ignore disconnect failures during teardown.
    }
});
