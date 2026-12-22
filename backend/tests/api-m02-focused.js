// One small, independently disposable batch. IDs correspond to the retained M02 ledger delta.
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const cases = require('./fixtures/m02-route-cases.json');
const { assertDisposableSqliteTarget } = require('../lib/disposableTestDatabase');
assertDisposableSqliteTarget();
assert.equal(process.env.NODE_ENV, 'test');
process.env.ADMIN_STEP_UP_MODE = 'enforce';
const prisma = require('../prisma/client');
const { buildEmailIdentity } = require('../lib/security');
const { generateSecret } = require('../lib/secretSecurity');
const { createSessionToken, createCsrfToken, hashSessionToken, SESSION_COOKIE_NAME, CSRF_COOKIE_NAME } = require('../lib/session');
const { grantFixtureActions } = require('./fixtures/scopedStepUp');
const { createApp } = require('../server');

async function actor(label) {
    const { id: userId } = await prisma.user.create({ data: {
        ...buildEmailIdentity(label + '@example.test'), passwordHash: generateSecret(), recoveryHash: generateSecret(),
    } });
    const device = await prisma.userDevice.create({ data: { userId, deviceId: label + '-device', deviceNumber: 1, label } });
    const token = createSessionToken();
    const csrf = createCsrfToken();
    await prisma.userSession.create({ data: { userId, deviceId: device.id, sessionTokenHash: hashSessionToken(token),
        csrfTokenHash: hashSessionToken(csrf), expiresAt: new Date(Date.now() + 180000) } });
    const org = await prisma.organization.create({ data: { name: label, slug: label, createdByUserId: userId } });
    await prisma.organizationMember.create({ data: { organizationId: org.id, userId, role: 'owner', status: 'active' } });
    return { userId, org, headers: { Cookie: SESSION_COOKIE_NAME + '=' + token + '; ' + CSRF_COOKIE_NAME + '=' + csrf,
        'x-csrf-token': csrf, 'x-device-id': device.deviceId, 'content-type': 'application/json' } };
}

const payloads = {
    78: { accountName: 'synthetic@example.test' },
    92: { email: 'invalid' }, 110: { name: 'Local group' },
    128: { requireMfa: true }, 143: { type: 'invalid' },
    181: { prefixes: ['ABCDE', 'ABCDF', 'ABCDE'] }, 182: { prefix: 'ABCDE' },
    184: { shareMode: 'link_key' },
};

