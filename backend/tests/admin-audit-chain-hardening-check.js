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
const { buildAuditChainPayload } = require('../org/v3/auditLedger');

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

function safeJsonParseObject(value) {
    const raw = String(value || '').trim();
    if (!raw) return {};
    try {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
        return {};
    } catch {
        return {};
    }
}

async function seedUserWithSession(suffix, label) {
    const email = `admin-audit-chain-${label}-${suffix}@example.com`;
    const deviceId = `admin-audit-chain-device-${label}-${suffix}`;
    const sessionToken = createSessionToken();
    const csrfToken = createCsrfToken();

    const user = await prisma.user.create({
        data: {
            emailLookupHash: hashEmailLookup(email),
            emailEncrypted: encryptEmail(email),
            passwordHash: hashAuthVerifier(`AdminAuditChainPassword!${suffix}`),
            recoveryHash: hashRecoveryVerifier(`ADMIN-AUDIT-CHAIN-RECOVERY-${label}-${suffix}`),
        },
    });

    const device = await prisma.userDevice.create({
        data: {
            userId: user.id,
            deviceId,
            deviceNumber: 1,
            label: `Admin Audit Chain ${label} Device`,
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
    const previousStepUpMode = process.env.ADMIN_STEP_UP_MODE;
    const previousDualControlMode = process.env.ADMIN_DUAL_CONTROL_MODE;
    process.env.ADMIN_STEP_UP_MODE = 'off';
    process.env.ADMIN_DUAL_CONTROL_MODE = 'off';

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
        const targetActor = await seedUserWithSession(suffix, 'target');

        const organization = await prisma.organization.create({
            data: {
                name: `Admin Audit Chain Org ${suffix}`,
                slug: `admin-audit-chain-org-${suffix}`.slice(0, 80),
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
        const targetMembership = await prisma.organizationMember.create({
            data: {
                organizationId: organization.id,
                userId: targetActor.userId,
                role: 'member',
                status: 'active',
                joinedAt: new Date(),
            },
            select: { id: true },
        });

        fixture = {
            organizationId: organization.id,
            userIds: [ownerActor.userId, targetActor.userId],
        };

        const saveTemplate = await request(
            `/api/admin/organizations/${organization.id}/delegated-persona-templates/audit-template`,
            {
                method: 'PUT',
                headers: ownerActor.writeHeaders,
                body: {
                    name: 'Audit Template',
                    personas: ['helpdesk_admin'],
                    description: 'Template for audit chain test',
                },
            }
        );
        assert.equal(saveTemplate.status, 200, 'template save should pass');

        const assignPersona = await request(
            `/api/admin/organizations/${organization.id}/delegated-personas/${targetMembership.id}`,
            {
                method: 'PUT',
                headers: ownerActor.writeHeaders,
                body: {
                    personas: ['helpdesk_admin'],
                    reason: 'Audit chain assignment validation',
                },
            }
        );
        assert.equal(assignPersona.status, 200, 'persona assign should pass');

        const createInvoice = await request(`/api/admin/organizations/${organization.id}/billing/invoices`, {
            method: 'POST',
            headers: ownerActor.writeHeaders,
            body: {
                amountDueCents: 4599,
                status: 'open',
                notes: 'Audit chain invoice',
            },
        });
        assert.equal(createInvoice.status, 201, 'billing invoice create should pass');

        const actionTypes = [
            'admin_delegated_persona_template_saved',
            'admin_delegated_persona_updated',
            'admin_billing_invoice_created',
        ];
        const rows = await prisma.organizationActivityLog.findMany({
            where: {
                organizationId: organization.id,
                actionType: { in: actionTypes },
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

        assert.equal(rows.length >= 3, true, 'expected at least 3 audit rows for chain verification');

        let previousChainHash = '';
        for (const row of rows) {
            const metadata = safeJsonParseObject(row.metadataJson);
            const auditChain = (metadata && typeof metadata.auditChain === 'object' && metadata.auditChain)
                ? metadata.auditChain
                : null;
            assert.ok(auditChain, `auditChain must be present on log ${row.id}`);
            assert.equal(Number(auditChain.v || 0), 1, `audit chain version must be 1 on ${row.id}`);
            assert.equal(
                String(auditChain.previousChainHash || ''),
                previousChainHash,
                `previousChainHash mismatch on ${row.id}`
            );

            const metadataForHash = { ...metadata };
            delete metadataForHash.auditChain;
            const expected = buildAuditChainPayload({
                organizationId: row.organizationId,
                actorMemberId: row.actorMemberId || null,
                actionType: row.actionType,
                targetType: row.targetType || null,
                targetId: row.targetId || null,
                metadata: metadataForHash,
                previousChainHash,
            });
            assert.equal(
                String(auditChain.eventHash || ''),
                String(expected.eventHash || ''),
                `eventHash mismatch on ${row.id}`
            );
            assert.equal(
                String(auditChain.chainHash || ''),
                String(expected.chainHash || ''),
                `chainHash mismatch on ${row.id}`
            );
            previousChainHash = String(auditChain.chainHash || '');
            assert.ok(previousChainHash.length > 0, `chain hash should not be empty on ${row.id}`);
        }

        console.log('PASS: admin tamper-evident audit chain checks');
    } finally {
        process.env.ADMIN_STEP_UP_MODE = previousStepUpMode;
        process.env.ADMIN_DUAL_CONTROL_MODE = previousDualControlMode;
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
