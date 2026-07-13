const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const http = require('node:http');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'jwtsecrettestpepper-0123456789abcdef';
process.env.EMAIL_LOOKUP_PEPPER = process.env.EMAIL_LOOKUP_PEPPER || 'emaillookuptestpepper-0123456789abcdef';
process.env.EMAIL_ENCRYPTION_KEY = process.env.EMAIL_ENCRYPTION_KEY || 'emailencryptiontestkey-0123456789abcdef';
process.env.DATA_AT_REST_KEY = process.env.DATA_AT_REST_KEY || 'atresttestkey-0123456789abcdef';
process.env.ORG_REQUIRE_KEY_TRANSPARENCY_FOR_V3_GRANTS = 'true';
process.env.ORG_REQUIRE_KEY_TRANSPARENCY_FOR_V3_GRANT_ISSUER = 'true';
process.env.ORG_ENFORCE_V3_ORG_CRYPTO_RUNTIME_BINDING = 'true';
process.env.ORG_ENFORCE_V3_GRANT_SIGNATURE_VERIFY = 'false';
process.env.ORG_ENFORCE_V3_ITEM_SIGNATURE_VERIFY = 'false';
process.env.ORG_REQUIRE_APPROVAL_BINDING_FOR_V3_GRANTS = 'true';
process.env.ORG_REQUIRE_ROOT_CONTRACT_BINDING_FOR_V3_GRANTS = 'true';
process.env.ORG_AUTO_LOCK_V3_GRANT_ENVELOPE = 'true';
process.env.ORG_AUTO_LOCK_V3_ITEM_ENVELOPE = 'true';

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
                        // Non-JSON payload.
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

function randomBase64Url(bytes = 24) {
    return crypto.randomBytes(bytes).toString('base64url');
}

function encodeBase64Json(payload) {
    return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64');
}

function buildEncryptedField(seed) {
    return {
        ct: Buffer.from(`${seed}:${Date.now()}:${Math.random()}`, 'utf8').toString('base64'),
        nonce: randomBase64(12),
    };
}

function buildEncryptedFieldV2(seed) {
    return {
        ciphertext: Buffer.from(`${seed}:${Date.now()}:${Math.random()}`, 'utf8').toString('base64'),
        nonce: randomBase64(12),
    };
}

function buildOrganizationGrantCiphertextEnvelopeV3(options) {
    return encodeBase64Json({
        v: 3,
        kind: 'zerokey-org-vault-grant-v3',
        scope: 'organization-vault-grant',
        alg: 'AES-256-GCM',
        orgId: String(options.organizationId || '').trim(),
        vaultId: String(options.vaultId || '').trim(),
        memberId: String(options.memberId || '').trim(),
        vaultKeyVersion: Number(options.vaultKeyVersion || 0),
        grantVersion: Number(options.grantVersion || 0),
        permissions: {
            canRead: true,
            canWrite: true,
            canManage: false,
            canExport: false,
        },
        wrappedSharedVaultKey: randomBase64(48),
        aadDigest: randomBase64Url(24),
        runtimeContext: {
            kind: 'zerokey-org-runtime-v3',
            executionMode: 'organization_ork_svk_itemkey',
            organizationId: String(options.organizationId || '').trim(),
            vaultId: String(options.vaultId || '').trim(),
            hierarchySchemaVersion: Number(options.hierarchySchemaVersion || 0),
            organizationRootKeyVersion: Number(options.organizationRootKeyVersion || 0),
            vaultKeyVersion: Number(options.vaultKeyVersion || 0),
            grantVersion: Number(options.grantVersion || 0),
            issuerMemberId: String(options.issuerMemberId || '').trim(),
        },
        issuerSignature: randomBase64(64),
    });
}

