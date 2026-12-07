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

function buildOrganizationGrantCiphertextEnvelopeV2(options) {
    return encodeBase64Json({
        v: 2,
        kind: 'organization-member-grant-envelope-v2',
        scope: 'organization-vault-grant',
        alg: 'AES-256-GCM',
        provenance: {
            organizationId: String(options.organizationId || '').trim(),
            vaultId: String(options.vaultId || '').trim(),
            memberId: String(options.memberId || '').trim(),
            hierarchySchemaVersion: Number(options.hierarchySchemaVersion || 0),
            organizationRootKeyVersion: Number(options.organizationRootKeyVersion || 0),
            vaultKeyVersion: Number(options.vaultKeyVersion || 0),
            grantVersion: Number(options.grantVersion || 0),
        },
        grant: {
            wrappedVaultKeyCiphertext: randomBase64(48),
            wrappedVaultKeyNonce: randomBase64(12),
        },
    });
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
            canWrite: false,
            canManage: false,
            canExport: false,
        },
        wrappedSharedVaultKey: randomBase64(48),
        aadDigest: crypto.randomBytes(24).toString('base64url'),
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

async function seedUserWithSession(suffix, label) {
    const email = `org-policy-approval-${label}-${suffix}@example.com`;
    const deviceId = `org-policy-approval-device-${label}-${suffix}`;
    const sessionToken = createSessionToken();
    const csrfToken = createCsrfToken();

    const user = await prisma.user.create({
        data: {
            emailLookupHash: hashEmailLookup(email),
            emailEncrypted: encryptEmail(email),
            passwordHash: hashAuthVerifier(`OrgPolicyApprovalPassword!${suffix}`),
            recoveryHash: hashRecoveryVerifier(`ORG-POLICY-APPROVAL-RECOVERY-${label}-${suffix}`),
        },
    });

    const device = await prisma.userDevice.create({
        data: {
            userId: user.id,
            deviceId,
            deviceNumber: 1,
            label: `Org Policy Approval ${label} Device`,
        },
    });

    const session = await prisma.userSession.create({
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
        sessionId: session.id,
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

async function setActorStepUp(actor, stepUpAt, method = 'totp') {
    await prisma.userSession.update({
        where: { id: actor.sessionId },
        data: {
            stepUpAt,
            stepUpMethod: stepUpAt ? method : null,
        },
    });
}

async function seedOrganization(suffix, ownerUserId) {
    return prisma.organization.create({
        data: {
            name: `Org Policy Approval ${suffix}`,
            slug: `org-policy-approval-${suffix}`.slice(0, 80),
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
            descriptionEncrypted: Buffer.from('Policy/approval guarded vault', 'utf8').toString('base64'),
            departmentTagEncrypted: Buffer.from('security', 'utf8').toString('base64'),
        },
    });
    assert.equal(response.status, 201, 'vault creation should succeed');
    return String(response.body?.id || '').trim();
}

async function getKeyHierarchy(organizationId, headers) {
    const response = await request(`/api/orgs/${organizationId}/security/key-hierarchy`, {
        headers,
    });
    assert.equal(response.status, 200, 'key hierarchy request should succeed');
    return response.body?.keyHierarchy;
}

function resolveVaultBindingContext(keyHierarchy, vaultId) {
    const vaultRows = Array.isArray(keyHierarchy?.vaultKeys) ? keyHierarchy.vaultKeys : [];
    const vaultState = vaultRows.find((entry) => String(entry?.vaultId || '') === String(vaultId || ''));
    assert.ok(vaultState, 'vault state must exist in key hierarchy');
    return {
        hierarchySchemaVersion: Number(keyHierarchy?.schemaVersion || 0),
        organizationRootKeyVersion: Number(keyHierarchy?.organizationRootKey?.keyVersion || 0),
        vaultKeyVersion: Number(vaultState?.keyVersion || 0),
        grantVersion: Number(vaultState?.grantVersion || 0),
        grantProvenanceDigest: String(vaultState?.grantProvenanceDigest || '').trim(),
    };
}

async function runPolicyApprovalScenario(suffix, entities) {
    const ownerActor = await seedUserWithSession(suffix, 'owner');
    await grantFixtureActions(prisma, ownerActor, 'org_policy_update');
    const memberActor = await seedUserWithSession(suffix, 'member');
    const org = await seedOrganization(suffix, ownerActor.userId);

    entities.userIds.push(ownerActor.userId, memberActor.userId);
    entities.organizationIds.push(org.id);

    const ownerMembership = await seedMembership(org.id, ownerActor.userId, 'owner');
    const memberMembership = await seedMembership(org.id, memberActor.userId, 'member');

    const vaultId = await createVault(org.id, ownerActor.headers, 'Approval Guarded Vault');
    assert.ok(vaultId, 'created vault id should be returned');

    const hierarchy = await getKeyHierarchy(org.id, ownerActor.headers);
    const vaultContext = resolveVaultBindingContext(hierarchy, vaultId);

    const itemCreate = await request(`/api/orgs/${org.id}/vaults/${vaultId}/items`, {
        method: 'POST',
        headers: ownerActor.headers,
        body: {
            type: 'login',
            ciphertext: buildOrganizationItemCiphertextEnvelopeV2('approval-policy-item'),
            wrappedItemKey: buildOrganizationItemWrapHintV2({
                organizationId: org.id,
                vaultId,
                ...vaultContext,
                actorMemberId: ownerMembership.id,
            }),
        },
    });
    assert.equal(itemCreate.status, 201, 'owner should create test item');
    const itemId = String(itemCreate.body?.itemId || '').trim();
    assert.ok(itemId, 'item id should be returned');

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
    assert.equal(directPermission.status, 200, 'owner should grant direct read permission to member');

    const governanceUpdate = await request(`/api/orgs/${org.id}/vaults/${vaultId}/governance`, {
        method: 'PUT',
        headers: ownerActor.headers,
        body: {
            profile: {
                accessApprovalMode: 'require_approval',
                sensitivity: 'sensitive',
                notes: 'O3 hardening policy test',
            },
        },
    });
    assert.equal(governanceUpdate.status, 200, 'owner should update vault governance');
    assert.equal(
        String(governanceUpdate.body?.effective?.accessApprovalMode || ''),
        'require_approval',
        'vault governance should enforce approval mode'
    );
    const inheritedVaultId = await createVault(org.id, ownerActor.headers, 'Inherited Defaults Vault');
    assert.ok(inheritedVaultId, 'second vault should be created for inheritance checks');

    const policyDefaultsUpdate = await request(`/api/orgs/${org.id}/policies`, {
        method: 'PUT',
        headers: ownerActor.headers,
        body: {
            requireMfa: true,
            requireAdminPasskey: false,
            requireStepUpForExport: true,
            restrictExternalSharing: false,
            restrictQuickUnlock: true,
            sessionTimeoutMinutes: 30,
            requireDeviceApproval: false,
            vaultGovernanceDefaults: {
                accessApprovalMode: 'require_owner',
                exportStepUpMode: 'required',
                deviceApprovalMode: 'not_required',
                sensitivityAccessApprovalModes: {
                    standard: 'require_owner',
                    sensitive: 'require_owner',
                    critical: 'require_owner',
                },
            },
        },
    });
    assert.equal(policyDefaultsUpdate.status, 200, 'owner should update org policy defaults');
    assert.equal(
        String(policyDefaultsUpdate.body?.vaultGovernanceDefaults?.accessApprovalMode || ''),
        'require_owner',
        'policy update response should include organization governance defaults'
    );

    await setActorStepUp(ownerActor, null);
    const reportWithoutStepUp = await request(`/api/orgs/${org.id}/reports/generate`, {
        method: 'POST',
        headers: ownerActor.headers,
        body: {
            type: 'audit_events',
            rangeDays: 30,
            limit: 25,
        },
    });
    assert.equal(reportWithoutStepUp.status, 403, 'organization report export should require fresh step-up');
    assert.equal(
        Boolean(reportWithoutStepUp.body?.stepUpRequired),
        true,
        'org export gate should mark report generation as step-up protected'
    );
    assert.equal(
        String(reportWithoutStepUp.body?.action || ''),
        'org_export_policy',
        'org report export should identify the organization export policy action'
    );

    await setActorStepUp(ownerActor, new Date());
    const reportWithStepUp = await request(`/api/orgs/${org.id}/reports/generate`, {
        method: 'POST',
        headers: ownerActor.headers,
        body: {
            type: 'audit_events',
            rangeDays: 30,
            limit: 25,
        },
    });
    assert.equal(reportWithStepUp.status, 200, 'fresh step-up should allow organization report export');
    assert.equal(
        String(reportWithStepUp.body?.report?.type || ''),
        'audit_events',
        'organization report export should return the requested report type'
    );

    const exportPolicyRuleUpdate = await request(`/api/orgs/${org.id}/policy-engine/rules`, {
        method: 'PUT',
        headers: ownerActor.headers,
        body: {
            rules: [
                {
                    id: 'o3-limit-owner-report-export',
                    name: 'Limit owner report export',
                    description: 'O3 hardening check for report/export enforcement.',
                    enabled: true,
                    priority: 1,
                    scope: {
                        scopeType: 'organization',
                    },
                    conditions: [
                        { field: 'member_role', operator: 'eq', value: 'owner' },
                        { field: 'action_type', operator: 'eq', value: 'export' },
                    ],
                    actions: [
                        { type: 'limit_export' },
                    ],
                },
            ],
        },
    });
    assert.equal(exportPolicyRuleUpdate.status, 200, 'owner should add organization export policy rule');

    const reportBlockedByPolicyEngine = await request(`/api/orgs/${org.id}/reports/generate`, {
        method: 'POST',
        headers: ownerActor.headers,
        body: {
            type: 'audit_events',
            rangeDays: 30,
            limit: 25,
        },
    });
    assert.equal(reportBlockedByPolicyEngine.status, 403, 'policy engine should block organization report export');
    assert.equal(
        String(reportBlockedByPolicyEngine.body?.code || ''),
        'ORG_POLICY_RESTRICT_EXPORT',
        'policy engine export block should return ORG_POLICY_RESTRICT_EXPORT'
    );

    const clearExportPolicyRule = await request(`/api/orgs/${org.id}/policy-engine/rules`, {
        method: 'PUT',
        headers: ownerActor.headers,
        body: {
            rules: [],
        },
    });
    assert.equal(clearExportPolicyRule.status, 200, 'owner should clear temporary export policy rule');

    const inheritedGovernance = await request(`/api/orgs/${org.id}/vaults/${inheritedVaultId}/governance`, {
        headers: ownerActor.headers,
    });
    assert.equal(inheritedGovernance.status, 200, 'owner should fetch inherited vault governance');
    assert.equal(
        String(inheritedGovernance.body?.profile?.accessApprovalMode || ''),
        'inherit',
        'new vault profile should remain inherit mode'
    );
    assert.equal(
        String(inheritedGovernance.body?.effective?.accessApprovalMode || ''),
        'require_owner',
        'inherit mode should resolve from organization defaults'
    );
    assert.equal(
        String(inheritedGovernance.body?.effective?.sourceMap?.accessApprovalMode || ''),
        'organization_defaults.access_approval_mode',
        'governance source map should indicate org default inheritance for access approval'
    );
    assert.equal(
        String(inheritedGovernance.body?.effective?.sourceMap?.requireStepUpForExport || ''),
        'organization_defaults.export_step_up_mode',
        'governance source map should indicate org default inheritance for export step-up'
    );
    assert.equal(
        Array.isArray(inheritedGovernance.body?.effective?.lineage),
        true,
        'governance effective payload should include inheritance lineage rows'
    );
    assert.equal(
        inheritedGovernance.body.effective.lineage.some(
            (row) => String(row?.field || '') === 'accessApprovalMode'
              && String(row?.source || '') === 'organization_defaults.access_approval_mode'
        ),
        true,
        'lineage should include access approval inheritance source'
    );
    assert.equal(
        typeof inheritedGovernance.body?.effective?.delegationTree,
        'object',
        'effective governance should expose delegation tree structure'
    );
    assert.equal(
        Array.isArray(inheritedGovernance.body?.effective?.delegationTree?.layers),
        true,
        'delegation tree should include layered resolution rows'
    );
    assert.equal(
        inheritedGovernance.body.effective.delegationTree.layers.some(
            (row) => String(row?.layer || '') === 'organization_defaults'
        ),
        true,
        'delegation tree should include organization defaults layer'
    );
    assert.equal(
        String(inheritedGovernance.body?.defaults?.accessApprovalMode || ''),
        'require_owner',
        'vault governance snapshot should expose organization defaults'
    );

    const memberListBeforeApproval = await request(`/api/orgs/${org.id}/vaults/${vaultId}/items`, {
        headers: memberActor.headers,
    });
    assert.equal(memberListBeforeApproval.status, 403, 'member reveal should be blocked before approval/grant');
    assert.equal(
        String(memberListBeforeApproval.body?.code || ''),
        'ORG_APPROVAL_REQUIRED',
        'approval-gated reveal should return ORG_APPROVAL_REQUIRED'
    );

    const approvalsConfigUpdate = await request(`/api/orgs/${org.id}/approvals/config`, {
        method: 'PUT',
        headers: ownerActor.headers,
        body: {
            config: {
                matrix: [
                    {
                        id: 'high-risk-owner-only',
                        label: 'High Risk Owner Gate',
                        riskLevel: 'high',
                        requiredApprovals: 1,
                        allowedRoles: ['owner'],
                        escalateAfterMinutes: 60,
                        requireOwner: true,
                    },
                ],
            },
        },
    });
    assert.equal(approvalsConfigUpdate.status, 200, 'owner should update approval config');

    const approvalsQueue = await request(`/api/orgs/${org.id}/approvals/queue`, {
        headers: ownerActor.headers,
    });
    assert.equal(approvalsQueue.status, 200, 'owner should fetch approvals queue');
    const pendingEntries = Array.isArray(approvalsQueue.body?.pending) ? approvalsQueue.body.pending : [];
    const targetEntry = pendingEntries.find(
        (entry) => String(entry?.memberId || '') === memberMembership.id && String(entry?.vaultId || '') === vaultId
    );
    assert.ok(targetEntry, 'approval queue must include pending grant request');
    assert.equal(String(targetEntry?.riskLevel || ''), 'high', 'require_approval mode should elevate risk to high');

    const decisionApprove = await request(`/api/orgs/${org.id}/approvals/grants/${memberMembership.id}/${vaultId}/decision`, {
        method: 'POST',
        headers: ownerActor.headers,
        body: {
            decision: 'approve',
            reason: 'owner_approved_for_o3_hardening',
        },
    });
    assert.equal(decisionApprove.status, 200, 'owner should record approval decision');
    assert.equal(Boolean(decisionApprove.body?.readyForIssuance), true, 'single owner approval should mark request ready');

    const memberListAfterDecisionBeforeGrant = await request(`/api/orgs/${org.id}/vaults/${vaultId}/items`, {
        headers: memberActor.headers,
    });
    assert.equal(
        memberListAfterDecisionBeforeGrant.status,
        403,
        'approval decision alone must not unlock reveal before active grant issuance'
    );
    assert.equal(
        String(memberListAfterDecisionBeforeGrant.body?.code || ''),
        'ORG_APPROVAL_REQUIRED',
        'without active grant, member should remain approval-blocked'
    );

    const hierarchyBeforeGrant = await getKeyHierarchy(org.id, ownerActor.headers);
    const contextBeforeGrant = resolveVaultBindingContext(hierarchyBeforeGrant, vaultId);
    const grantVersion = Number(contextBeforeGrant.grantVersion || 0) + 1;

    const denyGrantRuntimeMismatchCiphertext = buildOrganizationGrantCiphertextEnvelopeV3({
        organizationId: org.id,
        vaultId,
        memberId: memberMembership.id,
        hierarchySchemaVersion: contextBeforeGrant.hierarchySchemaVersion,
        organizationRootKeyVersion: contextBeforeGrant.organizationRootKeyVersion,
        vaultKeyVersion: contextBeforeGrant.vaultKeyVersion,
        grantVersion,
        issuerMemberId: 'runtime_mismatch_member',
    });
    const denyGrantRuntimeMismatch = await request(`/api/orgs/${org.id}/grants/deny`, {
        method: 'POST',
        headers: ownerActor.headers,
        body: {
            memberId: memberMembership.id,
            vaultId,
            grantVersion,
            grantCiphertext: denyGrantRuntimeMismatchCiphertext,
            reason: 'runtime_mismatch_guard_check',
        },
    });
    assert.equal(denyGrantRuntimeMismatch.status, 409, 'v3 deny grant with runtime issuer mismatch should fail');
    assert.equal(
        String(denyGrantRuntimeMismatch.body?.code || ''),
        'ORG_RUNTIME_CONTRACT_FAILED',
        'deny grant runtime mismatch should return ORG_RUNTIME_CONTRACT_FAILED'
    );

    const grantCiphertext = buildOrganizationGrantCiphertextEnvelopeV2({
        organizationId: org.id,
        vaultId,
        memberId: memberMembership.id,
        hierarchySchemaVersion: contextBeforeGrant.hierarchySchemaVersion,
        organizationRootKeyVersion: contextBeforeGrant.organizationRootKeyVersion,
        vaultKeyVersion: contextBeforeGrant.vaultKeyVersion,
        grantVersion,
    });

    const issueGrant = await request(`/api/orgs/${org.id}/grants`, {
        method: 'POST',
        headers: ownerActor.headers,
        body: {
            memberId: memberMembership.id,
            vaultId,
            grantVersion,
            grantCiphertext,
        },
    });
    assert.equal(issueGrant.status, 201, 'ready approval request should be issuable as active grant');
    assert.equal(String(issueGrant.body?.status || ''), 'active', 'grant issuance should create active grant');

    const memberListAfterGrant = await request(`/api/orgs/${org.id}/vaults/${vaultId}/items`, {
        headers: memberActor.headers,
    });
    assert.equal(memberListAfterGrant.status, 200, 'member should read items after active grant issuance');
    assert.equal(
        memberListAfterGrant.body.items.some((row) => String(row?.id || '') === itemId),
        true,
        'member should see existing vault item once grant is active'
    );

    const policyRuleUpdate = await request(`/api/orgs/${org.id}/policy-engine/rules`, {
        method: 'PUT',
        headers: ownerActor.headers,
        body: {
            rules: [
                {
                    id: 'o3-block-member-reveal',
                    name: 'Block member reveal for guarded vault',
                    description: 'O3 hardening check for reveal enforcement.',
                    enabled: true,
                    priority: 1,
                    scope: {
                        scopeType: 'vault',
                        scopeId: vaultId,
                    },
                    conditions: [
                        { field: 'member_role', operator: 'eq', value: 'member' },
                        { field: 'action_type', operator: 'eq', value: 'reveal' },
                    ],
                    actions: [
                        { type: 'restrict_reveal' },
                    ],
                },
            ],
        },
    });
    assert.equal(policyRuleUpdate.status, 200, 'owner should update policy engine rules');
    assert.equal(Array.isArray(policyRuleUpdate.body?.rules), true, 'policy engine response should include rules array');
    assert.equal(policyRuleUpdate.body.rules.length, 1, 'test policy engine update should persist one rule');

    const inheritedGovernanceAfterRule = await request(`/api/orgs/${org.id}/vaults/${vaultId}/governance`, {
        headers: ownerActor.headers,
    });
    assert.equal(inheritedGovernanceAfterRule.status, 200, 'governance should remain readable after policy rule update');
    assert.equal(
        Number(
            inheritedGovernanceAfterRule.body?.effective?.delegationTree?.policyRuleScopes?.vault?.matchedVaultRuleCount || 0
        ) >= 1,
        true,
        'delegation tree should include matched vault rule count after vault-scoped policy is added'
    );

    const memberListAfterPolicyRestriction = await request(`/api/orgs/${org.id}/vaults/${vaultId}/items`, {
        headers: memberActor.headers,
    });
    assert.equal(memberListAfterPolicyRestriction.status, 403, 'policy engine should block member reveal after grant');
    assert.equal(
        String(memberListAfterPolicyRestriction.body?.code || ''),
        'ORG_POLICY_RESTRICT_REVEAL',
        'policy engine reveal block should return ORG_POLICY_RESTRICT_REVEAL'
    );

    const ownerListAfterPolicyRestriction = await request(`/api/orgs/${org.id}/vaults/${vaultId}/items`, {
        headers: ownerActor.headers,
    });
    assert.equal(ownerListAfterPolicyRestriction.status, 200, 'owner should remain able to reveal items');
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
        await runPolicyApprovalScenario(suffix, entities);
        console.log('PASS: organization policy and approval enforcement hardening checks');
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
        // Ignore disconnect failures during test teardown.
    }
});
