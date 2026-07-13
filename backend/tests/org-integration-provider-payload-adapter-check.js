const assert = require('node:assert/strict');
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
                        // Keep raw body.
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
    const email = `org-integration-adapter-payload-${label}-${suffix}@example.com`;
    const deviceId = `org-integration-adapter-payload-device-${label}-${suffix}`;
    const sessionToken = createSessionToken();
    const csrfToken = createCsrfToken();

    const user = await prisma.user.create({
        data: {
            emailLookupHash: hashEmailLookup(email),
            emailEncrypted: encryptEmail(email),
            passwordHash: hashAuthVerifier(`OrgIntegrationPayloadPassword!${suffix}`),
            recoveryHash: hashRecoveryVerifier(`ORG-INTEGRATION-PAYLOAD-RECOVERY-${label}-${suffix}`),
        },
    });

    const device = await prisma.userDevice.create({
        data: {
            userId: user.id,
            deviceId,
            deviceNumber: 1,
            label: `Org Integration Payload ${label} Device`,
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
            name: `Org Integration Payload ${suffix}`,
            slug: `org-integration-payload-${suffix}`.slice(0, 80),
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

async function enqueueFailedDelivery({ organizationId, headers, provider, endpoint }) {
    const failed = await request(`/api/orgs/${organizationId}/settings/integrations/deliveries/test`, {
        method: 'POST',
        headers,
        body: {
            provider,
            endpoint,
            status: 'failed',
        },
    });
    assert.equal(failed.status, 200, `${provider} failed delivery should be queued`);
    assert.ok(
        Array.isArray(failed.body?.settings?.deliveryQueue) && failed.body.settings.deliveryQueue.length >= 1,
        `${provider} queue should include retry row`
    );
}

async function processQueueLive({ organizationId, headers }) {
    const response = await request(`/api/orgs/${organizationId}/settings/integrations/deliveries/process-queue`, {
        method: 'POST',
        headers,
        body: {
            mode: 'live',
            includeFuture: true,
            limit: 10,
        },
    });
    assert.equal(response.status, 200, 'queue processing should succeed');
    assert.equal(Number(response.body?.processedCount || 0), 1, 'one queue entry should be processed');
    assert.equal(Number(response.body?.deliveredCount || 0), 1, 'one queue entry should be delivered');
    return response;
}

async function run() {
    const suffix = `${Date.now().toString(36)}${crypto.randomBytes(3).toString('hex')}`;
    const entities = {
        organizationIds: [],
        userIds: [],
    };
    const webhookDeliveries = [];

    const webhookServer = http.createServer((req, res) => {
        const chunks = [];
        req.on('data', (chunk) => chunks.push(chunk));
        req.on('end', () => {
            webhookDeliveries.push({
                method: req.method || '',
                url: req.url || '',
                headers: req.headers,
                body: Buffer.concat(chunks).toString('utf8'),
            });
            res.statusCode = 202;
            res.end('ok');
        });
    });
    await new Promise((resolve) => webhookServer.listen(0, '127.0.0.1', resolve));
    const webhookAddress = webhookServer.address();
    const webhookPort = typeof webhookAddress === 'object' && webhookAddress ? webhookAddress.port : 0;

    const app = createApp();
    const server = await new Promise((resolve) => {
        const instance = app.listen(0, () => resolve(instance));
    });
    const address = server.address();
    const actualPort = typeof address === 'object' && address ? address.port : 0;
    baseUrl = `http://127.0.0.1:${actualPort}`;

    try {
        const owner = await seedUserWithSession(suffix, 'owner');
        entities.userIds.push(owner.userId);

        const organization = await seedOrganization(suffix, owner.userId);
        entities.organizationIds.push(organization.id);
        await seedMembership(organization.id, owner.userId, 'owner');

        const splunkEndpoint = `http://127.0.0.1:${webhookPort}/services/collector`;
        const saveSplunk = await request(`/api/orgs/${organization.id}/settings/integrations`, {
            method: 'PUT',
            headers: owner.headers,
            body: {
                settings: {
                    correlationFields: ['actorId', 'resourceId', 'traceId'],
                    providers: {
                        splunk: {
                            enabled: true,
                            presetId: 'splunk_hec_cloud',
                            endpoint: splunkEndpoint,
                            transport: 'https_json',
                            authType: 'none',
                            signingMode: 'none',
                        },
                    },
                },
            },
        });
        assert.equal(saveSplunk.status, 200, 'splunk settings should save');

        await enqueueFailedDelivery({
            organizationId: organization.id,
            headers: owner.headers,
            provider: 'splunk',
            endpoint: splunkEndpoint,
        });
        const splunkProcessed = await processQueueLive({
            organizationId: organization.id,
            headers: owner.headers,
        });
        const splunkEntry = Array.isArray(splunkProcessed.body?.entries) ? splunkProcessed.body.entries[0] : null;
        assert.equal(String(splunkEntry?.payloadFormat || ''), 'splunk_hec_event');
        assert.equal(String(splunkEntry?.contentType || ''), 'application/json');

        assert.equal(webhookDeliveries.length, 1, 'splunk delivery should hit webhook once');
        const splunkCapture = webhookDeliveries[0];
        assert.equal(String(splunkCapture.headers['x-zerokey-payload-format'] || ''), 'splunk_hec_event');
        assert.equal(String(splunkCapture.headers['content-type'] || ''), 'application/json');
        const splunkBody = JSON.parse(splunkCapture.body);
        assert.equal(String(splunkBody?.sourcetype || ''), 'zerokey:audit');
        assert.equal(String(splunkBody?.event?.eventType || ''), 'organization_integration_retry_delivery');
        assert.equal(String(splunkBody?.event?.providerAdapter?.provider || ''), 'splunk');
        assert.equal(String(splunkBody?.event?.correlation?.actorId || '').startsWith('org:'), true);
        assert.equal(String(splunkBody?.event?.correlation?.resourceId || ''), String(splunkBody?.event?.sourceDeliveryId || ''));
        assert.equal(String(splunkBody?.event?.correlation?.traceId || '').length > 0, true);
        assert.equal(
            Object.prototype.hasOwnProperty.call(splunkBody?.event?.correlation || {}, 'actorType'),
            false,
            'custom correlation field set should omit actorType'
        );

        const elasticEndpoint = `http://127.0.0.1:${webhookPort}/_bulk`;
        const saveElastic = await request(`/api/orgs/${organization.id}/settings/integrations`, {
            method: 'PUT',
            headers: owner.headers,
            body: {
                settings: {
                    providers: {
                        elastic: {
                            enabled: true,
                            presetId: 'elastic_bulk',
                            endpoint: elasticEndpoint,
                            transport: 'https_ndjson',
                            authType: 'none',
                            signingMode: 'none',
                        },
                    },
                },
            },
        });
        assert.equal(saveElastic.status, 200, 'elastic settings should save');

        await enqueueFailedDelivery({
            organizationId: organization.id,
            headers: owner.headers,
            provider: 'elastic',
            endpoint: elasticEndpoint,
        });
        const elasticProcessed = await processQueueLive({
            organizationId: organization.id,
            headers: owner.headers,
        });
        const elasticEntry = Array.isArray(elasticProcessed.body?.entries) ? elasticProcessed.body.entries[0] : null;
        assert.equal(String(elasticEntry?.payloadFormat || ''), 'elastic_bulk_ndjson');
        assert.equal(String(elasticEntry?.contentType || ''), 'application/x-ndjson');

        assert.equal(webhookDeliveries.length, 2, 'elastic delivery should add second webhook call');
        const elasticCapture = webhookDeliveries[1];
        assert.equal(String(elasticCapture.headers['x-zerokey-payload-format'] || ''), 'elastic_bulk_ndjson');
        assert.equal(String(elasticCapture.headers['content-type'] || ''), 'application/x-ndjson');
        const ndjsonLines = String(elasticCapture.body || '')
            .split('\n')
            .map((line) => line.trim())
            .filter(Boolean);
        assert.equal(ndjsonLines.length, 2, 'elastic bulk payload should contain meta + document lines');
        const metaLine = JSON.parse(ndjsonLines[0]);
        const documentLine = JSON.parse(ndjsonLines[1]);
        assert.equal(String(metaLine?.index?._index || ''), 'zerokey-audit-events');
        assert.equal(String(documentLine?.eventType || ''), 'organization_integration_retry_delivery');
        assert.equal(String(documentLine?.providerAdapter?.provider || ''), 'elastic');
        assert.equal(String(documentLine?.correlation?.actorId || '').startsWith('org:'), true);
        assert.equal(String(documentLine?.correlation?.resourceId || ''), String(documentLine?.sourceDeliveryId || ''));
        assert.equal(String(documentLine?.correlation?.traceId || '').length > 0, true);
        assert.equal(
            Object.prototype.hasOwnProperty.call(documentLine?.correlation || {}, 'actorType'),
            false,
            'custom correlation field set should omit actorType'
        );

        console.log('PASS: organization integration provider payload adapter checks');
    } finally {
        if (entities.organizationIds.length > 0) {
            await prisma.organization.deleteMany({
                where: {
                    id: {
                        in: entities.organizationIds,
                    },
                },
            });
        }
        if (entities.userIds.length > 0) {
            await prisma.user.deleteMany({
                where: {
                    id: {
                        in: entities.userIds,
                    },
                },
            });
        }
        await new Promise((resolve, reject) => {
            server.close((error) => {
                if (error) reject(error);
                else resolve();
            });
        });
        await new Promise((resolve, reject) => {
            webhookServer.close((error) => {
                if (error) reject(error);
                else resolve();
            });
        });
    }
}

run().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
