const assert = require('node:assert/strict');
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

async function seedUserWithSession(suffix) {
    const email = `admin-rate-limit-${suffix}@example.com`;
    const deviceId = `admin-rate-limit-device-${suffix}`;
    const sessionToken = createSessionToken();
    const csrfToken = createCsrfToken();

    const user = await prisma.user.create({
        data: {
            emailLookupHash: hashEmailLookup(email),
            emailEncrypted: encryptEmail(email),
            passwordHash: hashAuthVerifier(`AdminRatePassword!${suffix}`),
            recoveryHash: hashRecoveryVerifier(`ADMIN-RATE-RECOVERY-${suffix}`),
        },
    });

    const device = await prisma.userDevice.create({
        data: {
            userId: user.id,
            deviceId,
            deviceNumber: 1,
            label: `Admin Rate Device ${suffix}`,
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
        headers: {
            Cookie: buildCookieHeader({ zk_sid: sessionToken, zk_csrf: csrfToken }),
            'x-device-id': deviceId,
            'x-csrf-token': csrfToken,
        },
    };
}

async function run() {
    const previousBulkMode = process.env.ADMIN_BULK_RATE_LIMIT_MODE;
    const previousBulkLimit = process.env.ADMIN_BULK_RATE_LIMIT_BILLING_BULK_MAX_ATTEMPTS;
    const previousStepUpMode = process.env.ADMIN_STEP_UP_MODE;
    const previousEndpointPolicyMode = process.env.ADMIN_ENDPOINT_POLICY_MODE;

    process.env.ADMIN_BULK_RATE_LIMIT_MODE = 'enforce';
    process.env.ADMIN_BULK_RATE_LIMIT_BILLING_BULK_MAX_ATTEMPTS = '2';
    process.env.ADMIN_STEP_UP_MODE = 'monitor';
    process.env.ADMIN_ENDPOINT_POLICY_MODE = 'monitor';

    const app = createApp();
    const server = await new Promise((resolve) => {
        const instance = app.listen(0, () => resolve(instance));
    });
    const address = server.address();
    const actualPort = typeof address === 'object' && address ? address.port : 0;
    baseUrl = `http://127.0.0.1:${actualPort}`;

    let userId = '';
    let organizationId = '';

    try {
        const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
        const actor = await seedUserWithSession(suffix);
        userId = actor.userId;

        const organization = await prisma.organization.create({
            data: {
                name: `Admin Rate Org ${suffix}`,
                slug: `admin-rate-org-${suffix}`.slice(0, 80),
                createdByUserId: actor.userId,
            },
        });
        organizationId = organization.id;

        await prisma.organizationMember.create({
            data: {
                organizationId,
                userId: actor.userId,
                role: 'owner',
                status: 'active',
                joinedAt: new Date(),
            },
        });

        const runOne = await request(`/api/admin/organizations/${organizationId}/billing/reconciliation/run`, {
            method: 'POST',
            headers: actor.headers,
            body: {
                autoSyncSeatLimit: false,
            },
        });
        assert.equal(runOne.status, 200, 'first billing bulk action should pass');

        const runTwo = await request(`/api/admin/organizations/${organizationId}/billing/reconciliation/run`, {
            method: 'POST',
            headers: actor.headers,
            body: {
                autoSyncSeatLimit: false,
            },
        });
        assert.equal(runTwo.status, 200, 'second billing bulk action should pass');

        const runThree = await request(`/api/admin/organizations/${organizationId}/billing/reconciliation/run`, {
            method: 'POST',
            headers: actor.headers,
            body: {
                autoSyncSeatLimit: false,
            },
        });
        assert.equal(runThree.status, 429, 'third billing bulk action should be rate-limited');
        assert.equal(
            String(runThree.body?.code || ''),
            'ADMIN_BULK_ACTION_RATE_LIMITED',
            'rate-limit code should match'
        );
        assert.equal(
            String(runThree.body?.action || ''),
            'admin_billing_reconciliation_run',
            'response should include resolved action id'
        );
        assert.ok(
            Number.parseInt(String(runThree.body?.retryAfterSeconds || '0'), 10) >= 1,
            'retryAfterSeconds should be present'
        );
        assert.ok(
            Number.parseInt(String(runThree.headers?.['retry-after'] || '0'), 10) >= 1,
            'Retry-After header should be present'
        );
    } finally {
        await new Promise((resolve) => server.close(resolve));
        if (organizationId) {
            await prisma.organization.deleteMany({
                where: { id: organizationId },
            }).catch(() => null);
        }
        if (userId) {
            await prisma.user.deleteMany({
                where: { id: userId },
            }).catch(() => null);
        }

        if (previousBulkMode === undefined) {
            delete process.env.ADMIN_BULK_RATE_LIMIT_MODE;
        } else {
            process.env.ADMIN_BULK_RATE_LIMIT_MODE = previousBulkMode;
        }
        if (previousBulkLimit === undefined) {
            delete process.env.ADMIN_BULK_RATE_LIMIT_BILLING_BULK_MAX_ATTEMPTS;
        } else {
            process.env.ADMIN_BULK_RATE_LIMIT_BILLING_BULK_MAX_ATTEMPTS = previousBulkLimit;
        }
        if (previousStepUpMode === undefined) {
            delete process.env.ADMIN_STEP_UP_MODE;
        } else {
            process.env.ADMIN_STEP_UP_MODE = previousStepUpMode;
        }
        if (previousEndpointPolicyMode === undefined) {
            delete process.env.ADMIN_ENDPOINT_POLICY_MODE;
        } else {
            process.env.ADMIN_ENDPOINT_POLICY_MODE = previousEndpointPolicyMode;
        }
        await prisma.$disconnect();
    }
}

run()
    .then(() => {
        console.log('PASS: admin bulk action rate-limit checks verified');
    })
    .catch((error) => {
        console.error('FAIL: admin bulk action rate-limit checks failed');
        console.error(error);
        process.exitCode = 1;
    });

