const assert = require('node:assert/strict');
const http = require('node:http');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'jwtsecrettestpepper-0123456789abcdef';
process.env.EMAIL_LOOKUP_PEPPER = process.env.EMAIL_LOOKUP_PEPPER || 'emaillookuptestpepper-0123456789abcdef';
process.env.EMAIL_ENCRYPTION_KEY = process.env.EMAIL_ENCRYPTION_KEY || 'emailencryptiontestkey-0123456789abcdef';
process.env.DATA_AT_REST_KEY = process.env.DATA_AT_REST_KEY || 'atresttestkey-0123456789abcdef';

const { createApp } = require('../server');
const prisma = require('../prisma/client');
const adminBillingStore = require('../admin/adminBillingStore');
const { seedBillingState, assertBillingUnchanged, assertProviderRequired } = require('./billing-state-fixture');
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
    const email = `admin-billing-${label}-${suffix}@example.com`;
    const deviceId = `admin-billing-device-${label}-${suffix}`;
    const sessionToken = createSessionToken();
    const csrfToken = createCsrfToken();

    const user = await prisma.user.create({
        data: {
            emailLookupHash: hashEmailLookup(email),
            emailEncrypted: encryptEmail(email),
            passwordHash: hashAuthVerifier(`AdminBillingPassword!${suffix}`),
            recoveryHash: hashRecoveryVerifier(`ADMIN-BILLING-RECOVERY-${label}-${suffix}`),
        },
    });

    const device = await prisma.userDevice.create({
        data: {
            userId: user.id,
            deviceId,
            deviceNumber: 1,
            label: `Admin Billing ${label} Device`,
        },
    });

    await prisma.userSession.create({
        data: {
            userId: user.id,
            deviceId: device.id,
            sessionTokenHash: hashSessionToken(sessionToken),
            csrfTokenHash: hashSessionToken(csrfToken),
            expiresAt: new Date(Date.now() + (60 * 60 * 1000)),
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

async function seedOrganizationFixture(suffix, ownerUserId, managerUserId) {
    const organization = await prisma.organization.create({
        data: {
            name: `Admin Billing Org ${suffix}`,
            slug: `admin-billing-org-${suffix}`.slice(0, 80),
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
        managerMembershipId: managerMembership.id,
    };
}

async function cleanupFixture(fixture) {
    if (!fixture) return;
    if (fixture.organizationId) {
        await prisma.organization.deleteMany({
            where: { id: fixture.organizationId },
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
        const managerActor = await seedUserWithSession(suffix, 'manager');
        const seeded = await seedOrganizationFixture(suffix, ownerActor.userId, managerActor.userId);
        fixture = {
            ...seeded,
            userIds: [ownerActor.userId, managerActor.userId],
        };

        const managerBillingRead = await request(`/api/admin/organizations/${fixture.organizationId}/billing`, {
            headers: managerActor.readHeaders,
        });
        assert.equal(managerBillingRead.status, 403, 'manager must not access owner-only billing scope');
        assert.equal(String(managerBillingRead.body?.code || ''), 'ADMIN_FORBIDDEN');

        const ownerBillingRead = await request(`/api/admin/organizations/${fixture.organizationId}/billing`, {
            headers: ownerActor.readHeaders,
        });
        assert.equal(ownerBillingRead.status, 200, 'owner should read billing state');
        assert.equal(String(ownerBillingRead.body?.subscription?.planId || ''), 'business', 'default billing plan should be business');
        const baseline = await seedBillingState(prisma, fixture.organizationId, {
            subscription: ownerBillingRead.body.subscription,
        });

        const ownerSubscriptionUpdate = await request(`/api/admin/organizations/${fixture.organizationId}/billing/subscription`, {
            method: 'PUT',
            headers: ownerActor.writeHeaders,
            body: {
                subscription: {
                    planId: 'enterprise',
                    billingCycle: 'yearly',
                    seatLimit: 40,
                    unitAmountCents: 2499,
                    status: 'active',
                    autoRenew: true,
                },
            },
        });
        assertProviderRequired(ownerSubscriptionUpdate, 'owner cannot authorize a paid plan, price, or seat change');
        await assertBillingUnchanged(prisma, fixture.organizationId, baseline, 'denied subscription change must not alter stored billing');

        const managerSubscriptionUpdate = await request(`/api/admin/organizations/${fixture.organizationId}/billing/subscription`, {
            method: 'PUT',
            headers: managerActor.writeHeaders,
            body: {
                subscription: {
                    planId: 'starter',
                },
            },
        });
        assert.equal(managerSubscriptionUpdate.status, 403, 'manager must not update owner-only billing subscription');
        assert.equal(String(managerSubscriptionUpdate.body?.code || ''), 'ADMIN_FORBIDDEN');

        const createInvoice = await request(`/api/admin/organizations/${fixture.organizationId}/billing/invoices`, {
            method: 'POST',
            headers: ownerActor.writeHeaders,
            body: {
                amountDueCents: 49900,
                status: 'draft',
                notes: 'Governance billing invoice check',
            },
        });
        assert.equal(createInvoice.status, 201, 'owner should create billing invoice');
        const createdInvoice = createInvoice.body?.invoice || null;
        assert.ok(createdInvoice?.id, 'invoice id should be present');
        assert.equal(String(createdInvoice?.status || ''), 'draft');
        assert.equal(createdInvoice.amountPaidCents, 0);

        const openInvoice = await request(
            `/api/admin/organizations/${fixture.organizationId}/billing/invoices/${createdInvoice.id}/status`,
            { method: 'POST', headers: ownerActor.writeHeaders, body: { status: 'open' } }
        );
        assert.equal(openInvoice.status, 200, 'owner may open an unpaid draft invoice');
        assert.equal(openInvoice.body?.invoice?.status, 'open');
        assert.equal(openInvoice.body?.invoice?.amountPaidCents, 0);
        const beforePaidOverride = await adminBillingStore.getAdminBillingStateFromStore(prisma, fixture.organizationId);

        const markPaid = await request(
            `/api/admin/organizations/${fixture.organizationId}/billing/invoices/${createdInvoice.id}/status`,
            {
                method: 'POST',
                headers: ownerActor.writeHeaders,
                body: {
                    status: 'paid',
                },
            }
        );
        assertProviderRequired(markPaid, 'owner cannot mark an invoice paid without a verified provider event');
        await assertBillingUnchanged(prisma, fixture.organizationId, beforePaidOverride, 'denied paid override must not alter stored billing');

        const createPaidInvoice = await request(`/api/admin/organizations/${fixture.organizationId}/billing/invoices`, {
            method: 'POST', headers: ownerActor.writeHeaders,
            body: { amountDueCents: 49900, status: 'paid', amountPaidCents: 49900 },
        });
        assertProviderRequired(createPaidInvoice, 'owner cannot create a pre-paid invoice');
        await assertBillingUnchanged(prisma, fixture.organizationId, beforePaidOverride, 'denied paid creation must not add an invoice');

        const storedBillingState = await adminBillingStore.getAdminBillingStateFromStore(prisma, fixture.organizationId);
        assert.ok(storedBillingState, 'normalized admin billing state should persist to store');
        assert.deepEqual(storedBillingState.subscription, baseline.subscription);
        const storedInvoice = (storedBillingState.invoices || [])
            .find((entry) => String(entry?.id || '') === createdInvoice.id);
        assert.ok(storedInvoice, 'normalized admin billing invoice should persist to store');
        assert.equal(String(storedInvoice.status || ''), 'open');
        assert.equal(storedInvoice.amountPaidCents, 0);

        console.log('PASS: admin billing governance owner-scope checks');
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
