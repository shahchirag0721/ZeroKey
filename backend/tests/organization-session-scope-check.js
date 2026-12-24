const assert = require('node:assert/strict');
const { requireOrganizationSession } = require('../middleware/organizationSession');

async function main() {
    const membership = { id: 'member-1', organizationId: 'org-1', status: 'active' };
    const rows = new Map();
    let locked = false;
    let membershipProtected = false;
    let devicePresent = false;
    let transactions = 0;
    const prisma = {
        async $transaction(work) {
            transactions++;
            locked = false;
            membershipProtected = false;
            return work(prisma);
        },
        async $executeRaw(_sql, id) {
            assert.equal(id, 'user-1');
            locked = true;
            membershipProtected = true;
            return 1;
        },
        async $queryRaw(sql, id) {
            if (id === membership.organizationId) {
                assert.ok(locked);
                assert.match(sql.join('?'), /FROM "Organization" WHERE id = \? FOR SHARE$/);
                membershipProtected = true;
                return [{ id }];
            }
            assert.equal(id, 'user-1');
            locked = true;
            return [{ id }];
        },
        userSession: {
            async findFirst({ where }) {
                assert.ok(locked);
                assert.equal(where.id, 'session-1');
                assert.equal(where.userId, 'user-1');
                assert.equal(where.deviceId, 'device-1');
                assert.equal(where.revokedAt, null);
                assert.ok(where.expiresAt.gt instanceof Date);
                return { id: where.id };
            },
        },
        userDevice: {
            async findFirst({ where }) {
                assert.deepEqual(where, { id: 'device-1', userId: 'user-1' });
                return devicePresent ? { id: where.id } : null;
            },
        },
        organizationMember: {
            async findFirst({ where }) {
                assert.equal(where.userId, 'user-1');
                if (where.id) assert.ok(membershipProtected);
                return where.organizationId === membership.organizationId ? membership : null;
            },
        },
        organizationSession: {
            async findUnique({ where }) {
                return rows.get(where.id) || null;
            },
            async upsert({ where, create, update }) {
                assert.ok(membershipProtected);
                assert.deepEqual(update, {});
                if (!rows.has(where.id)) rows.set(where.id, create);
                return rows.get(where.id);
            },
        },
    };
    const auth = async (req, _res, next) => {
        req.user = { user: { id: 'user-1' }, sessionId: 'session-1', sessionDeviceId: 'device-1' };
        return next();
    };
    const guard = requireOrganizationSession(auth, prisma);
    const run = async (params) => {
        let result;
        const req = { params };
        const res = {
            status(status) {
                result = status;
                return this;
            },
            json() {},
        };
        await guard(req, res, () => { result = 200; });
        return { result, req };
    };

    assert.equal((await run({})).result, 200);
    assert.equal(rows.size, 0);
    assert.equal((await run({ orgId: 'org-2' })).result, 404);
    assert.equal(rows.size, 0);
    assert.equal((await run({ orgId: 'org-1' })).result, 401);
    assert.equal(rows.size, 0);
    devicePresent = true;
    const active = await run({ orgId: 'org-1' });
    assert.equal(active.result, 200);
    assert.equal(active.req.organizationMembership, membership);
    const session = rows.get('org-1:member-1:session-1');
    assert.equal(session.status, 'active');
    assert.equal(session.organizationId, 'org-1');
    assert.equal(session.organizationMemberId, 'member-1');
    session.status = 'revoked';
    assert.equal((await run({ orgId: 'org-1' })).result, 403);
    assert.equal(session.status, 'revoked');
    assert.equal(transactions, 2);
    console.log('Organization session scope checks passed.');
}

main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
