const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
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
const adminSiemSequenceService = require('../admin/adminSiemSequenceService');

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

function safeJsonParseObject(value) {
    const raw = String(value || '').trim();
    if (!raw) return {};
    try {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            return parsed;
        }
        return {};
    } catch {
        return {};
    }
}

async function seedUserWithSession(suffix) {
    const email = `admin-siem-seq-${suffix}@example.com`;
    const deviceId = `admin-siem-seq-device-${suffix}`;
    const sessionToken = createSessionToken();
    const csrfToken = createCsrfToken();

    const user = await prisma.user.create({
        data: {
            emailLookupHash: hashEmailLookup(email),
            emailEncrypted: encryptEmail(email),
            passwordHash: hashAuthVerifier(`AdminSiemPassword!${suffix}`),
            recoveryHash: hashRecoveryVerifier(`ADMIN-SIEM-RECOVERY-${suffix}`),
        },
    });

    const device = await prisma.userDevice.create({
        data: {
            userId: user.id,
            deviceId,
            deviceNumber: 1,
            label: `Admin SIEM Device ${suffix}`,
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
        writeHeaders: {
            Cookie: buildCookieHeader({ zk_sid: sessionToken, zk_csrf: csrfToken }),
            'x-device-id': deviceId,
            'x-csrf-token': csrfToken,
        },
    };
}

function checkSigningPolicy() {
    const { buildAdminSiemSequenceEnvelope, verifyAdminSiemSequenceEnvelope } = adminSiemSequenceService;
    const currentSecret = randomBytes(32).toString('hex');
    const nextSecret = randomBytes(32).toString('hex');
    const event = { organizationId: 'policy-test-org', actionType: 'policy-test-event' };
    const enforceConfig = { mode: 'enforce', currentSecret, verifySecrets: [currentSecret] };
    const monitorConfig = { ...enforceConfig, mode: 'monitor' };
    const signed = buildAdminSiemSequenceEnvelope({ ...event, config: enforceConfig });
    assert.equal(signed.ok, true);

    const inMonitorMode = verifyAdminSiemSequenceEnvelope({ ...event, envelope: signed.envelope, config: monitorConfig });
    assert.equal(inMonitorMode.valid, true);
    assert.equal(inMonitorMode.mode, 'monitor');

    const unsigned = buildAdminSiemSequenceEnvelope({ ...event, config: { mode: 'monitor' } });
    assert.equal(unsigned.ok, true);
    assert.equal(verifyAdminSiemSequenceEnvelope({ ...event, envelope: unsigned.envelope, config: monitorConfig }).valid, true);
    const inEnforceMode = verifyAdminSiemSequenceEnvelope({ ...event, envelope: unsigned.envelope, config: enforceConfig });
    assert.equal(inEnforceMode.valid, false);
    assert.equal(inEnforceMode.mode, 'enforce');
    assert.match(inEnforceMode.reason, /signature_missing/);

    const rotatedConfig = { mode: 'enforce', currentSecret: nextSecret, verifySecrets: [nextSecret, currentSecret] };
    assert.equal(verifyAdminSiemSequenceEnvelope({ ...event, envelope: signed.envelope, config: rotatedConfig }).valid, true);

    const missingKeys = verifyAdminSiemSequenceEnvelope({ ...event, envelope: signed.envelope, config: { mode: 'enforce' } });
    assert.equal(missingKeys.valid, false);
    assert.match(missingKeys.reason, /no_verify_secret_configured/);
}

async function run() {
    checkSigningPolicy();
    const previousStepUpMode = process.env.ADMIN_STEP_UP_MODE;
    const previousPolicyMode = process.env.ADMIN_ENDPOINT_POLICY_MODE;
    const previousSiemMode = process.env.ADMIN_SIEM_SIGNING_MODE;
    const previousSiemSecret = process.env.ADMIN_SIEM_SIGNING_SECRET;
    const previousSiemKeyId = process.env.ADMIN_SIEM_SIGNING_KEY_ID;

    process.env.ADMIN_STEP_UP_MODE = 'off';
    process.env.ADMIN_ENDPOINT_POLICY_MODE = 'monitor';
    process.env.ADMIN_SIEM_SIGNING_MODE = 'enforce';
    process.env.ADMIN_SIEM_SIGNING_SECRET = 'admin-siem-signing-secret-v1';
    process.env.ADMIN_SIEM_SIGNING_KEY_ID = 'admin-siem-test-v1';

    const app = createApp();
    const server = await new Promise((resolve) => {
        const instance = app.listen(0, () => resolve(instance));
    });
    const address = server.address();
    const actualPort = typeof address === 'object' && address ? address.port : 0;
    baseUrl = `http://127.0.0.1:${actualPort}`;

    let organizationId = '';
    let userId = '';

    try {
        const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
        const actor = await seedUserWithSession(suffix);
        userId = actor.userId;

        const organization = await prisma.organization.create({
            data: {
                name: `Admin SIEM Org ${suffix}`,
                slug: `admin-siem-org-${suffix}`.slice(0, 80),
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

        const templateSave = await request(
            `/api/admin/organizations/${organizationId}/delegated-persona-templates/siem-template`,
            {
                method: 'PUT',
                headers: actor.writeHeaders,
                body: {
                    name: 'SIEM Template',
                    personas: ['helpdesk_admin'],
                    description: 'SIEM sequence test template',
                },
            }
        );
        assert.equal(templateSave.status, 200, 'template save should pass');

        const billingUpdate = await request(`/api/admin/organizations/${organizationId}/billing/invoices`, {
            method: 'POST',
            headers: actor.writeHeaders,
            body: {
                status: 'draft',
                amountDueCents: 2500,
                notes: 'Synthetic SIEM signing fixture',
            },
        });
        assert.equal(billingUpdate.status, 201, 'allowed draft invoice creation should pass');
        assert.equal(billingUpdate.body?.invoice?.amountPaidCents, 0);

        const rows = await prisma.organizationActivityLog.findMany({
            where: {
                organizationId,
                actionType: {
                    in: [
                        'admin_delegated_persona_template_saved',
                        'admin_billing_invoice_created',
                    ],
                },
            },
            orderBy: [
                { createdAt: 'asc' },
                { id: 'asc' },
            ],
            select: {
                id: true,
                organizationId: true,
                actorMemberId: true,
                actionType: true,
                targetType: true,
                targetId: true,
                metadataJson: true,
            },
        });
        assert.equal(rows.length >= 2, true, 'expected at least two admin activity rows');

        let previousSequence = 0;
        let previousEventDigest = '';
        for (const row of rows) {
            const metadata = safeJsonParseObject(row.metadataJson);
            const siemEvent = metadata?.siemEvent && typeof metadata.siemEvent === 'object'
                ? metadata.siemEvent
                : null;
            assert.ok(siemEvent, `siemEvent should be present on ${row.id}`);
            const sequence = Number(siemEvent.sequence || 0);
            assert.ok(sequence > 0, `siem sequence should be positive on ${row.id}`);
            assert.equal(sequence, previousSequence + 1, `siem sequence should be monotonic on ${row.id}`);
            assert.equal(
                String(siemEvent.previousEventDigest || ''),
                previousEventDigest,
                `siem previousEventDigest mismatch on ${row.id}`
            );
            assert.equal(
                String(siemEvent.signatureAlgorithm || ''),
                adminSiemSequenceService.ADMIN_SIEM_SIGNING_ALGORITHM,
                `siem signature algorithm mismatch on ${row.id}`
            );
            assert.equal(
                String(siemEvent.signatureKeyId || ''),
                'admin-siem-test-v1',
                `siem signature key id mismatch on ${row.id}`
            );
            assert.equal(Boolean(siemEvent.signatureApplied), true, `siem signature should be applied on ${row.id}`);

            const metadataForVerification = { ...metadata };
            delete metadataForVerification.auditChain;
            delete metadataForVerification.siemEvent;
            const verification = adminSiemSequenceService.verifyAdminSiemSequenceEnvelope({
                envelope: siemEvent,
                organizationId: row.organizationId,
                actorMemberId: row.actorMemberId || null,
                actionType: row.actionType,
                targetType: row.targetType || null,
                targetId: row.targetId || null,
                metadata: metadataForVerification,
                verifySecrets: ['admin-siem-signing-secret-v1'],
            });
            assert.equal(verification.valid, true, `siem signature verification should pass on ${row.id}`);

            previousSequence = sequence;
            previousEventDigest = String(siemEvent.eventDigest || '');
            assert.ok(previousEventDigest.length > 0, `siem event digest should be present on ${row.id}`);
        }

        console.log('PASS: admin SIEM signed sequence checks verified');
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
        if (previousStepUpMode === undefined) delete process.env.ADMIN_STEP_UP_MODE;
        else process.env.ADMIN_STEP_UP_MODE = previousStepUpMode;
        if (previousPolicyMode === undefined) delete process.env.ADMIN_ENDPOINT_POLICY_MODE;
        else process.env.ADMIN_ENDPOINT_POLICY_MODE = previousPolicyMode;
        if (previousSiemMode === undefined) delete process.env.ADMIN_SIEM_SIGNING_MODE;
        else process.env.ADMIN_SIEM_SIGNING_MODE = previousSiemMode;
        if (previousSiemSecret === undefined) delete process.env.ADMIN_SIEM_SIGNING_SECRET;
        else process.env.ADMIN_SIEM_SIGNING_SECRET = previousSiemSecret;
        if (previousSiemKeyId === undefined) delete process.env.ADMIN_SIEM_SIGNING_KEY_ID;
        else process.env.ADMIN_SIEM_SIGNING_KEY_ID = previousSiemKeyId;
    }
}

run().catch((error) => {
    console.error(`FAIL: ${error.stack || error.message}`);
    process.exitCode = 1;
}).finally(async () => {
    try {
        await prisma.$disconnect();
    } catch (_error) {
        // Ignore disconnect failure.
    }
});

