const assert = require('node:assert/strict');
const http = require('node:http');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'jwtsecrettestpepper-0123456789abcdef';
process.env.EMAIL_LOOKUP_PEPPER = process.env.EMAIL_LOOKUP_PEPPER || 'emaillookuptestpepper-0123456789abcdef';
process.env.EMAIL_ENCRYPTION_KEY = process.env.EMAIL_ENCRYPTION_KEY || 'emailencryptiontestkey-0123456789abcdef';
process.env.DATA_AT_REST_KEY = process.env.DATA_AT_REST_KEY || 'atresttestkey-0123456789abcdef';

const { createApp } = require('../server');
const prisma = require('../prisma/client');
const { storeStepUpGrant } = require('../middleware/stepUp');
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

async function seedUserWithSession(suffix) {
    const email = `admin-stepup-${suffix}@example.com`;
    const deviceId = `admin-stepup-device-${suffix}`;
    const sessionToken = createSessionToken();
    const csrfToken = createCsrfToken();

    const user = await prisma.user.create({
        data: {
            emailLookupHash: hashEmailLookup(email),
            emailEncrypted: encryptEmail(email),
            passwordHash: hashAuthVerifier(`AdminStepUpPassword!${suffix}`),
            recoveryHash: hashRecoveryVerifier(`ADMIN-STEPUP-RECOVERY-${suffix}`),
        },
    });

    const device = await prisma.userDevice.create({
        data: {
            userId: user.id,
            deviceId,
            deviceNumber: 1,
            label: `Admin StepUp Device ${suffix}`,
        },
    });

    const session = await prisma.userSession.create({
        data: {
            userId: user.id,
            deviceId: device.id,
            sessionTokenHash: hashSessionToken(sessionToken),
            csrfTokenHash: hashSessionToken(csrfToken),
            expiresAt: new Date(Date.now() + (60 * 60 * 1000)),
        },
        select: {
            id: true,
        },
    });

    return {
        userId: user.id,
        sessionId: session.id,
        writeHeaders: {
            Cookie: buildCookieHeader({ zk_sid: sessionToken, zk_csrf: csrfToken }),
            'x-device-id': deviceId,
            'x-csrf-token': csrfToken,
        },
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
    const previousMode = process.env.ADMIN_STEP_UP_MODE;
    process.env.ADMIN_STEP_UP_MODE = 'enforce';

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
        const ownerActor = await seedUserWithSession(suffix);
        const organization = await prisma.organization.create({
            data: {
                name: `Admin StepUp Org ${suffix}`,
                slug: `admin-stepup-org-${suffix}`.slice(0, 80),
                createdByUserId: ownerActor.userId,
            },
        });
        await prisma.organizationMember.create({
            data: {
                organizationId: organization.id,
                userId: ownerActor.userId,
                role: 'owner',
                status: 'active',
                joinedAt: new Date(),
            },
        });

        fixture = {
            organizationId: organization.id,
            userIds: [ownerActor.userId],
        };

        const blocked = await request(`/api/admin/organizations/${organization.id}/billing/subscription`, {
            method: 'PUT',
            headers: ownerActor.writeHeaders,
            body: {
                subscription: {
                    planId: 'enterprise',
                    seatLimit: 50,
                },
            },
        });
        assert.equal(blocked.status, 403, 'enforce mode must block without fresh step-up');
        assert.equal(Boolean(blocked.body?.stepUpRequired), true, 'stepUpRequired must be true');
        assert.equal(
            String(blocked.body?.action || ''),
            'admin_billing_subscription_update',
            'action id must match admin step-up wrapper action'
        );

        const granted = await prisma.$transaction(tx => storeStepUpGrant(
            tx, ownerActor.userId, ownerActor.sessionId, 'admin_billing_subscription_update', 'totp',
        ));
        assert.equal(granted, true);

        const providerRequired = await request(`/api/admin/organizations/${organization.id}/billing/subscription`, {
            method: 'PUT',
            headers: ownerActor.writeHeaders,
            body: {
                subscription: {
                    planId: 'enterprise',
                    seatLimit: 50,
                    status: 'active',
                },
            },
        });
        assert.equal(providerRequired.status, 409);
        assert.equal(providerRequired.body?.code, 'ADMIN_BILLING_PROVIDER_REQUIRED',
            'the action grant satisfies step-up while provider authorization still protects the subscription');

        const allowed = await request(`/api/admin/organizations/${organization.id}/billing/subscription`, {
            method: 'PUT',
            headers: ownerActor.writeHeaders,
            body: { subscription: {} },
        });
        assert.equal(allowed.status, 200, 'enforce mode allows an authorized save with unchanged provider fields');

        process.env.ADMIN_STEP_UP_MODE = 'monitor';

        const monitorAllowed = await request(`/api/admin/organizations/${organization.id}/billing/invoices`, {
            method: 'POST',
            headers: ownerActor.writeHeaders,
            body: {
                amountDueCents: 12345,
                status: 'open',
                notes: 'Monitor mode should allow.',
            },
        });
        assert.equal(monitorAllowed.status, 201, 'monitor mode should allow without blocking');

        console.log('PASS: admin step-up wrapper enforce/monitor behavior checks');
    } finally {
        process.env.ADMIN_STEP_UP_MODE = previousMode;
        await cleanupFixture(fixture);
        await new Promise((resolve) => server.close(resolve));
    }
}

run().catch((error) => {
    console.error('FAIL: admin step-up wrapper checks failed');
    console.error(error);
    process.exitCode = 1;
});