function buildOrganizationGrantCiphertextEnvelopeV2(options) {
    return encodeBase64Json({
        v: 2,
        kind: 'organization-member-grant-envelope-v2',
        scope: 'organization-vault-grant',
        alg: 'AES-256-GCM',
        ciphertext: randomBase64(48),
        nonce: randomBase64(12),
        keyHint: randomBase64Url(12),
        provenance: {
            organizationId: String(options.organizationId || '').trim(),
            vaultId: String(options.vaultId || '').trim(),
            memberId: String(options.memberId || '').trim(),
            hierarchySchemaVersion: Number(options.hierarchySchemaVersion || 0),
            organizationRootKeyVersion: Number(options.organizationRootKeyVersion || 0),
            vaultKeyVersion: Number(options.vaultKeyVersion || 0),
            grantVersion: Number(options.grantVersion || 0),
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

function buildOrganizationItemCiphertextEnvelopeV3(options) {
    return encodeBase64Json({
        v: 3,
        kind: 'zerokey-org-item-envelope-v3',
        scope: 'organization-item',
        alg: 'AES-256-GCM',
        binding: {
            orgId: String(options.organizationId || '').trim(),
            vaultId: String(options.vaultId || '').trim(),
            itemId: String(options.itemId || '').trim(),
            itemType: 'login',
            itemVersion: Number(options.itemVersion || 0),
            vaultKeyVersion: Number(options.vaultKeyVersion || 0),
            keyVersion: Number(options.itemKeyVersion || 1),
            grantVersion: Number(options.grantVersion || 0),
            actorMemberId: String(options.actorMemberId || '').trim(),
            createdByMemberId: String(options.createdByMemberId || '').trim(),
        },
        itemKeyEnvelope: {
            wrappedItemKey: randomBase64(48),
            nonce: randomBase64(12),
            aadDigest: randomBase64Url(24),
        },
        runtimeContext: {
            kind: 'zerokey-org-runtime-v3',
            executionMode: 'organization_ork_svk_itemkey',
            organizationId: String(options.organizationId || '').trim(),
            vaultId: String(options.vaultId || '').trim(),
            hierarchySchemaVersion: Number(options.hierarchySchemaVersion || 0),
            organizationRootKeyVersion: Number(options.organizationRootKeyVersion || 0),
            vaultKeyVersion: Number(options.vaultKeyVersion || 0),
            grantVersion: Number(options.grantVersion || 0),
            clientRuntime: 'zerokey-web-org-runtime-v3-test',
        },
        fields: {
            title: buildEncryptedField('title'),
            username: buildEncryptedField('username'),
            password: buildEncryptedField('password'),
            url: buildEncryptedField('url'),
            notes: buildEncryptedField('notes'),
            totpSeed: buildEncryptedField('totp'),
        },
        replay: {
            sequenceNumber: Number(options.sequenceNumber || 1),
            previousEnvelopeHash: String(options.previousEnvelopeHash || ''),
        },
        clientSignature: randomBase64(64),
    });
}

function buildOrganizationItemCiphertextEnvelopeV2(seed) {
    const safeSeed = String(seed || 'item');
    return encodeBase64Json({
        v: 2,
        kind: 'organization-item-envelope-v2',
        scope: 'organization-item',
        alg: 'AES-256-GCM',
        fields: {
            title: buildEncryptedFieldV2(`${safeSeed}:title`),
            username: buildEncryptedFieldV2(`${safeSeed}:username`),
            password: buildEncryptedFieldV2(`${safeSeed}:password`),
            url: buildEncryptedFieldV2(`${safeSeed}:url`),
            notes: buildEncryptedFieldV2(`${safeSeed}:notes`),
            totpSeed: buildEncryptedFieldV2(`${safeSeed}:totp`),
        },
    });
}

async function seedUserWithSession(suffix, label) {
    const email = `org-v3-integration-${label}-${suffix}@example.com`;
    const deviceId = `org-v3-integration-device-${label}-${suffix}`;
    const sessionToken = createSessionToken();
    const csrfToken = createCsrfToken();

    const user = await prisma.user.create({
        data: {
            emailLookupHash: hashEmailLookup(email),
            emailEncrypted: encryptEmail(email),
            passwordHash: hashAuthVerifier(`OrgV3Integration!${suffix}`),
            recoveryHash: hashRecoveryVerifier(`ORG-V3-INTEGRATION-RECOVERY-${label}-${suffix}`),
        },
    });

    const device = await prisma.userDevice.create({
        data: {
            userId: user.id,
            deviceId,
            deviceNumber: 1,
            label: `Org V3 Integration ${label} Device`,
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
            name: `Org V3 Integration ${suffix}`,
            slug: `org-v3-integration-${suffix}`.slice(0, 80),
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
            descriptionEncrypted: Buffer.from('V3 hardening integration test vault', 'utf8').toString('base64'),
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
    assert.equal(response.status, 200, 'key hierarchy endpoint should return 200');
    return response.body?.keyHierarchy || null;
}

function resolveVaultContext(keyHierarchy, vaultId) {
    const rows = Array.isArray(keyHierarchy?.vaultKeys) ? keyHierarchy.vaultKeys : [];
    const state = rows.find((entry) => String(entry?.vaultId || '') === String(vaultId || ''));
    assert.ok(state, 'vault key state should exist for vault');
    return {
        hierarchySchemaVersion: Number(keyHierarchy?.schemaVersion || 0),
        organizationRootKeyVersion: Number(keyHierarchy?.organizationRootKey?.keyVersion || 0),
        vaultKeyVersion: Number(state?.keyVersion || 0),
        grantVersion: Number(state?.grantVersion || 0),
        grantProvenanceDigest: String(state?.grantProvenanceDigest || '').trim(),
    };
}

function extractChain(metadata) {
    const chain = metadata && typeof metadata === 'object' ? metadata.auditChain : null;
    if (!chain || typeof chain !== 'object') return null;
    const previousChainHash = String(chain.previousChainHash || '');
    const chainHash = String(chain.chainHash || '');
    if (!chainHash) return null;
    return { previousChainHash, chainHash };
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

async function runScenario(suffix, entities) {
    const ownerActor = await seedUserWithSession(suffix, 'owner');
    const memberActor = await seedUserWithSession(suffix, 'member');
    const org = await seedOrganization(suffix, ownerActor.userId);
    const ownerMembership = await seedMembership(org.id, ownerActor.userId, 'owner');
    const memberMembership = await seedMembership(org.id, memberActor.userId, 'member');

    entities.userIds.push(ownerActor.userId, memberActor.userId);
    entities.organizationIds.push(org.id);

    const vaultId = await createVault(org.id, ownerActor.headers, 'V3 Test Vault');
    const keyHierarchy = await getKeyHierarchy(org.id, ownerActor.headers);
    const vaultContext = resolveVaultContext(keyHierarchy, vaultId);

    const directoryBefore = await request(`/api/orgs/${org.id}/security/public-keys`, {
        headers: ownerActor.headers,
    });
    assert.equal(directoryBefore.status, 200, 'owner should read key directory');
    const rootHashBefore = String(directoryBefore.body?.keyTransparency?.rootHash || '');
    assert.ok(rootHashBefore, 'initial key transparency root hash should exist');

    const v3GrantEnvelopeMissingProof = buildOrganizationGrantCiphertextEnvelopeV3({
        organizationId: org.id,
        vaultId,
        memberId: memberMembership.id,
        issuerMemberId: ownerMembership.id,
        hierarchySchemaVersion: vaultContext.hierarchySchemaVersion,
        organizationRootKeyVersion: vaultContext.organizationRootKeyVersion,
        vaultKeyVersion: vaultContext.vaultKeyVersion,
        grantVersion: vaultContext.grantVersion + 1,
    });
    const issueWithoutProof = await request(`/api/orgs/${org.id}/grants`, {
        method: 'POST',
        headers: ownerActor.headers,
        body: {
            memberId: memberMembership.id,
            vaultId,
            grantVersion: vaultContext.grantVersion + 1,
            grantCiphertext: v3GrantEnvelopeMissingProof,
            recipientKeyPurpose: 'encryption',
        },
    });
    assert.equal(
        issueWithoutProof.status,
        409,
        'strict approval-binding policy should reject early v3 grant issuance before transparency proof checks'
    );
    assert.equal(
        String(issueWithoutProof.body?.code || ''),
        'ORG_APPROVAL_BINDING_REQUIRED',
        'strict approval-binding policy should return ORG_APPROVAL_BINDING_REQUIRED'
    );

    const registerIssuerSigning = await request(`/api/orgs/${org.id}/security/public-keys`, {
        method: 'POST',
        headers: ownerActor.headers,
        body: {
            memberId: ownerMembership.id,
            keyPurpose: 'signing',
            publicKey: randomBase64(48),
            reason: 'integration_issuer_signing_key',
        },
    });
    assert.equal(registerIssuerSigning.status, 201, 'owner signing key registration should succeed');
    const rootHashAfterIssuerRegister = String(registerIssuerSigning.body?.rootHash || '');
    assert.notEqual(
        rootHashAfterIssuerRegister,
        rootHashBefore,
        'root hash should change after first key registration'
    );

    const registerMemberEncryption = await request(`/api/orgs/${org.id}/security/public-keys`, {
        method: 'POST',
        headers: ownerActor.headers,
        body: {
            memberId: memberMembership.id,
            keyPurpose: 'encryption',
            publicKey: randomBase64(48),
            reason: 'integration_member_encryption_key',
        },
    });
    assert.equal(registerMemberEncryption.status, 201, 'member encryption key registration should succeed');
    const memberKeyFingerprint = String(registerMemberEncryption.body?.keyFingerprint || '').trim();
    assert.ok(memberKeyFingerprint, 'member key fingerprint should be returned');
    const rootHashAfterMemberRegister = String(registerMemberEncryption.body?.rootHash || '');
    assert.notEqual(
        rootHashAfterMemberRegister,
        rootHashAfterIssuerRegister,
        'root hash should change after second key registration'
    );

    const rotateMemberEncryption = await request(`/api/orgs/${org.id}/security/public-keys`, {
        method: 'POST',
        headers: ownerActor.headers,
        body: {
            memberId: memberMembership.id,
            keyPurpose: 'encryption',
            publicKey: randomBase64(48),
            reason: 'integration_member_encryption_rotate',
        },
    });
    assert.equal(rotateMemberEncryption.status, 201, 'member key rotation should succeed');
    assert.equal(String(rotateMemberEncryption.body?.event || ''), 'rotate', 'second unique member key should be rotate event');
    const rootHashAfterRotate = String(rotateMemberEncryption.body?.rootHash || '');
    assert.notEqual(
        rootHashAfterRotate,
        rootHashAfterMemberRegister,
        'root hash should change after key rotation'
    );
    const rootContractAfterRotate = await request(`/api/orgs/${org.id}/security/public-keys/root-contract?includeAnchors=true&limit=10&includeInclusionProofForRootHash=${encodeURIComponent(rootHashAfterRotate)}`, {
        headers: ownerActor.headers,
    });
    assert.equal(rootContractAfterRotate.status, 200, 'owner should access key transparency root contract');
    assert.equal(
        String(rootContractAfterRotate.body?.rootContract?.latestRootHash || ''),
        rootHashAfterRotate,
        'root contract latest root should align with directory root hash'
    );
    assert.ok(
        Number(rootContractAfterRotate.body?.rootContract?.anchorCount || 0) >= 3,
        'root contract should include bootstrap/register/rotate anchor history'
    );
    assert.equal(
        Boolean(rootContractAfterRotate.body?.storage?.externalStoreAvailable),
        true,
        'root contract endpoint should surface external root-contract store availability'
    );
    assert.ok(
        Number(rootContractAfterRotate.body?.storage?.externalAnchorCount || 0) >= 3,
        'external root-contract store should preserve anchored history after key rotation'
    );
    assert.equal(
        Boolean(rootContractAfterRotate.body?.inclusionProof?.ok),
        true,
        'root-contract endpoint should return inclusion proof for requested anchored root hash'
    );
    assert.equal(
        String(rootContractAfterRotate.body?.inclusionProof?.requestedRootHash || ''),
        rootHashAfterRotate,
        'inclusion proof should bind to requested root hash'
    );
    assert.ok(
        Number(rootContractAfterRotate.body?.inclusionProof?.pathLength || 0) >= 1,
        'inclusion proof path should contain at least one anchor node'
    );
    const memberProofAfterRotate = await request(
        `/api/orgs/${org.id}/security/public-keys/${memberMembership.id}/proof?keyPurpose=encryption&includeRootContract=true&includeRootAnchors=true&rootAnchorLimit=5`,
        { headers: ownerActor.headers }
    );
    assert.equal(memberProofAfterRotate.status, 200, 'member proof with root contract context should resolve');
    assert.equal(
        Boolean(memberProofAfterRotate.body?.rootContractVerification?.ok),
        true,
        'member proof should verify against root contract'
    );
    assert.equal(
        Boolean(memberProofAfterRotate.body?.rootContractVerification?.anchored),
        true,
        'member proof should be explicitly anchored in root contract'
    );
    assert.ok(
        String(memberProofAfterRotate.body?.rootContractVerification?.source || '').length > 0,
        'member proof verification should expose root-contract source diagnostics'
    );
    assert.equal(
        Boolean(memberProofAfterRotate.body?.rootContractInclusionProof?.ok),
        true,
        'member proof endpoint should return root-contract inclusion proof for proof root hash'
    );
    assert.equal(
        String(memberProofAfterRotate.body?.rootContractInclusionProof?.requestedRootHash || ''),
        String(memberProofAfterRotate.body?.proof?.rootHash || ''),
        'member proof inclusion proof should bind to proof root hash'
    );

    const keyHierarchyAfterRegistration = await getKeyHierarchy(org.id, ownerActor.headers);
    const vaultContextAfterRegistration = resolveVaultContext(keyHierarchyAfterRegistration, vaultId);
    const directPermission = await request(`/api/orgs/${org.id}/vaults/${vaultId}/permissions`, {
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
    assert.equal(directPermission.status, 200, 'owner should grant member read permission for pending issuance queue');
    const approvalsConfigUpdate = await request(`/api/orgs/${org.id}/approvals/config`, {
        method: 'PUT',
        headers: ownerActor.headers,
        body: {
            config: {
                matrix: [
                    {
                        id: 'integration-low-owner',
                        label: 'Integration Low Risk',
                        riskLevel: 'low',
                        requiredApprovals: 1,
                        allowedRoles: ['owner'],
                        escalateAfterMinutes: 60,
                        requireOwner: true,
                    },
                    {
                        id: 'integration-medium-owner',
                        label: 'Integration Medium Risk',
                        riskLevel: 'medium',
                        requiredApprovals: 1,
                        allowedRoles: ['owner'],
                        escalateAfterMinutes: 60,
                        requireOwner: true,
                    },
                    {
                        id: 'integration-high-owner',
                        label: 'Integration High Risk',
                        riskLevel: 'high',
                        requiredApprovals: 1,
                        allowedRoles: ['owner'],
                        escalateAfterMinutes: 60,
                        requireOwner: true,
                    },
                    {
                        id: 'integration-critical-owner',
                        label: 'Integration Critical Risk',
                        riskLevel: 'critical',
                        requiredApprovals: 1,
                        allowedRoles: ['owner'],
                        escalateAfterMinutes: 60,
                        requireOwner: true,
                    },
                ],
            },
        },
    });
    assert.equal(approvalsConfigUpdate.status, 200, 'owner should configure approval matrix for strict approval-binding checks');
    const pendingIssuanceQueue = await request(`/api/orgs/${org.id}/grants/pending-issuance`, {
        headers: ownerActor.headers,
    });
    assert.equal(pendingIssuanceQueue.status, 200, 'pending issuance queue should resolve');
    const pendingEntries = Array.isArray(pendingIssuanceQueue.body?.pending) ? pendingIssuanceQueue.body.pending : [];
    const pendingEntry = pendingEntries.find(
        (entry) => String(entry?.memberId || '') === memberMembership.id && String(entry?.vaultId || '') === vaultId
    );
    assert.ok(pendingEntry, 'pending issuance queue should include target member/vault pair');
    const pendingApprovalRequestKey = String(pendingEntry?.approvalBinding?.requestKey || '');
    const pendingApprovalRequestDigest = String(pendingEntry?.approvalBinding?.digest || '');
    assert.ok(pendingApprovalRequestKey, 'pending issuance entry should include approval request key');
    assert.ok(pendingApprovalRequestDigest, 'pending issuance entry should include approval request digest');
    assert.equal(Boolean(pendingEntry?.approvalBinding?.ready), false, 'approval binding should be pending before decision');
    const v3GrantEnvelopeWithProof = buildOrganizationGrantCiphertextEnvelopeV3({
        organizationId: org.id,
        vaultId,
        memberId: memberMembership.id,
        issuerMemberId: ownerMembership.id,
        hierarchySchemaVersion: vaultContextAfterRegistration.hierarchySchemaVersion,
        organizationRootKeyVersion: vaultContextAfterRegistration.organizationRootKeyVersion,
        vaultKeyVersion: vaultContextAfterRegistration.vaultKeyVersion,
        grantVersion: vaultContextAfterRegistration.grantVersion + 1,
    });
    const issueWithPendingApprovalBinding = await request(`/api/orgs/${org.id}/grants`, {
        method: 'POST',
        headers: ownerActor.headers,
        body: {
            memberId: memberMembership.id,
            vaultId,
            grantVersion: vaultContextAfterRegistration.grantVersion + 1,
            grantCiphertext: v3GrantEnvelopeWithProof,
            recipientKeyPurpose: 'encryption',
            recipientKeyFingerprint: String(rotateMemberEncryption.body?.keyFingerprint || ''),
            issuerKeyFingerprint: String(registerIssuerSigning.body?.keyFingerprint || ''),
            recipientKeyTransparencyRootHash: rootHashAfterRotate,
            issuerKeyTransparencyRootHash: rootHashAfterRotate,
            approvalRequestKey: pendingApprovalRequestKey,
            approvalRequestDigest: pendingApprovalRequestDigest,
        },
    });
    assert.equal(
        issueWithPendingApprovalBinding.status,
        409,
        'v3 grant issuance should fail when approval binding is not ready under strict policy'
    );
    assert.equal(
        String(issueWithPendingApprovalBinding.body?.code || ''),
        'ORG_APPROVAL_BINDING_REQUIRED',
        'pending approval binding should return ORG_APPROVAL_BINDING_REQUIRED'
    );
    const decisionApprove = await request(`/api/orgs/${org.id}/approvals/grants/${memberMembership.id}/${vaultId}/decision`, {
        method: 'POST',
        headers: ownerActor.headers,
        body: {
            decision: 'approve',
            reason: 'integration_approval_binding_ready',
        },
    });
    assert.equal(decisionApprove.status, 200, 'owner approval decision should succeed for strict approval-binding flow');
    assert.equal(Boolean(decisionApprove.body?.readyForIssuance), true, 'approval decision should mark request ready for issuance');
    const readyApprovalRequestKey = String(decisionApprove.body?.approvalBinding?.requestKey || '');
    const readyApprovalRequestDigest = String(decisionApprove.body?.approvalBinding?.digest || '');
    assert.equal(readyApprovalRequestKey, pendingApprovalRequestKey, 'approval request key should remain stable after readiness');
    assert.ok(readyApprovalRequestDigest, 'ready approval binding digest should be returned');
    assert.equal(Boolean(decisionApprove.body?.approvalBinding?.ready), true, 'approval binding response should mark ready state');
    const issueWithoutApprovalDigest = await request(`/api/orgs/${org.id}/grants`, {
        method: 'POST',
        headers: ownerActor.headers,
        body: {
            memberId: memberMembership.id,
            vaultId,
            grantVersion: vaultContextAfterRegistration.grantVersion + 1,
            grantCiphertext: v3GrantEnvelopeWithProof,
            recipientKeyPurpose: 'encryption',
            recipientKeyFingerprint: String(rotateMemberEncryption.body?.keyFingerprint || ''),
            issuerKeyFingerprint: String(registerIssuerSigning.body?.keyFingerprint || ''),
            recipientKeyTransparencyRootHash: rootHashAfterRotate,
            issuerKeyTransparencyRootHash: rootHashAfterRotate,
            approvalRequestKey: readyApprovalRequestKey,
        },
    });
    assert.equal(issueWithoutApprovalDigest.status, 409, 'strict policy should reject v3 grant issuance without approval digest');
    assert.equal(
        String(issueWithoutApprovalDigest.body?.code || ''),
        'ORG_APPROVAL_BINDING_REQUIRED',
        'missing approval digest should return ORG_APPROVAL_BINDING_REQUIRED'
    );
    const issueWithMismatchedApprovalDigest = await request(`/api/orgs/${org.id}/grants`, {
        method: 'POST',
        headers: ownerActor.headers,
        body: {
            memberId: memberMembership.id,
            vaultId,
            grantVersion: vaultContextAfterRegistration.grantVersion + 1,
            grantCiphertext: v3GrantEnvelopeWithProof,
            recipientKeyPurpose: 'encryption',
            recipientKeyFingerprint: String(rotateMemberEncryption.body?.keyFingerprint || ''),
            issuerKeyFingerprint: String(registerIssuerSigning.body?.keyFingerprint || ''),
            recipientKeyTransparencyRootHash: rootHashAfterRotate,
            issuerKeyTransparencyRootHash: rootHashAfterRotate,
            approvalRequestKey: readyApprovalRequestKey,
            approvalRequestDigest: `${readyApprovalRequestDigest}-mismatch`,
        },
    });
    assert.equal(issueWithMismatchedApprovalDigest.status, 409, 'mismatched approval digest should be rejected');
    assert.equal(
        String(issueWithMismatchedApprovalDigest.body?.code || ''),
        'ORG_CONFLICT',
        'mismatched approval digest should return ORG_CONFLICT'
    );
    const issueWithoutRootBinding = await request(`/api/orgs/${org.id}/grants`, {
        method: 'POST',
        headers: ownerActor.headers,
        body: {
            memberId: memberMembership.id,
            vaultId,
            grantVersion: vaultContextAfterRegistration.grantVersion + 1,
            grantCiphertext: v3GrantEnvelopeWithProof,
            recipientKeyPurpose: 'encryption',
            recipientKeyFingerprint: String(rotateMemberEncryption.body?.keyFingerprint || ''),
            issuerKeyFingerprint: String(registerIssuerSigning.body?.keyFingerprint || ''),
            approvalRequestKey: readyApprovalRequestKey,
            approvalRequestDigest: readyApprovalRequestDigest,
        },
    });
    assert.equal(issueWithoutRootBinding.status, 409, 'v3 grant issuance should require root-hash binding when policy enabled');
    assert.equal(
        String(issueWithoutRootBinding.body?.code || ''),
        'ORG_KEY_TRANSPARENCY_ROOT_BINDING_REQUIRED',
        'missing root binding should return ORG_KEY_TRANSPARENCY_ROOT_BINDING_REQUIRED'
    );
    const denyWithoutRootBinding = await request(`/api/orgs/${org.id}/grants/deny`, {
        method: 'POST',
        headers: ownerActor.headers,
        body: {
            memberId: memberMembership.id,
            vaultId,
            grantVersion: vaultContextAfterRegistration.grantVersion + 1,
            grantCiphertext: v3GrantEnvelopeWithProof,
            recipientKeyPurpose: 'encryption',
            recipientKeyFingerprint: String(rotateMemberEncryption.body?.keyFingerprint || ''),
            issuerKeyFingerprint: String(registerIssuerSigning.body?.keyFingerprint || ''),
            reason: 'integration_root_binding_required_for_deny',
        },
    });
    assert.equal(denyWithoutRootBinding.status, 409, 'v3 grant deny should require root-hash binding when policy enabled');
    assert.equal(
        String(denyWithoutRootBinding.body?.code || ''),
        'ORG_KEY_TRANSPARENCY_ROOT_BINDING_REQUIRED',
        'missing deny root binding should return ORG_KEY_TRANSPARENCY_ROOT_BINDING_REQUIRED'
    );
    const issueWithProof = await request(`/api/orgs/${org.id}/grants`, {
        method: 'POST',
        headers: ownerActor.headers,
        body: {
            memberId: memberMembership.id,
            vaultId,
            grantVersion: vaultContextAfterRegistration.grantVersion + 1,
            grantCiphertext: v3GrantEnvelopeWithProof,
            recipientKeyPurpose: 'encryption',
            recipientKeyFingerprint: String(rotateMemberEncryption.body?.keyFingerprint || ''),
            issuerKeyFingerprint: String(registerIssuerSigning.body?.keyFingerprint || ''),
            recipientKeyTransparencyRootHash: rootHashAfterRotate,
            issuerKeyTransparencyRootHash: rootHashAfterRotate,
            approvalRequestKey: readyApprovalRequestKey,
            approvalRequestDigest: readyApprovalRequestDigest,
        },
    });
    assert.equal(issueWithProof.status, 201, 'v3 grant issuance should succeed after key proofs exist');
    const keyHierarchyAfterGrantIssue = await getKeyHierarchy(org.id, ownerActor.headers);
    const vaultContextAfterGrantIssue = resolveVaultContext(keyHierarchyAfterGrantIssue, vaultId);
    const legacyGrantAfterV3LockCiphertext = buildOrganizationGrantCiphertextEnvelopeV2({
        organizationId: org.id,
        vaultId,
        memberId: memberMembership.id,
        hierarchySchemaVersion: vaultContextAfterGrantIssue.hierarchySchemaVersion,
        organizationRootKeyVersion: vaultContextAfterGrantIssue.organizationRootKeyVersion,
        vaultKeyVersion: vaultContextAfterGrantIssue.vaultKeyVersion,
        grantVersion: vaultContextAfterGrantIssue.grantVersion + 1,
    });
    const issueLegacyAfterV3Lock = await request(`/api/orgs/${org.id}/grants`, {
        method: 'POST',
        headers: ownerActor.headers,
        body: {
            memberId: memberMembership.id,
            vaultId,
            grantVersion: vaultContextAfterGrantIssue.grantVersion + 1,
            grantCiphertext: legacyGrantAfterV3LockCiphertext,
        },
    });
    assert.equal(issueLegacyAfterV3Lock.status, 400, 'legacy v2 grant should be blocked once org grant profile is locked to v3');
    assert.equal(
        String(issueLegacyAfterV3Lock.body?.code || ''),
        'ORG_VALIDATION_FAILED',
        'legacy grant rejection should return ORG_VALIDATION_FAILED'
    );
    assert.equal(
        String(issueLegacyAfterV3Lock.body?.error || '').includes('v3 is required by policy'),
        true,
        'legacy grant rejection should indicate v3 policy requirement'
    );

    const createV3ItemCiphertext = buildOrganizationItemCiphertextEnvelopeV3({
        organizationId: org.id,
        vaultId,
        itemId: `item-${suffix}`,
        itemVersion: 1,
        actorMemberId: ownerMembership.id,
        createdByMemberId: ownerMembership.id,
        hierarchySchemaVersion: vaultContextAfterGrantIssue.hierarchySchemaVersion,
        organizationRootKeyVersion: vaultContextAfterGrantIssue.organizationRootKeyVersion,
        vaultKeyVersion: vaultContextAfterGrantIssue.vaultKeyVersion,
        grantVersion: vaultContextAfterGrantIssue.grantVersion,
        sequenceNumber: 1,
        previousEnvelopeHash: '',
    });
    const createV3WrapHint = buildOrganizationItemWrapHintV2({
        organizationId: org.id,
        vaultId,
        ...vaultContextAfterGrantIssue,
        actorMemberId: ownerMembership.id,
    });
    const createItem = await request(`/api/orgs/${org.id}/vaults/${vaultId}/items`, {
        method: 'POST',
        headers: ownerActor.headers,
        body: {
            type: 'login',
            ciphertext: createV3ItemCiphertext,
            wrappedItemKey: createV3WrapHint,
        },
    });
    assert.equal(
        createItem.status,
        201,
        `v3 item create should succeed (status=${createItem.status}, body=${JSON.stringify(createItem.body)})`
    );
    const createdItemId = String(createItem.body?.itemId || '').trim();
    assert.ok(createdItemId, 'created v3 item id should be returned');

    const legacyItemCiphertextAfterV3Lock = buildOrganizationItemCiphertextEnvelopeV2(`${suffix}:legacy-create`);
    const createLegacyAfterV3Lock = await request(`/api/orgs/${org.id}/vaults/${vaultId}/items`, {
        method: 'POST',
        headers: ownerActor.headers,
        body: {
            type: 'login',
            ciphertext: legacyItemCiphertextAfterV3Lock,
            wrappedItemKey: createV3WrapHint,
        },
    });
    assert.equal(createLegacyAfterV3Lock.status, 400, 'legacy v2 item create should be blocked once item profile is locked to v3');
    assert.equal(
        String(createLegacyAfterV3Lock.body?.code || ''),
        'ORG_VALIDATION_FAILED',
        'legacy item create rejection should return ORG_VALIDATION_FAILED'
    );
    assert.equal(
        String(createLegacyAfterV3Lock.body?.error || '').includes('v3 is required by policy'),
        true,
        'legacy item create rejection should indicate v3 policy requirement'
    );

    const legacyUpdateCiphertextAfterV3Lock = buildOrganizationItemCiphertextEnvelopeV2(`${suffix}:legacy-update`);
    const updateLegacyAfterV3Lock = await request(`/api/orgs/${org.id}/items/${createdItemId}`, {
        method: 'PUT',
        headers: ownerActor.headers,
        body: {
            ciphertext: legacyUpdateCiphertextAfterV3Lock,
            wrappedItemKey: createV3WrapHint,
            itemVersion: 2,
        },
    });
    assert.equal(updateLegacyAfterV3Lock.status, 400, 'legacy v2 item update should be blocked once item profile is locked to v3');
    assert.equal(
        String(updateLegacyAfterV3Lock.body?.code || ''),
        'ORG_VALIDATION_FAILED',
        'legacy item update rejection should return ORG_VALIDATION_FAILED'
    );
    assert.equal(
        String(updateLegacyAfterV3Lock.body?.error || '').includes('v3 is required by policy'),
        true,
        'legacy item update rejection should indicate v3 policy requirement'
    );

    const staleVersionUpdateCiphertext = buildOrganizationItemCiphertextEnvelopeV3({
        organizationId: org.id,
        vaultId,
        itemId: createdItemId,
        itemVersion: 1,
        actorMemberId: ownerMembership.id,
        createdByMemberId: ownerMembership.id,
        hierarchySchemaVersion: vaultContextAfterGrantIssue.hierarchySchemaVersion,
        organizationRootKeyVersion: vaultContextAfterGrantIssue.organizationRootKeyVersion,
        vaultKeyVersion: vaultContextAfterGrantIssue.vaultKeyVersion,
        grantVersion: vaultContextAfterGrantIssue.grantVersion,
        sequenceNumber: 2,
        previousEnvelopeHash: randomBase64Url(24),
    });
    const staleVersionUpdate = await request(`/api/orgs/${org.id}/items/${createdItemId}`, {
        method: 'PUT',
        headers: ownerActor.headers,
        body: {
            ciphertext: staleVersionUpdateCiphertext,
            wrappedItemKey: createV3WrapHint,
            itemVersion: 1,
        },
    });
    assert.equal(staleVersionUpdate.status, 409, 'v3 update should reject stale itemVersion binding');
    assert.ok(
        ['ORG_CONFLICT', 'ORG_RUNTIME_CONTRACT_FAILED'].includes(String(staleVersionUpdate.body?.code || '')),
        'stale version should fail with conflict/runtime-contract guard'
    );

    const replayMismatchCiphertext = buildOrganizationItemCiphertextEnvelopeV3({
        organizationId: org.id,
        vaultId,
        itemId: createdItemId,
        itemVersion: 2,
        actorMemberId: ownerMembership.id,
        createdByMemberId: ownerMembership.id,
        hierarchySchemaVersion: vaultContextAfterGrantIssue.hierarchySchemaVersion,
        organizationRootKeyVersion: vaultContextAfterGrantIssue.organizationRootKeyVersion,
        vaultKeyVersion: vaultContextAfterGrantIssue.vaultKeyVersion,
        grantVersion: vaultContextAfterGrantIssue.grantVersion,
        sequenceNumber: 2,
        previousEnvelopeHash: randomBase64Url(24),
    });
    const replayMismatchUpdate = await request(`/api/orgs/${org.id}/items/${createdItemId}`, {
        method: 'PUT',
        headers: ownerActor.headers,
        body: {
            ciphertext: replayMismatchCiphertext,
            wrappedItemKey: createV3WrapHint,
            itemVersion: 2,
        },
    });
    assert.equal(replayMismatchUpdate.status, 409, 'v3 update should reject replay previous-hash mismatch');
    assert.ok(
        ['ORG_CONFLICT', 'ORG_RUNTIME_CONTRACT_FAILED'].includes(String(replayMismatchUpdate.body?.code || '')),
        'replay mismatch should fail with conflict/runtime-contract guard'
    );

    const offboardMember = await request(`/api/orgs/${org.id}/members/${memberMembership.id}/offboard`, {
        method: 'POST',
        headers: ownerActor.headers,
        body: {
            reason: 'org_v3_integration_offboard',
            rotateAffectedVaults: true,
        },
    });
    assert.equal(offboardMember.status, 200, 'offboard should succeed');
    assert.ok(
        Number(offboardMember.body?.revokedTransparencyKeyCount || 0) >= 1,
        'offboard should revoke member transparency keys'
    );
    const rootHashAfterOffboard = await request(`/api/orgs/${org.id}/security/public-keys`, {
        headers: ownerActor.headers,
    });
    assert.equal(rootHashAfterOffboard.status, 200, 'owner should still read key directory after offboard');
    assert.notEqual(
        String(rootHashAfterOffboard.body?.keyTransparency?.rootHash || ''),
        rootHashAfterRotate,
        'root hash should change after offboard key revocation'
    );

    const proofAfterOffboard = await request(`/api/orgs/${org.id}/security/public-keys/${memberMembership.id}/proof?keyPurpose=encryption`, {
        headers: ownerActor.headers,
    });
    assert.equal(proofAfterOffboard.status, 404, 'offboarded member key proof should no longer resolve as active');
    const rootContractAfterOffboard = await request(`/api/orgs/${org.id}/security/public-keys/root-contract`, {
        headers: ownerActor.headers,
    });
    assert.equal(rootContractAfterOffboard.status, 200, 'owner should access root contract after offboard');
    assert.equal(
        String(rootContractAfterOffboard.body?.rootContract?.latestRootHash || ''),
        String(rootHashAfterOffboard.body?.keyTransparency?.rootHash || ''),
        'root contract should track latest root hash after offboard revoke'
    );
    assert.ok(
        Number(rootContractAfterOffboard.body?.storage?.externalAnchorCount || 0)
            >= Number(rootContractAfterOffboard.body?.rootContract?.anchorCount || 0),
        'external root-contract store should stay aligned after offboard revocation'
    );

    const activityResponse = await request(`/api/orgs/${org.id}/activity?limit=40`, {
        headers: ownerActor.headers,
    });
    assert.equal(activityResponse.status, 200, 'owner should read organization activity');
    const events = Array.isArray(activityResponse.body?.events) ? activityResponse.body.events : [];
    const chains = events.map((entry) => extractChain(entry?.metadata)).filter(Boolean);
    assert.ok(chains.length >= 2, 'activity should include linked audit chain metadata');
    let linkedPairFound = false;
    for (let index = 0; index < chains.length - 1; index += 1) {
        const latest = chains[index];
        const previous = chains[index + 1];
        if (latest.previousChainHash && latest.previousChainHash === previous.chainHash) {
            linkedPairFound = true;
            assert.notEqual(latest.chainHash, previous.chainHash, 'adjacent chain hashes must differ');
            break;
        }
    }
    assert.equal(linkedPairFound, true, 'activity chain should link each event to previous hash');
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
        await runScenario(suffix, entities);
        console.log('PASS: organization v3 integration hardening checks');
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
