const assert = require('node:assert/strict');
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
    const email = `admin-source-tree-${label}-${suffix}@example.com`;
    const deviceId = `admin-source-tree-device-${label}-${suffix}`;
    const sessionToken = createSessionToken();
    const csrfToken = createCsrfToken();

    const user = await prisma.user.create({
        data: {
            emailLookupHash: hashEmailLookup(email),
            emailEncrypted: encryptEmail(email),
            passwordHash: hashAuthVerifier(`AdminSourceTreePassword!${suffix}`),
            recoveryHash: hashRecoveryVerifier(`ADMIN-SOURCE-TREE-RECOVERY-${label}-${suffix}`),
        },
    });

    const device = await prisma.userDevice.create({
        data: {
            userId: user.id,
            deviceId,
            deviceNumber: 1,
            label: `Admin Source Tree ${label} Device`,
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
        readHeaders: {
            Cookie: buildCookieHeader({ zk_sid: sessionToken }),
            'x-device-id': deviceId,
        },
        writeHeaders: {
            Cookie: buildCookieHeader({ zk_sid: sessionToken, zk_csrf: csrfToken }),
            'x-device-id': deviceId,
            'x-csrf-token': csrfToken,
        },
    };
}

async function seedOrganizationFixture(suffix, ownerUserId, delegatedUserId, managerUserId) {
    const organization = await prisma.organization.create({
        data: {
            name: `Admin Source Tree Org ${suffix}`,
            slug: `admin-source-tree-org-${suffix}`.slice(0, 80),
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

    const managerMembership = await prisma.organizationMember.create({
        data: {
            organizationId: organization.id,
            userId: managerUserId,
            role: 'manager',
            status: 'active',
            joinedAt: new Date(),
        },
    });

    return {
        organizationId: organization.id,
        ownerMembershipId: ownerMembership.id,
        delegatedMembershipId: delegatedMembership.id,
        managerMembershipId: managerMembership.id,
    };
}

async function cleanupFixture(fixture) {
    if (!fixture) return;
    if (fixture.organizationId) {
        await prisma.organization.deleteMany({ where: { id: fixture.organizationId } }).catch(() => null);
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
        const managerActor = await seedUserWithSession(suffix, 'manager');
        const seeded = await seedOrganizationFixture(
            suffix,
            ownerActor.userId,
            delegatedActor.userId,
            managerActor.userId
        );
        fixture = {
            ...seeded,
            userIds: [ownerActor.userId, delegatedActor.userId, managerActor.userId],
        };

        const delegatedBefore = await request('/api/admin/organizations', {
            headers: delegatedActor.readHeaders,
        });
        assert.equal(delegatedBefore.status, 200, 'delegated list before assignment should return 200');
        assert.equal(
            Array.isArray(delegatedBefore.body?.organizations) ? delegatedBefore.body.organizations.length : -1,
            0,
            'member without delegated persona should not see admin org list'
        );

        const assignIdentityPersona = await request(
            `/api/admin/organizations/${fixture.organizationId}/delegated-personas/${fixture.delegatedMembershipId}`,
            {
                method: 'PUT',
                headers: ownerActor.writeHeaders,
                body: {
                    personas: ['identity_admin'],
                    reason: 'Identity admin delegation for source map checks',
                },
            }
        );
        assert.equal(assignIdentityPersona.status, 200, 'owner should assign delegated identity persona');
        assert.equal(
            Array.isArray(assignIdentityPersona.body?.adminCapabilitySources?.identity_write)
            && assignIdentityPersona.body.adminCapabilitySources.identity_write.includes('persona:identity_admin'),
            true,
            'identity_write capability source should indicate persona:identity_admin'
        );
        assert.equal(
            Array.isArray(assignIdentityPersona.body?.allowedTabSources?.['members-admin'])
            && assignIdentityPersona.body.allowedTabSources['members-admin'].includes('persona:identity_admin'),
            true,
            'members-admin tab source should indicate persona:identity_admin'
        );

        const saveTemplate = await request(
            `/api/admin/organizations/${fixture.organizationId}/delegated-persona-templates/identity-template`,
            {
                method: 'PUT',
                headers: ownerActor.writeHeaders,
                body: {
                    name: 'Identity Template',
                    description: 'Template for identity scope',
                    personas: ['identity_admin'],
                },
            }
        );
        assert.equal(saveTemplate.status, 200, 'owner should save delegated persona template');
        const storedIdentityTemplate = await adminPersonaStore.getDelegatedPersonaTemplateByIdFromStore(
            prisma,
            fixture.organizationId,
            'identity-template'
        );
        assert.ok(storedIdentityTemplate, 'template should persist in normalized delegated persona template table');
        assert.deepEqual(
            storedIdentityTemplate?.personas,
            ['identity_admin'],
            'normalized template table should persist template personas'
        );
        assert.equal(
            String(storedIdentityTemplate?.name || ''),
            'Identity Template',
            'normalized template table should persist template name'
        );

        const applyTemplateWithoutReason = await request(
            `/api/admin/organizations/${fixture.organizationId}/delegated-personas/${fixture.delegatedMembershipId}/apply-template`,
            {
                method: 'POST',
                headers: ownerActor.writeHeaders,
                body: {
                    templateId: 'identity-template',
                },
            }
        );
        assert.equal(applyTemplateWithoutReason.status, 400, 'template apply should require assignment reason');
        assert.equal(
            String(applyTemplateWithoutReason.body?.code || ''),
            'ADMIN_VALIDATION_FAILED',
            'template apply without reason should fail validation'
        );

        const templateExpiryIso = new Date(Date.now() + (2 * 60 * 60 * 1000)).toISOString();
        const applyTemplate = await request(
            `/api/admin/organizations/${fixture.organizationId}/delegated-personas/${fixture.delegatedMembershipId}/apply-template`,
            {
                method: 'POST',
                headers: ownerActor.writeHeaders,
                body: {
                    templateId: 'identity-template',
                    reason: 'Apply template for identity workflow',
                    expiresAt: templateExpiryIso,
                },
            }
        );
        assert.equal(applyTemplate.status, 200, 'owner should apply delegated persona template');
        assert.equal(
            String(applyTemplate.body?.assignmentReason || ''),
            'Apply template for identity workflow',
            'template apply should persist assignment reason'
        );
        assert.ok(
            String(applyTemplate.body?.assignmentExpiresAt || '').length > 0,
            'template apply should persist assignment expiry'
        );
        const storedTemplateAssignment = await adminPersonaStore.getDelegatedPersonaAssignmentByMemberFromStore(
            prisma,
            fixture.organizationId,
            fixture.delegatedMembershipId,
            { includeExpired: true }
        );
        assert.ok(storedTemplateAssignment, 'template apply should persist assignment in normalized persona table');
        assert.deepEqual(
            storedTemplateAssignment?.personas,
            ['identity_admin'],
            'normalized assignment table should persist template personas for target member'
        );
        assert.equal(
            String(storedTemplateAssignment?.reason || ''),
            'Apply template for identity workflow',
            'normalized assignment table should persist template assignment reason'
        );

        const delegatedAfter = await request('/api/admin/organizations', {
            headers: delegatedActor.readHeaders,
        });
        assert.equal(delegatedAfter.status, 200, 'delegated list after assignment should return 200');
        assert.equal(delegatedAfter.body.organizations.length, 1, 'delegated actor should see admin org after assignment');
        const delegatedOrg = delegatedAfter.body.organizations[0];
        assert.equal(
            Array.isArray(delegatedOrg?.adminCapabilitySources?.identity_write)
            && delegatedOrg.adminCapabilitySources.identity_write.includes('persona:identity_admin'),
            true,
            'delegated admin org summary should include persona source for identity_write'
        );

        const managerList = await request('/api/admin/organizations', {
            headers: managerActor.readHeaders,
        });
        assert.equal(managerList.status, 200, 'manager admin list should return 200');
        assert.equal(managerList.body.organizations.length, 1, 'manager should have admin list visibility by role');
        const managerOrg = managerList.body.organizations[0];
        assert.equal(
            Array.isArray(managerOrg?.adminCapabilitySources?.policy_read)
            && managerOrg.adminCapabilitySources.policy_read.includes('role:manager'),
            true,
            'manager role baseline capability should include role:manager source'
        );
        assert.equal(
            Array.isArray(managerOrg?.allowedTabSources?.dashboard)
            && managerOrg.allowedTabSources.dashboard.includes('role:manager'),
            true,
            'dashboard tab source should include role:manager for manager actor'
        );

        const delegatedOverview = await request(`/api/admin/organizations/${fixture.organizationId}/overview`, {
            headers: delegatedActor.readHeaders,
        });
        assert.equal(delegatedOverview.status, 200, 'delegated actor should read admin overview');
        assert.equal(
            Array.isArray(delegatedOverview.body?.roleContext?.adminCapabilitySources?.identity_write)
            && delegatedOverview.body.roleContext.adminCapabilitySources.identity_write.includes('persona:identity_admin'),
            true,
            'overview role context should expose delegated capability source map'
        );

        const delegatedAssignmentList = await request(
            `/api/admin/organizations/${fixture.organizationId}/delegated-personas`,
            {
                headers: ownerActor.readHeaders,
            }
        );
        assert.equal(delegatedAssignmentList.status, 200, 'owner should load delegated persona assignment list');
        const delegatedRow = Array.isArray(delegatedAssignmentList.body?.assignments)
            ? delegatedAssignmentList.body.assignments.find((row) => String(row?.memberId || '') === fixture.delegatedMembershipId)
            : null;
        assert.ok(delegatedRow, 'delegated assignment row must exist');
        assert.equal(
            Array.isArray(delegatedRow?.adminCapabilitySources?.identity_write)
            && delegatedRow.adminCapabilitySources.identity_write.includes('persona:identity_admin'),
            true,
            'assignment list should include persona source for delegated capability'
        );

        console.log('PASS: delegated persona role/persona source tree checks');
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
        // Ignore disconnect failures.
    }
});
