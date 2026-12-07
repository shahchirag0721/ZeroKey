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
                        // Keep raw text body.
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
    const email = `admin-billing-provider-import-${label}-${suffix}@example.com`;
    const deviceId = `admin-billing-provider-import-device-${label}-${suffix}`;
    const sessionToken = createSessionToken();
    const csrfToken = createCsrfToken();

    const user = await prisma.user.create({
        data: {
            emailLookupHash: hashEmailLookup(email),
            emailEncrypted: encryptEmail(email),
            passwordHash: hashAuthVerifier(`AdminBillingProviderImportPassword!${suffix}`),
            recoveryHash: hashRecoveryVerifier(`ADMIN-BILLING-PROVIDER-IMPORT-RECOVERY-${label}-${suffix}`),
        },
    });

    const device = await prisma.userDevice.create({
        data: {
            userId: user.id,
            deviceId,
            deviceNumber: 1,
            label: `Admin Billing Provider Import ${label} Device`,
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
            name: `Admin Billing Provider Import Org ${suffix}`,
            slug: `admin-billing-provider-import-org-${suffix}`.slice(0, 80),
            createdByUserId: ownerUserId,
        },
    });
    await prisma.organizationMember.createMany({
        data: [
            {
                organizationId: organization.id,
                userId: ownerUserId,
                role: 'owner',
                status: 'active',
                joinedAt: new Date(),
            },
            {
                organizationId: organization.id,
                userId: managerUserId,
                role: 'manager',
                status: 'active',
                joinedAt: new Date(),
            },
        ],
    });
    return {
        organizationId: organization.id,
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

        const createdInvoiceResponse = await request(`/api/admin/organizations/${fixture.organizationId}/billing/invoices`, {
            method: 'POST',
            headers: ownerActor.writeHeaders,
            body: {
                amountDueCents: 129900,
                status: 'open',
                notes: 'Provider import seed invoice',
            },
        });
        assert.equal(createdInvoiceResponse.status, 201, 'owner should create seed invoice');
        const createdInvoice = createdInvoiceResponse.body?.invoice || null;
        assert.ok(createdInvoice?.id, 'seed invoice should have id');

        const managerImport = await request(`/api/admin/organizations/${fixture.organizationId}/billing/provider-sync/import`, {
            method: 'POST',
            headers: managerActor.writeHeaders,
            body: {
                snapshot: {
                    provider: 'stripe',
                    invoices: [],
                },
            },
        });
        assert.equal(managerImport.status, 403, 'manager must not import provider snapshot');
        assert.equal(String(managerImport.body?.code || ''), 'ADMIN_FORBIDDEN');

        const importedAtIso = new Date().toISOString();
        const importRequest = {
            method: 'POST',
            headers: ownerActor.writeHeaders,
            body: {
                snapshot: {
                    provider: 'stripe',
                    importedAt: importedAtIso,
                    subscriptionStatus: 'past_due',
                    seatLimit: 45,
                    invoices: [
                        {
                            id: createdInvoice.id,
                            number: createdInvoice.number,
                            status: 'paid',
                            amountDueCents: createdInvoice.amountDueCents,
                            amountPaidCents: createdInvoice.amountDueCents,
                            currencyCode: createdInvoice.currencyCode,
                            dueAt: createdInvoice.dueAt,
                            paidAt: importedAtIso,
                            notes: 'Synced from provider',
                        },
                        {
                            id: `provider_ext_${suffix}`,
                            number: `STRIPE-${suffix.slice(0, 8).toUpperCase()}`,
                            status: 'open',
                            amountDueCents: 339900,
                            amountPaidCents: 0,
                            currencyCode: 'USD',
                            issuedAt: importedAtIso,
                            dueAt: new Date(Date.now() + (15 * 24 * 60 * 60 * 1000)).toISOString(),
                            notes: 'Created from provider snapshot',
                        },
                    ],
                },
                applyInvoiceStatus: true,
                applySubscriptionStatus: true,
                createMissingInvoices: true,
                matchMode: 'either',
                autoSyncSeatLimit: false,
                autoMarkOverdue: false,
            },
        };
        const beforeImport = await adminBillingStore.getAdminBillingStateFromStore(prisma, fixture.organizationId);
        const deniedImport = await request(`/api/admin/organizations/${fixture.organizationId}/billing/provider-sync/import`, importRequest);
        assertProviderRequired(deniedImport, 'owner-supplied provider snapshot cannot authorize financial changes');
        await assertBillingUnchanged(prisma, fixture.organizationId, beforeImport, 'denied snapshot must preserve all stored billing state');

        // These synthetic records represent financial state established by a verified provider.
        const authorizedState = await seedBillingState(prisma, fixture.organizationId, {
            subscription: { status: 'past_due', seatLimit: 45 },
            invoices: importRequest.body.snapshot.invoices.map((invoice) => ({ ...invoice, notes: 'Provider fixture' })),
        });
        const ownerImport = await request(`/api/admin/organizations/${fixture.organizationId}/billing/provider-sync/import`, importRequest);
        assert.equal(ownerImport.status, 200, 'owner may import matching records and update nonfinancial provider metadata');
        assert.equal(String(ownerImport.body?.importSummary?.provider || ''), 'stripe');
        assert.equal(Number(ownerImport.body?.importSummary?.syncedCount || 0), 2);
        assert.equal(Number(ownerImport.body?.importSummary?.createdCount || 0), 0);
        assert.equal(Number(ownerImport.body?.subscription?.seatLimit || 0), 45);
        assert.equal(String(ownerImport.body?.subscription?.status || ''), 'past_due');
        assert.ok(String(ownerImport.body?.report?.runId || '').startsWith('recon_'));

        const invoices = Array.isArray(ownerImport.body?.invoices) ? ownerImport.body.invoices : [];
        const syncedInvoice = invoices.find((row) => String(row?.id || '') === createdInvoice.id);
        assert.ok(syncedInvoice, 'synced invoice should exist in response');
        assert.equal(String(syncedInvoice.status || ''), 'paid', 'matching import preserves provider-set payment status');
        assert.equal(syncedInvoice.amountPaidCents, createdInvoice.amountDueCents);
        assert.equal(syncedInvoice.notes, 'Synced from provider', 'allowed nonfinancial invoice metadata is updated');

        const createdProviderInvoice = invoices.find((row) => String(row?.id || '') === `provider_ext_${suffix}`);
        assert.ok(createdProviderInvoice, 'previously authorized provider invoice remains present');
        assert.equal(String(createdProviderInvoice.status || ''), 'open');
        assert.equal(invoices.length, authorizedState.invoices.length, 'tenant import must not create financial records');

        assert.equal(String(ownerImport.body?.providerSync?.provider || ''), 'stripe');
        assert.equal(String(ownerImport.body?.providerSync?.lastEventType || ''), 'provider_snapshot_import');
        assert.equal(String(ownerImport.body?.providerSync?.lastResult || ''), 'applied');

        const activityLog = await prisma.organizationActivityLog.findFirst({
            where: {
                organizationId: fixture.organizationId,
                actionType: 'admin_billing_provider_snapshot_imported',
            },
            orderBy: {
                createdAt: 'desc',
            },
        });
        assert.ok(activityLog, 'provider snapshot import should create activity log entry');

        const storedBillingState = await adminBillingStore.getAdminBillingStateFromStore(prisma, fixture.organizationId);
        assert.ok(storedBillingState, 'normalized provider-import billing state should persist to store');
        assert.equal(String(storedBillingState.subscription?.status || ''), 'past_due');
        assert.equal(String(storedBillingState.providerSync?.provider || ''), 'stripe');
        assert.equal(String(storedBillingState.providerSync?.lastResult || ''), 'applied');
        assert.ok(
            (storedBillingState.invoices || []).some((entry) => (
                String(entry?.id || '') === `provider_ext_${suffix}` && String(entry?.status || '') === 'open'
            )),
            'provider-created invoice should persist to normalized store'
        );

        console.log('PASS: admin billing provider snapshot import checks');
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
