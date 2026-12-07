const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { mock } = require('node:test');
const publicHttps = require('../lib/publicHttpsRequest');
const { assertDisposableSqliteTarget } = require('../lib/disposableTestDatabase');
const { encryptAtRest } = require('../lib/security');
const { PRIVATE_METADATA_CONTEXT, parseOrganizationPrivateMetadata, updateOrganizationPrivateMetadata } = require('../org/privateMetadataStore');

const providerEndpoints = Object.freeze({
    webhook: 'https://webhook.example.test/ingest',
    splunk: 'https://splunk.example.test/services/collector',
    elastic: 'https://elastic.example.test/_bulk',
});

function installProviderFixture() {
    assertDisposableSqliteTarget();
    assert.equal(require.cache[require.resolve('../routes/orgs')], undefined, 'Install the transport fixture before importing organization routes.');
    const requests = [];
    let status = 202;
    let unexpectedRequests = 0;
    const transport = mock.method(publicHttps, 'requestPublicHttps', async (endpoint, request) => {
        if (!Object.values(providerEndpoints).includes(String(endpoint)) || request.method !== 'POST') {
            unexpectedRequests += 1;
            throw new Error('Unexpected provider transport fixture request.');
        }
        const url = publicHttps.parsePublicHttpsUrl(endpoint);
        requests.push({ url: url.href, method: request.method, path: url.pathname, headers: request.headers, body: request.body });
        return { ok: status >= 200 && status < 300, status };
    });
    return {
        requests,
        setStatus: value => { status = value; },
        restore: () => {
            transport.mock.restore();
            assert.equal(unexpectedRequests, 0, 'Provider transport received a request outside the fixture contract.');
        },
    };
}

async function seedProviderRetry(prisma, { organizationId, endpoint = providerEndpoints.webhook, provider = 'customWebhook' }) {
    assertDisposableSqliteTarget();
    assert.ok(Object.values(providerEndpoints).includes(endpoint));
    return prisma.$transaction(async tx => {
        const { encryptedPrivateMetadata } = await tx.organization.findUniqueOrThrow({ where: { id: organizationId } });
        const metadata = parseOrganizationPrivateMetadata(encryptedPrivateMetadata);
        const settings = metadata.integrationSettings;
        assert.equal(settings?.providers?.[provider]?.endpoint, endpoint, 'Retry fixture must use an explicitly configured provider.');
        assert.equal(settings.retryEnabled, true);
        const createdAt = new Date().toISOString();
        const sourceDeliveryId = randomUUID();
        const failed = {
            id: sourceDeliveryId, provider, endpoint, status: 'failed', attempt: 1,
            httpStatus: 503, error: 'delivery_http_503', createdAt,
        };
        const queued = {
            id: randomUUID(), provider, endpoint, sourceDeliveryId, attempt: 2,
            maxAttempts: settings.retryMaxAttempts, lastHttpStatus: 503, lastError: failed.error,
            nextAttemptAt: createdAt, createdAt, updatedAt: createdAt,
        };
        const next = {
            ...metadata,
            integrationSettings: {
                ...settings,
                failedDeliveries: (settings.failedDeliveries || 0) + 1,
                deliveryLog: [failed, ...settings.deliveryLog],
                deliveryQueue: [queued, ...settings.deliveryQueue],
            },
        };
        await updateOrganizationPrivateMetadata(tx, organizationId, encryptedPrivateMetadata,
            encryptAtRest(JSON.stringify(next), PRIVATE_METADATA_CONTEXT));
        return { sourceDeliveryId, queueId: queued.id };
    });
}

module.exports = { installProviderFixture, providerEndpoints, seedProviderRetry };