async function main() {
    const ids = process.argv.slice(2).map(Number);
    const batch = cases.filter(([id]) => ids.includes(id));
    assert.ok(batch.length > 0 && batch.length <= 12 && batch.length === ids.length, 'Request 1 to 12 distinct listed cases.');
    const owner = await actor('m02-local');
    const other = await actor('m02-independent');
    const server = createApp().listen(0, '127.0.0.1');
    const localFetch = globalThis.fetch;
    let blocked = 0;
    try {
        await once(server, 'listening');
        const origin = 'http://127.0.0.1:' + server.address().port;
        globalThis.fetch = (url, options) => {
            const endpoint = new URL(url);
            if (endpoint.origin === origin) return localFetch(url, { ...options, redirect: 'error' });
            if (['ABCDE', 'ABCDF'].some(p => endpoint.href === 'https://api.pwnedpasswords.com/range/' + p)) {
                return Promise.resolve(new Response('C'.repeat(35) + ':17'));
            }
            blocked++;
            throw new Error('Unexpected external request in disposable fixture.');
        };
        const evidence = {};
        // Delete the synthetic tenant only after all the other cases in its batch.
        for (const [id, key, status, field, action] of batch.sort(([a], [b]) => Number(a === 98) - Number(b === 98))) {
            const [method, route] = key.split(' ');
            let target = route.replace(':orgId', owner.org.id);
            if (id === 6) {
                await grantFixtureActions(prisma, owner, 'admin_access_review_create');
                const created = await fetch(origin + target.split('/:reviewId')[0], { method: 'POST', headers: owner.headers,
                    body: '{}', signal: AbortSignal.timeout(10000) });
                assert.equal(created.status, 201);
                const { review } = await created.json();
                assert.ok(review.id);
                target = target.replace(':reviewId', review.id);
            }
            const url = origin + target.replace(':provider', 'splunk')
                .replace(':subjectType', 'member').replace(/:\w+/g, () => randomUUID());
            const request = async subject => {
                const result = await fetch(url, { method, headers: subject.headers,
                    body: method === 'GET' ? undefined : JSON.stringify(payloads[id] || {}), signal: AbortSignal.timeout(10000) });
                const body = await result.json();
                assert.ok(!JSON.stringify(body).includes(other.org.id), 'Unexpected second tenant in result');
                return [result.status, body];
            };
            let seen;
            try {
                if (route.includes(':orgId')) {
                    const [denied, payload] = await request(other);
                    assert.equal(denied, 404);
                    assert.equal(payload.code, 'ORG_NOT_FOUND');
                }
                if (action) {
                    // Several distinct endpoints share a reusable grant. Exercise each from an ungranted session.
                    await prisma.stepUpChallenge.deleteMany({ where: { userId: owner.userId, action: { startsWith: 'grant:' } } });
                    const [denied, payload] = await request(owner);
                    assert.equal(denied, 403);
                    assert.equal(payload.stepUpRequired, true);
                    assert.equal(payload.action, action);
                    await grantFixtureActions(prisma, owner, action);
                }
                const [actual, data] = await request(owner);
                seen = { actual, code: /^[A-Z0-9_]+$/.test(data.code || '') ? data.code : undefined,
                    fields: Object.keys(data).filter(key => /^[a-zA-Z]+$/.test(key)).slice(0, 8) };
                assert.equal(actual, status);
                assert.ok(!data.stepUpRequired);
                if (status >= 400) {
                    if (id === 59 || id === 141) {
                        assert.equal(data.verification.valid, false);
                        assert.equal(data.organizationId, owner.org.id);
                    } else if (field) assert.equal(data.code, field);
                    else assert.ok(typeof data.error === 'string' && data.error.length > 0);
                } else {
                    assert.ok(Object.hasOwn(data, field));
                    if (data.organizationId) assert.equal(data.organizationId, owner.org.id);
                }
                if ([6, 11, 40, 51].includes(id)) {
                    assert.ok(!data.signedExport);
                    process.env.ADMIN_AUDIT_EXPORT_SIGNING_SECRET = generateSecret();
                    try {
                        await grantFixtureActions(prisma, owner, action);
                        const [signedStatus, payload] = await request(owner);
                        assert.equal(signedStatus, 200);
                        assert.equal(payload.organizationId, owner.org.id);
                        const signing = require('../admin/adminAuditExportService');
                        assert.equal(signing.verifySignedAuditExportEnvelope(payload.signedExport).valid, true);
                    } finally { delete process.env.ADMIN_AUDIT_EXPORT_SIGNING_SECRET; }
                }
                if (id === 38) {
                    const incidents = require('../admin/adminIncidentService');
                    const existing = await incidents.upsertAdminIncidentCaseInStore(prisma, owner.org.id,
                        { id: randomUUID(), title: 'Local fixture incident' });
                    assert.equal((await incidents.findAdminIncidentCaseById(prisma, owner.org.id, existing.id)).id, existing.id);
                    assert.equal(await incidents.findAdminIncidentCaseById(prisma, other.org.id, existing.id), null);
                }
                if (id === 78) {
                    assert.ok(data.otpauthUri.startsWith('otpauth://totp/'));
                    assert.equal((await prisma.userTwoFactor.findUniqueOrThrow({ where: { userId: owner.userId } })).isEnabled, false);
                }
                if (id === 95) assert.equal(data.stats.activeLeaks, 0);
                if (id === 96) assert.equal(data.organizations.length, 1);
                if (id === 98) {
                    assert.equal(data.status, 'deleted');
                    assert.equal(await prisma.organization.count({ where: { id: owner.org.id } }), 0);
                }
                if (id === 110) {
                    assert.equal(data.name, 'Local group');
                    assert.equal((await prisma.organizationGroup.findUniqueOrThrow({ where: { id: data.id } })).organizationId, owner.org.id);
                }
                if (id === 128) assert.equal(data.policy.requireMfa, true);
                if (id === 149) assert.equal(data.actorRole, 'owner');
                if (id === 180) assert.deepEqual(data.invites, []);
                if (id === 181 || id === 182) {
                    const entries = [['C'.repeat(35), 17]];
                    assert.equal(data.unavailable, false);
                    if (id === 181) assert.deepEqual(data.ranges, { ABCDE: entries, ABCDF: entries });
                    else assert.deepEqual(data.entries, entries);
                }
                assert.equal(blocked, 0);
                evidence[key] = { id, status, contract: field || seen.code || (data.verification ? 'verification.valid=false' : 'validation error'),
                    tenantIsolation: route.includes(':orgId'), scopedStepUp: action || undefined };
            } catch (error) {
                console.error('CASE', id, JSON.stringify(seen || {}), error.code || error.name,
                    /api-m02-focused.js:(\d+)/.exec(error.stack)?.[1]);
                process.exitCode = 1;
            }
        }
        assert.deepEqual(await prisma.organization.findUniqueOrThrow({ where: { id: other.org.id } }), other.org);
        assert.equal(await prisma.organizationActivityLog.count({ where: { organizationId: other.org.id } }), 0);
        console.log(JSON.stringify({ scope: 'disposable-sqlite', scenarios: Object.keys(evidence).length, evidence }));
    } finally {
        globalThis.fetch = localFetch;
        server.closeAllConnections();
        await new Promise(resolve => server.close(resolve));
    }
}

main().catch(error => {
    console.error('M02 fixture failed', error.code || error.name, /api-m02-focused.js:(\d+)/.exec(error.stack)?.[1]);
    process.exitCode = 1;
}).finally(() => prisma.$disconnect());
