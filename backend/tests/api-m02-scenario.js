// CLI runs through the SQLite launcher. Only the PostgreSQL launcher attests a server-backed client.
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const { assertScenarioTarget } = require('./fixtures/m02-target');
if (require.main === module) require('../lib/disposableTestDatabase').assertDisposableSqliteTarget();
assert.equal(process.env.NODE_ENV, 'test');
process.env.ADMIN_STEP_UP_MODE = 'enforce';
process.env.ORG_INVITE_DELIVERY_MODE = 'disabled';
process.env.ORG_ROTATION_IN_PROCESS_WORKER_ENABLED = 'false';
const prisma = require('../prisma/client');
const { buildEmailIdentity } = require('../lib/security');
const { generateSecret } = require('../lib/secretSecurity');
const { createSessionToken, createCsrfToken, hashSessionToken, SESSION_COOKIE_NAME, CSRF_COOKIE_NAME } = require('../lib/session');
const { grantFixtureActions } = require('./fixtures/scopedStepUp');
const { createApp } = require('../server');
const cases = require('./fixtures/m02-route-cases.json');
let current = 'setup';

async function actor(label, role = 'owner', tenant, status = 'active') {
    const { id: userId } = await prisma.user.create({ data: {
        ...buildEmailIdentity(label + '@example.test'), passwordHash: generateSecret(), recoveryHash: generateSecret(),
    } });
    const orgId = tenant || (await prisma.organization.create({ data: {
        name: label, slug: label, createdByUserId: userId,
    } })).id;
    const { id: memberId } = await prisma.organizationMember.create({ data: { organizationId: orgId, userId, role, status } });
    return session({ userId, orgId, memberId }, label, 1);
}

async function session({ userId, orgId, memberId }, label, deviceNumber) {
    const device = await prisma.userDevice.create({ data: { userId, deviceId: label + '-device', deviceNumber, label } });
    const token = createSessionToken();
    const csrf = createCsrfToken();
    const { id: sessionId } = await prisma.userSession.create({ data: {
        userId, deviceId: device.id, sessionTokenHash: hashSessionToken(token),
        csrfTokenHash: hashSessionToken(csrf), expiresAt: new Date(Date.now() + 180000),
    } });
    return { userId, orgId, memberId, sessionId, headers: {
        cookie: SESSION_COOKIE_NAME + '=' + token + '; ' + CSRF_COOKIE_NAME + '=' + csrf,
        'x-csrf-token': csrf, 'x-device-id': device.deviceId, 'content-type': 'application/json',
    } };
}

async function revoked({ request }, args) {
    const ids = args.map(Number);
    const batch = cases.filter(([id, name]) => ids.includes(id) && name.includes('/:orgId'));
    assert.ok(batch.length > 0 && batch.length <= 12 && batch.length === ids.length);
    const owner = await actor('inactive-session');
    const { orgId, memberId, sessionId } = owner;
    const removed = await actor('former-member', 'member', orgId, 'removed');
    const record = await prisma.organizationSession.create({ data: {
        id: [orgId, memberId, sessionId].join(':'), organizationId: orgId, organizationMemberId: memberId,
        sessionId, status: 'revoked', revokedAt: new Date(),
    } });
    for (const [id, key] of batch) {
        const [method, route] = key.split(' ');
        const path = route.replace(':orgId', orgId).replace(':provider', 'splunk')
            .replace(':subjectType', 'member').replace(/:\w+/g, () => randomUUID());
        for (const [user, code, error] of [
            [removed, 'ORG_MEMBER_REVOKED', 'Membership is not active.'],
            [owner, 'ORG_SESSION_REVOKED', 'Organization session was revoked.'],
        ]) {
            current = id + '-' + code;
            const result = await request(user, method, path, 403, method === 'GET' ? undefined : {});
            assert.deepEqual(result, { error, code });
        }
    }
    const where = { organizationId: orgId };
    assert.deepEqual(await prisma.organizationSession.findMany({ where }), [record]);
    assert.equal(await prisma.organizationActivityLog.count({ where }), 0);
    assert.equal(await prisma.stepUpChallenge.count(), 0);
    return { ids, inactiveMembership: batch.length, revokedOrgSession: batch.length };
}

