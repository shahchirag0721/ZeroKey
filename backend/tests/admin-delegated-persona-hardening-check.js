const assert = require('node:assert/strict');
const { grantFixtureActions } = require('./fixtures/scopedStepUp');
const http = require('node:http');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'jwtsecrettestpepper-0123456789abcdef';
process.env.EMAIL_LOOKUP_PEPPER = process.env.EMAIL_LOOKUP_PEPPER || 'emaillookuptestpepper-0123456789abcdef';
process.env.EMAIL_ENCRYPTION_KEY = process.env.EMAIL_ENCRYPTION_KEY || 'emailencryptiontestkey-0123456789abcdef';
process.env.DATA_AT_REST_KEY = process.env.DATA_AT_REST_KEY || 'atresttestkey-0123456789abcdef';

const { createApp } = require('../server');
const prisma = require('../prisma/client');
const adminPersonaStore = require('../admin/adminPersonaStore');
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
                        // Keep text body.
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

async function seedUserWithSession(suffix, label) {
    const email = `admin-persona-${label}-${suffix}@example.com`;
    const deviceId = `admin-persona-device-${label}-${suffix}`;
    const sessionToken = createSessionToken();
    const csrfToken = createCsrfToken();

    const user = await prisma.user.create({
        data: {
            emailLookupHash: hashEmailLookup(email),
            emailEncrypted: encryptEmail(email),
            passwordHash: hashAuthVerifier(`AdminPersonaPassword!${suffix}`),
            recoveryHash: hashRecoveryVerifier(`ADMIN-PERSONA-RECOVERY-${label}-${suffix}`),
        },
    });

    const device = await prisma.userDevice.create({
        data: {
            userId: user.id,
            deviceId,
            deviceNumber: 1,
            label: `Admin Persona ${label} Device`,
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
        deviceId,
        sessionToken,
        csrfToken,
        readHeaders: {
            Cookie: buildCookieHeader({
                zk_sid: sessionToken,
            }),
            'x-device-id': deviceId,
        },
        writeHeaders: {
            Cookie: buildCookieHeader({
                zk_sid: sessionToken,
                zk_csrf: csrfToken,
            }),
            'x-device-id': deviceId,
            'x-csrf-token': csrfToken,
        },
    };
}

async function seedOrganizationFixture(suffix, ownerUserId, delegatedUserId) {
    const organization = await prisma.organization.create({
        data: {
            name: `Admin Delegated Persona Org ${suffix}`,
            slug: `admin-delegated-persona-org-${suffix}`.slice(0, 80),
            createdByUserId: ownerUserId,
        },
    });

    const ownerMembership = await prisma.organizationMember.create({
        data: {
            organizationId: organization.id,
            userId: ownerUserId,
            role: 'owner',
            status: 'active',
            joinedAt: new Date(),
        },
    });

    const delegatedMembership = await prisma.organizationMember.create({
        data: {
            organizationId: organization.id,
            userId: delegatedUserId,
            role: 'member',
            status: 'active',
            joinedAt: new Date(),
        },
    });

    return {
        organizationId: organization.id,
        ownerMembershipId: ownerMembership.id,
        delegatedMembershipId: delegatedMembership.id,
    };
}

async function cleanupFixture(fixture) {
    if (!fixture) return;

    if (fixture.organizationId) {
        await prisma.organization.deleteMany({
            where: {
                id: fixture.organizationId,
            },
        }).catch(() => null);
    }

    if (Array.isArray(fixture.userIds) && fixture.userIds.length > 0) {
        await prisma.user.deleteMany({
            where: {
                id: {
                    in: fixture.userIds.filter(Boolean),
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

    let fixture = null;

    try {
        const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
        const ownerActor = await seedUserWithSession(suffix, 'owner');
        const delegatedActor = await seedUserWithSession(suffix, 'delegated');
        const seeded = await seedOrganizationFixture(suffix, ownerActor.userId, delegatedActor.userId);

        fixture = {
            ...seeded,
            userIds: [ownerActor.userId, delegatedActor.userId],
        };

        const adminListBefore = await request('/api/admin/organizations', {
            headers: delegatedActor.readHeaders,
        });
        assert.equal(adminListBefore.status, 200, 'delegated user list call should return 200');
        assert.equal(
            Array.isArray(adminListBefore.body?.organizations) ? adminListBefore.body.organizations.length : -1,
            0,
            'member without delegated persona should not see admin organizations'
        );
        const orgWorkspaceListBefore = await request('/api/orgs', {
            headers: delegatedActor.readHeaders,
        });
        assert.equal(orgWorkspaceListBefore.status, 200, 'delegated user should read org workspace list');
        const orgWorkspaceBefore = Array.isArray(orgWorkspaceListBefore.body?.organizations)
            ? orgWorkspaceListBefore.body.organizations.find((row) => String(row?.id || '') === fixture.organizationId)
            : null;
        assert.ok(orgWorkspaceBefore, 'org workspace list should include active organization membership');
        assert.deepEqual(
            Array.isArray(orgWorkspaceBefore?.delegatedPersonas) ? orgWorkspaceBefore.delegatedPersonas : [],
            [],
            'before assignment delegated personas should be empty in org workspace list'
        );

        const assignWithoutReason = await request(
            `/api/admin/organizations/${fixture.organizationId}/delegated-personas/${fixture.delegatedMembershipId}`,
            {
                method: 'PUT',
                headers: ownerActor.writeHeaders,
                body: {
                    personas: ['identity_admin'],
                },
            }
        );
        assert.equal(assignWithoutReason.status, 400, 'delegated persona assignment should require reason');
        assert.equal(
            String(assignWithoutReason.body?.code || ''),
            'ADMIN_VALIDATION_FAILED',
            'missing assignment reason should fail validation'
        );

        const assignWithInvalidExpiry = await request(
            `/api/admin/organizations/${fixture.organizationId}/delegated-personas/${fixture.delegatedMembershipId}`,
            {
                method: 'PUT',
                headers: ownerActor.writeHeaders,
                body: {
                    personas: ['identity_admin'],
                    reason: 'Identity onboarding delegated scope',
                    expiresAt: 'not-a-valid-expiry',
                },
            }
        );
        assert.equal(assignWithInvalidExpiry.status, 400, 'invalid delegated persona expiry should be rejected');
        assert.equal(
            String(assignWithInvalidExpiry.body?.code || ''),
            'ADMIN_VALIDATION_FAILED',
            'invalid delegated persona expiry should fail validation'
        );

        const tooFarExpiryIso = new Date(Date.now() + (370 * 24 * 60 * 60 * 1000)).toISOString();
        const assignWithTooFarExpiry = await request(
            `/api/admin/organizations/${fixture.organizationId}/delegated-personas/${fixture.delegatedMembershipId}`,
            {
                method: 'PUT',
                headers: ownerActor.writeHeaders,
                body: {
                    personas: ['identity_admin'],
                    reason: 'Identity onboarding delegated scope',
                    expiresAt: tooFarExpiryIso,
                },
            }
        );
        assert.equal(assignWithTooFarExpiry.status, 400, 'delegated persona expiry too far in future should be rejected');
        assert.equal(
            String(assignWithTooFarExpiry.body?.code || ''),
            'ADMIN_VALIDATION_FAILED',
            'delegated persona expiry upper bound should fail validation'
        );

        const ownerSelfUpgradeAttempt = await request(
            `/api/admin/organizations/${fixture.organizationId}/delegated-personas/${fixture.ownerMembershipId}`,
            {
                method: 'PUT',
                headers: ownerActor.writeHeaders,
                body: {
                    personas: ['security_admin'],
                    reason: 'Owner self-upgrade attempt must be blocked',
                },
            }
        );
        assert.equal(ownerSelfUpgradeAttempt.status, 403, 'self-upgrade should be blocked for owner as well');
        assert.equal(
            String(ownerSelfUpgradeAttempt.body?.code || ''),
            'ADMIN_FORBIDDEN',
            'self-upgrade rejection should return ADMIN_FORBIDDEN'
        );

        const assignIdentityPersona = await request(
            `/api/admin/organizations/${fixture.organizationId}/delegated-personas/${fixture.delegatedMembershipId}`,
            {
                method: 'PUT',
                headers: ownerActor.writeHeaders,
                body: {
                    personas: ['identity_admin'],
                    reason: 'Identity onboarding delegated scope',
                },
            }
        );
        assert.equal(assignIdentityPersona.status, 200, 'owner should assign delegated identity persona');
        assert.deepEqual(
            assignIdentityPersona.body?.personas,
            ['identity_admin'],
            'identity_admin should be stored'
        );
        const storedIdentityAssignment = await adminPersonaStore.getDelegatedPersonaAssignmentByMemberFromStore(
            prisma,
            fixture.organizationId,
            fixture.delegatedMembershipId,
            { includeExpired: true }
        );
        assert.ok(storedIdentityAssignment, 'identity assignment should persist in normalized persona assignment table');
        assert.deepEqual(
            storedIdentityAssignment?.personas,
            ['identity_admin'],
            'normalized assignment table should store identity_admin persona set'
        );
        assert.equal(
            String(storedIdentityAssignment?.reason || ''),
            'Identity onboarding delegated scope',
            'normalized assignment table should persist assignment reason'
        );

        const adminListAfter = await request('/api/admin/organizations', {
            headers: delegatedActor.readHeaders,
        });
        assert.equal(adminListAfter.status, 200, 'delegated user list after assignment should return 200');
        assert.equal(adminListAfter.body.organizations.length, 1, 'delegated user should see assigned organization');
        const orgSummary = adminListAfter.body.organizations[0];
        assert.equal(String(orgSummary.id || ''), fixture.organizationId, 'organization id should match');
        assert.equal(orgSummary.adminAccess, true, 'adminAccess should be true');
        assert.deepEqual(orgSummary.delegatedPersonas, ['identity_admin'], 'delegated persona should be reflected');
        assert.equal(
            orgSummary.allowedTabs.includes('identity-integrations'),
            true,
            'identity persona should grant identity-integrations tab'
        );
        assert.equal(
            orgSummary.allowedTabs.includes('members-admin'),
            true,
            'identity persona should grant members-admin tab'
        );
        assert.equal(
            orgSummary.allowedTabs.includes('billing'),
            false,
            'identity persona should not grant billing tab'
        );
        assert.equal(
            Array.isArray(orgSummary.adminCapabilities) && orgSummary.adminCapabilities.includes('identity_write'),
            true,
            'identity persona should expose identity_write capability in admin organization list'
        );
        assert.equal(
            Array.isArray(orgSummary.adminCapabilities) && orgSummary.adminCapabilities.includes('policy_write'),
            false,
            'identity persona should not expose unrelated policy_write capability in admin organization list'
        );
        const orgWorkspaceListAfter = await request('/api/orgs', {
            headers: delegatedActor.readHeaders,
        });
        assert.equal(orgWorkspaceListAfter.status, 200, 'delegated user should read org workspace list after assignment');
        const orgWorkspaceAfter = Array.isArray(orgWorkspaceListAfter.body?.organizations)
            ? orgWorkspaceListAfter.body.organizations.find((row) => String(row?.id || '') === fixture.organizationId)
            : null;
        assert.ok(orgWorkspaceAfter, 'org workspace list should include organization after assignment');
        assert.deepEqual(
            Array.isArray(orgWorkspaceAfter?.delegatedPersonas) ? orgWorkspaceAfter.delegatedPersonas : [],
            ['identity_admin'],
            'org workspace list should expose delegated persona assignment'
        );
        assert.equal(
            Array.isArray(orgWorkspaceAfter?.adminCapabilities) && orgWorkspaceAfter.adminCapabilities.includes('identity_write'),
            true,
            'org workspace list should expose delegated capability set for UI gating'
        );
        assert.equal(
            Array.isArray(orgWorkspaceAfter?.adminCapabilities) && orgWorkspaceAfter.adminCapabilities.includes('policy_write'),
            false,
            'identity_admin should not expose unrelated policy_write capability'
        );

        const adminOverview = await request(`/api/admin/organizations/${fixture.organizationId}/overview`, {
            headers: delegatedActor.readHeaders,
        });
        assert.equal(adminOverview.status, 200, 'delegated user should access admin overview');
        assert.deepEqual(
            adminOverview.body?.roleContext?.delegatedPersonas,
            ['identity_admin'],
            'overview role context should include delegated persona'
        );
        assert.equal(
            Array.isArray(adminOverview.body?.roleContext?.adminCapabilities)
            && adminOverview.body.roleContext.adminCapabilities.includes('identity_write'),
            true,
            'overview role context should expose identity_write capability for delegated identity persona'
        );
        assert.equal(
            Array.isArray(adminOverview.body?.roleContext?.adminCapabilities)
            && adminOverview.body.roleContext.adminCapabilities.includes('policy_write'),
            false,
            'overview role context should not expose unrelated policy_write capability'
        );

        const identityRead = await request(`/api/orgs/${fixture.organizationId}/settings/identity`, {
            headers: delegatedActor.readHeaders,
        });
        assert.equal(identityRead.status, 200, 'identity_admin should read identity settings');

        const identityWrite = await request(`/api/orgs/${fixture.organizationId}/settings/identity`, {
            method: 'PUT',
            headers: delegatedActor.writeHeaders,
            body: {
                settings: {
                    ssoEnabled: true,
                    ssoProtocol: 'saml',
                    scimEnabled: true,
                    scimBaseUrl: 'https://acme.okta.com/scim/v2',
                    scimProviderPreset: 'okta_scim',
                    scimAttributeMapping: {
                        userName: 'profile.login',
                        externalId: 'id',
                        givenName: 'profile.firstName',
                    },
                },
            },
        });
        assert.equal(identityWrite.status, 200, 'identity_admin should update identity settings');
        assert.equal(Boolean(identityWrite.body?.settings?.ssoEnabled), true, 'identity settings should persist');
        assert.equal(
            String(identityWrite.body?.settings?.scimProviderPreset || ''),
            'okta_scim',
            'identity settings should persist SCIM preset'
        );
        assert.equal(
            String(identityWrite.body?.settings?.scimAttributeMapping?.userName || ''),
            'profile.login',
            'identity settings should persist SCIM attribute mapping override'
        );
        const invalidScimPresetEndpoint = await request(`/api/orgs/${fixture.organizationId}/settings/identity`, {
            method: 'PUT',
            headers: delegatedActor.writeHeaders,
            body: {
                settings: {
                    ssoEnabled: true,
                    ssoProtocol: 'saml',
                    scimEnabled: true,
                    scimProviderPreset: 'okta_scim',
                    scimBaseUrl: 'https://example.com/scim/v2',
                },
            },
        });
        assert.equal(invalidScimPresetEndpoint.status, 400, 'invalid SCIM preset endpoint should be rejected');
        assert.equal(String(invalidScimPresetEndpoint.body?.code || ''), 'ORG_VALIDATION_FAILED');

        const policyReadDenied = await request(`/api/orgs/${fixture.organizationId}/policy-engine/rules`, {
            headers: delegatedActor.readHeaders,
        });
        assert.equal(policyReadDenied.status, 403, 'identity_admin should not read policy engine by default');
        assert.equal(
            String(policyReadDenied.body?.code || ''),
            'ORG_FORBIDDEN',
            'policy read should be blocked by delegated capability scope'
        );

        const assignBillingAndContinuityPersona = await request(
            `/api/admin/organizations/${fixture.organizationId}/delegated-personas/${fixture.delegatedMembershipId}`,
            {
                method: 'PUT',
                headers: ownerActor.writeHeaders,
                body: {
                    personas: ['billing_admin', 'continuity_admin'],
                    reason: 'Billing and continuity transition support',
                },
            }
        );
        assert.equal(assignBillingAndContinuityPersona.status, 200, 'owner should assign billing + continuity personas');
        assert.deepEqual(
            assignBillingAndContinuityPersona.body?.personas,
            ['billing_admin', 'continuity_admin'],
            'billing/continuity personas should be stored'
        );
        assert.equal(
            assignBillingAndContinuityPersona.body?.allowedTabs.includes('billing'),
            true,
            'billing persona should grant billing tab'
        );
        assert.equal(
            assignBillingAndContinuityPersona.body?.allowedTabs.includes('recovery-continuity'),
            true,
            'continuity persona should grant recovery/continuity tab'
        );
        assert.equal(
            Array.isArray(assignBillingAndContinuityPersona.body?.adminCapabilities)
            && assignBillingAndContinuityPersona.body.adminCapabilities.includes('continuity_write'),
            true,
            'continuity persona should expose continuity_write capability'
        );
        const storedBillingContinuityAssignment = await adminPersonaStore.getDelegatedPersonaAssignmentByMemberFromStore(
            prisma,
            fixture.organizationId,
            fixture.delegatedMembershipId,
            { includeExpired: true }
        );
        assert.ok(
            storedBillingContinuityAssignment,
            'billing/continuity assignment should persist in normalized persona assignment table'
        );
        assert.deepEqual(
            storedBillingContinuityAssignment?.personas,
            ['billing_admin', 'continuity_admin'],
            'normalized assignment table should persist billing + continuity personas'
        );

        const billingReadWithDelegatedPersona = await request(
            `/api/admin/organizations/${fixture.organizationId}/billing`,
            {
                headers: delegatedActor.readHeaders,
            }
        );
        assert.equal(billingReadWithDelegatedPersona.status, 200, 'billing_admin should read billing state');

        const billingWriteDeniedForDelegatedPersona = await request(
            `/api/admin/organizations/${fixture.organizationId}/billing/subscription`,
            {
                method: 'PUT',
                headers: delegatedActor.writeHeaders,
                body: {
                    subscription: {
                        seatLimit: 30,
                    },
                },
            }
        );
        assert.equal(
            billingWriteDeniedForDelegatedPersona.status,
            403,
            'billing_admin should not mutate owner-only billing state'
        );
        assert.equal(
            String(billingWriteDeniedForDelegatedPersona.body?.code || ''),
            'ADMIN_FORBIDDEN',
            'billing write rejection should return ADMIN_FORBIDDEN'
        );

        const continuityReadWithDelegatedPersona = await request(
            `/api/orgs/${fixture.organizationId}/continuity/packages`,
            {
                headers: delegatedActor.readHeaders,
            }
        );
        assert.equal(continuityReadWithDelegatedPersona.status, 200, 'continuity_admin should read continuity packages');

        await grantFixtureActions(prisma, delegatedActor, 'org_continuity_update');
        const continuityPackageCreate = await request(
            `/api/orgs/${fixture.organizationId}/continuity/packages`,
            {
                method: 'POST',
                headers: delegatedActor.writeHeaders,
                body: {
                    policyType: 'custom',
                    packageCiphertext: Buffer.from('continuity-admin-package', 'utf8').toString('base64'),
                    status: 'pending',
                },
            }
        );
        assert.equal(continuityPackageCreate.status, 201, 'continuity_admin should create continuity package');
        const continuityPackageId = String(continuityPackageCreate.body?.id || '').trim();
        assert.ok(continuityPackageId, 'created continuity package id should be returned');

        const continuityPackageActivate = await request(
            `/api/orgs/${fixture.organizationId}/continuity/packages/${continuityPackageId}/status`,
            {
                method: 'PUT',
                headers: delegatedActor.writeHeaders,
                body: {
                    status: 'active',
                },
            }
        );
        assert.equal(continuityPackageActivate.status, 200, 'continuity_admin should update continuity package status');
        assert.equal(String(continuityPackageActivate.body?.status || ''), 'active');

        const identityReadDeniedAfterPersonaSwitch = await request(
            `/api/orgs/${fixture.organizationId}/settings/identity`,
            {
                headers: delegatedActor.readHeaders,
            }
        );
        assert.equal(
            identityReadDeniedAfterPersonaSwitch.status,
            403,
            'continuity/billing personas should not retain identity read scope'
        );

        const assignHelpdeskPersona = await request(
            `/api/admin/organizations/${fixture.organizationId}/delegated-personas/${fixture.delegatedMembershipId}`,
            {
                method: 'PUT',
                headers: ownerActor.writeHeaders,
                body: {
                    personas: ['helpdesk_admin'],
                    reason: 'Downgrade to helpdesk-only operations',
                },
            }
        );
        assert.equal(assignHelpdeskPersona.status, 200, 'owner should downgrade delegated persona to helpdesk');
        assert.deepEqual(
            assignHelpdeskPersona.body?.personas,
            ['helpdesk_admin'],
            'helpdesk_admin should replace identity_admin'
        );
        const storedHelpdeskAssignment = await adminPersonaStore.getDelegatedPersonaAssignmentByMemberFromStore(
            prisma,
            fixture.organizationId,
            fixture.delegatedMembershipId,
            { includeExpired: true }
        );
        assert.ok(storedHelpdeskAssignment, 'helpdesk assignment should persist in normalized persona assignment table');
        assert.deepEqual(
            storedHelpdeskAssignment?.personas,
            ['helpdesk_admin'],
            'normalized assignment table should persist latest persona overwrite'
        );

        const unauthorizedPersonaUpdate = await request(
            `/api/admin/organizations/${fixture.organizationId}/delegated-personas/${fixture.ownerMembershipId}`,
            {
                method: 'PUT',
                headers: delegatedActor.writeHeaders,
                body: {
                    personas: ['security_admin'],
                    reason: 'Attempted self-upgrade should fail',
                },
            }
        );
        assert.equal(
            unauthorizedPersonaUpdate.status,
            403,
            'helpdesk persona should not manage delegated persona assignments'
        );
        assert.equal(
            String(unauthorizedPersonaUpdate.body?.code || ''),
            'ADMIN_FORBIDDEN',
            'unauthorized persona update should return ADMIN_FORBIDDEN'
        );

        console.log('PASS: delegated admin persona access and enforcement checks');
    } finally {
        await cleanupFixture(fixture);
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
