const assert = require('node:assert/strict');
const { requireOrganizationSession } = require('../middleware/organizationSession');

async function main() {
    const membership = { id: 'member-1', organizationId: 'org-1', status: 'active' };
    const rows = new Map();
    const prisma = {
        organizationMember: {
            async findFirst({ where }) {
                assert.equal(where.userId, 'user-1');
                return where.organizationId === membership.organizationId ? membership : null;
            },
        },
        organizationSession: {
            async findUnique({ where }) {
                return rows.get(where.id) || null;
            },
            async upsert({ where, create, update }) {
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
    console.log('Organization session scope checks passed.');
}

main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