async function run(scenario, ...args) {
    const fixture = await assertScenarioTarget(prisma);
    const workflows = {
        revoked: tools => revoked(tools, args),
        activitywrites: tools => require('./fixtures/m02-feed-consistency').activitywrites({ ...tools, session }),
        activitywindow: tools => require('./fixtures/m02-feed-consistency').activitywindow({ ...tools, session }),
        inbox: tools => require('./fixtures/m02-feed-consistency').inbox({ ...tools, session }),
        roster: tools => require('./fixtures/m02-device-roster')({ ...tools, session }),
        admission: tools => require('./fixtures/m02-session-overlap').admission({ ...tools, session }),
        revokehistory: tools => require('./fixtures/m02-session-overlap').revokehistory({ ...tools, session }),
        trust: tools => require('./fixtures/m02-session-overlap').trust({ ...tools, session }),
        competing: tools => require('./fixtures/m02-session-overlap').competing({ ...tools, session }),
        logout: tools => require('./fixtures/m02-session-lifecycle').logout({ ...tools, session }),
        rotation: tools => require('./fixtures/m02-session-lifecycle').rotation({ ...tools, session }),
        devices: tools => require('./fixtures/m02-session-lifecycle').devices({ ...tools, session }),
        cancellation: tools => require('./fixtures/m02-deletion-cancel')(tools),
        rollback: tools => require('./fixtures/m02-deletion-rollback')(tools),
        inflight: tools => require('./fixtures/m02-deletion-inflight')(tools),
        deletion: tools => require('./fixtures/m02-deletion-request')({ ...tools, session }),
        preferences: tools => require('./fixtures/m02-preference-writes')({ ...tools, session }),
        notices: tools => require('./fixtures/m02-notice-preferences')({ ...tools, session }),
        ranges: tools => require('./fixtures/m02-range-responses')(tools),
        // The website integration is available only in the full checkout.
        settingsreadback: async tools => {
            const { runSettingsReadback } = await import('../../frontend/scripts/fixtures/m02-settings-readback.mjs');
            return runSettingsReadback(tools);
        },
        recoveryreadback: async tools => {
            const { runRecoveryReadback } = await import('../../frontend/scripts/fixtures/m02-recovery-readback.mjs');
            return runRecoveryReadback(tools);
        },
        recoverycancel: async tools => {
            const { runCancelledRecovery } = await import('../../frontend/scripts/fixtures/m02-recovery-cancel.mjs');
            return runCancelledRecovery(tools);
        },
        cancelscope: tools => require('./fixtures/m02-recovery-cancel').cancelscope(tools),
        canceloverlap: tools => require('./fixtures/m02-recovery-cancel').canceloverlap(tools),
        unlockconflict: tools => require('./fixtures/m02-unlock-conflict')(tools),
        wrapconflict: tools => require('./fixtures/m02-wrap-conflict')(tools),
        profileconflict: tools => require('./fixtures/m02-profile-conflict')(tools),
        profilehistory: tools => require('./fixtures/m02-profile-readback').profilehistory(tools),
        invitescope: tools => require('./fixtures/m02-invite-scope').invitescope(tools),
        invitecontention: tools => require('./fixtures/m02-invite-scope').invitecontention(tools),
        invitecancel: tools => require('./fixtures/m02-invite-routing').invitecancel(tools),
        invitecommit: tools => require('./fixtures/m02-invite-routing').invitecommit(tools),
        invitehistory: tools => require('./fixtures/m02-invite-routing').invitehistory(tools),
        invitedeadline: tools => require('./fixtures/m02-invite-routing').invitedeadline(tools),
        invites: tools => require('./fixtures/m02-invite-lifecycle')(tools),
        closed: tools => require('./fixtures/m02-closed-invites')(tools),
        passkeys: tools => require('./fixtures/m02-passkey-removal')({ ...tools, session }),
        passkeysession: tools => require('./fixtures/m02-passkey-removal').passkeysession(tools),
        passkeyhistory: tools => require('./fixtures/m02-passkey-removal').passkeyhistory(tools),
        organizations: tools => require('./fixtures/m02-organization-list')(tools),
        approvals: tools => require('./fixtures/m02-approval-lifecycle')(tools),
        retries: tools => require('./fixtures/m02-retry-lifecycle')(tools),
        members: tools => require('./fixtures/m02-member-lifecycle')(tools),
        provider: tools => require('./fixtures/m02-provider-status')(tools),
        breach: tools => require('./fixtures/m02-breach-lifecycle')(tools),
        secrets: tools => require('./fixtures/m02-secret-lifecycle')(tools),
        reviews: tools => require('./fixtures/m02-review-lifecycle')(tools),
    };
    assert.ok(Object.hasOwn(workflows, scenario) && (scenario === 'revoked' || args.length === 0));
    const server = createApp().listen(0, '127.0.0.1');
    const localFetch = globalThis.fetch;
    let calls = 0;
    let blocked = 0;
    try {
        await once(server, 'listening');
        const origin = 'http://127.0.0.1:' + server.address().port;
        globalThis.fetch = async () => {
            blocked++;
            throw new Error('External fetch disabled in the local fixture.');
        };
        // PostgreSQL uses the default recovery verifier cost. The overlap
        // fixture can perform two real verifications inside one request.
        const recoveryScenario = fixture === 'postgresql' && ['cancellation', 'inflight', 'wrapconflict', 'unlockconflict', 'recoveryreadback', 'recoverycancel'].includes(scenario);
        const request = async (user, method, path, expected, body, inspectHeaders) => {
            const url = new URL(path, origin);
            assert.equal(url.origin, origin);
            assert.ok(url.pathname.startsWith('/api/'));
            const response = await localFetch(url, {
                method, headers: user.headers, body: JSON.stringify(body), redirect: 'error',
                signal: AbortSignal.timeout(recoveryScenario && path.startsWith('/api/auth/') ? 45000 : 10000),
            });
            const data = response.status === 204 ? null : await response.json();
            calls++;
            if (response.status !== expected) {
                console.error('Request', calls, method, 'expected', expected, 'received', response.status,
                    /^[A-Z0-9_]+$/.test(data?.code || '') ? data.code : '');
            }
            assert.equal(response.status, expected);
            inspectHeaders?.(response.headers);
            return data;
        };
        const result = await workflows[scenario]({ prisma, actor, request, grant: grantFixtureActions.bind(null, prisma) });
        assert.equal(blocked, 0);
        return { fixture, scenario, calls, blocked, ...result };
    } finally {
        globalThis.fetch = localFetch;
        server.closeAllConnections();
        await new Promise(resolve => server.close(resolve));
    }
}

if (require.main === module) {
    run(...process.argv.slice(2)).then(result => console.log(JSON.stringify(result))).catch(error => {
        const location = error.stack?.match(/(?:api-)?m02-[\w-]+\.js:\d+/g);
        console.error('M02 scenario failed', current, error.code || error.name, location);
        process.exitCode = 1;
    }).finally(() => prisma.$disconnect());
}

module.exports = { run };
