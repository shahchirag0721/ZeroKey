const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { assertDisposableSqliteTarget } = require('../../lib/disposableTestDatabase');

// A PostgreSQL URL or flag alone must never authorize fixture writes or grants.
const attested = new WeakMap();

async function assertScenarioTarget(prisma) {
    const target = attested.get(prisma);
    if (!target) {
        assertDisposableSqliteTarget();
        assert.ok(prisma && prisma === require('../../prisma/client'), 'Use the fixture Prisma client.');
        // A valid proof in the environment cannot authorize a cached client on a different database.
        const { resolveDatabase } = require('../../prisma/databaseUrl');
        const filename = resolveDatabase(process.env.DATABASE_URL, 'test').url.slice(5);
        const rows = await prisma.$queryRaw`SELECT file FROM pragma_database_list WHERE name = 'main'`;
        assert.ok(rows.length === 1 && fs.realpathSync(rows[0].file) === fs.realpathSync(filename),
            'The connected SQLite file differs from the attested target.');
        return 'sqlite';
    }
    assert.ok(process.env.NODE_ENV === 'test' && process.env.DATABASE_URL === target.url);
    assert.equal(process.cwd(), target.scratch);
    return 'postgresql';
}

async function withPostgresTarget(prisma, data, port, operation) {
    assert.equal(process.env.NODE_ENV, 'test');
    assert.equal(process.env.ADMIN_STEP_UP_MODE, 'enforce');
    assert.ok(Number.isInteger(port) && port > 0 && port <= 65535);
    const scratch = process.cwd();
    assert.equal(path.dirname(scratch), fs.realpathSync(path.resolve(__dirname, '../../../runtime')));
    assert.match(path.basename(scratch), /^m02-pg-api-[a-zA-Z0-9-]+$/);
    assert.equal(fs.realpathSync(data), path.join(scratch, 'postgres'));
    const url = process.env.DATABASE_URL;
    assert.ok(/^postgresql:\/\/zk_fixture:[A-Za-z0-9_-]{48}@127\.0\.0\.1:\d+\/rotate_fixture$/.test(url));
    assert.equal(Number(new URL(url).port), port);
    assert.ok(!attested.has(prisma) && prisma === require('../../prisma/client'));
    const [target] = await prisma.$queryRaw`SELECT current_database() AS db, current_user AS role,
        inet_server_port() AS port, host(inet_server_addr()) AS host, current_setting('data_directory') AS dir,
        current_setting('listen_addresses') AS interfaces, current_setting('unix_socket_directories') AS sockets`;
    assert.equal(target.db, 'rotate_fixture');
    assert.equal(target.role, 'zk_fixture');
    assert.equal(target.port, port);
    assert.equal(target.host, '127.0.0.1');
    assert.equal(target.interfaces, '127.0.0.1');
    assert.equal(target.sockets, '');
    assert.equal(fs.realpathSync(target.dir), fs.realpathSync(data));
    assert.equal(await prisma.user.count(), 0);
    attested.set(prisma, { url, scratch });
    try {
        return await operation();
    } finally {
        attested.delete(prisma);
    }
}

module.exports = { assertScenarioTarget, withPostgresTarget };
