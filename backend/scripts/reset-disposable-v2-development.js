// Narrow one-time owner-authorized reset. Does not support arbitrary databases or populations.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { Pool } = require('pg');
const { parse } = require('dotenv');
const { postgresqlConnectionOptions } = require('../prisma/databaseUrl');
const { writeExclusiveSecretFile } = require('../lib/privateSecretFiles');
const root = path.resolve(__dirname, '../..');
const runtime = path.join(root, 'runtime');
const pg = 'C:/Program Files/PostgreSQL/16/bin';
const digest = value => createHash('sha256').update(value).digest('hex');
const identifier = name => {
    assert.match(name, /^[A-Za-z_][A-Za-z0-9_]*$/);
    return 'public."' + name + '"';
};
let stage = 'arguments';

function control(folder, args) {
    const result = spawnSync(path.join(pg, 'pg_ctl.exe'), ['-D', path.join(folder, 'restore-cluster'), ...args],
        { windowsHide: true, encoding: 'utf8', timeout: 45000 });
    assert.equal(result.status, 0, 'Isolated restoration process unavailable');
}
async function snapshot(db, tables) {
    const result = {};
    for (const name of tables) {
        const rows = (await db.query('SELECT row_to_json(t)::text AS v FROM ' + identifier(name)
            + ' t ORDER BY row_to_json(t)::text COLLATE "C"')).rows;
        const lf = createHash('sha256'), crlf = createHash('sha256');
        for (const { v } of rows) {
            const escaped = v.replaceAll('\\', '\\\\');
            lf.update(escaped + '\n'); crlf.update(escaped + '\r\n');
        }
        result[name] = { rows: rows.length, hashes: [lf.digest('hex'), crlf.digest('hex')] };
    }
    return result;
}
async function main() {
    const [folderName, mode, acceptanceName] = process.argv.slice(2);
    assert.match(folderName || '', /^verified-authorized-cleanup-\d{13}-[a-f0-9]{8}$/);
    assert.ok(['rehearse', 'apply'].includes(mode));
    const folder = path.join(runtime, folderName);
    assert.equal(fs.realpathSync(folder).toLowerCase(), folder.toLowerCase());
    const receipt = JSON.parse(fs.readFileSync(path.join(folder, 'verification.json')));
    assert.equal(receipt.restoreVerified, true);
    assert.equal(digest(fs.readFileSync(path.join(folder, 'zerokey-precutover.dump'))), receipt.checksum);
    const envBytes = fs.readFileSync(path.join(root, 'backend/.env'));
    assert.ok(envBytes.equals(fs.readFileSync(path.join(folder, '.env.precutover'))));
    const live = mode === 'apply';
    assert.equal(fs.existsSync(path.join(folder, live ? 'development-reset-live.json' : 'development-reset-rehearsal.json')), false);
    if (live) {
        assert.match(acceptanceName || '', /^v2-recovery-final-[a-f0-9]{32}$/);
        const acceptance = JSON.parse(fs.readFileSync(path.join(runtime, acceptanceName, 'browser-lifecycle-result.json')));
        assert.equal(acceptance.passed, true);
        assert.equal(acceptance.syntheticAccounts, 2);
        assert.equal(acceptance.defaultRecoveryHashing, true);
        assert.equal(acceptance.interruptedResetReconciled, true);
        assert.equal(acceptance.repeatedRecoveryAfterUpgrade, true);
        assert.equal(acceptance.finalFreshMfaLoginAndDecryption, true);
        const rehearsal = JSON.parse(fs.readFileSync(path.join(folder, 'development-reset-rehearsal.json')));
        assert.equal(rehearsal.rolledBackAndPreserved, true);
        assert.equal(rehearsal.backupChecksum, receipt.checksum);
    }
    const config = parse(envBytes);
    const target = new URL(config.DATABASE_URL);
    assert.ok(target.hostname === '127.0.0.1' && target.port === '5433' && target.pathname === '/zerokey'
        && target.username === 'zerokey_runtime');
    const restore = JSON.parse(fs.readFileSync(path.join(folder, 'rehearsal-target.json')));
    assert.ok(restore.host === '127.0.0.1' && restore.port > 1024 && restore.port !== 5433
        && restore.user === 'zk_cleanup_fixture' && restore.database === 'zk_cleanup_restore');
    const tables = Object.keys(receipt.tableDigests).sort();
    const migrationText = fs.readFileSync(path.join(root, 'database/postgresql/007_vault_root_profiles.sql'), 'utf8');
    if (live) {
        const rehearsal = JSON.parse(fs.readFileSync(path.join(folder, 'development-reset-rehearsal.json')));
        assert.equal(rehearsal.schemaMigrationChecksum, digest(migrationText));
        assert.equal(rehearsal.migration007Verified, true);
    }
    const migration = migrationText.replace(/^BEGIN;\s*/i, '').replace(/COMMIT;\s*$/i, '');
    let started = false, pool, db;
    try {
        let connection;
        if (live) {
            const access = JSON.parse(fs.readFileSync(path.join(runtime, 'phase1-postgresql-service/private-connections.json')));
            target.username = 'zerokey_migration'; target.password = encodeURIComponent(access.migration);
            connection = postgresqlConnectionOptions(target.toString());
        } else {
            control(folder, ['-l', path.join(folder, 'restore.log'), '-o', '-h 127.0.0.1 -p ' + restore.port, '-w', 'start']);
            started = true; connection = restore;
        }
        pool = new Pool({ ...connection, max: 1, connectionTimeoutMillis: 5000 });
        db = await pool.connect();
        stage = 'maintenance and snapshot identity';
        await db.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
        await db.query("SET LOCAL lock_timeout = '5s'");
        const identity = (await db.query(`SELECT current_database() AS db,current_user AS role,inet_server_port() AS port,
            ssl,version AS tls FROM pg_stat_ssl WHERE pid=pg_backend_pid()`)).rows[0];
        assert.ok(live ? identity.db === 'zerokey' && identity.role === 'zerokey_migration' && identity.port === 5433 && identity.ssl
            : identity.db === restore.database && identity.role === restore.user && identity.port === restore.port);
        assert.equal((await db.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname=current_database() AND backend_type='client backend' AND pid<>pg_backend_pid()")).rows[0].n, 0);
        await db.query('LOCK TABLE ' + tables.map(identifier).join(', ') + ' IN ACCESS EXCLUSIVE MODE');
        const before = await snapshot(db, tables);
        for (const name of tables) {
            assert.equal(before[name].rows, receipt.tableDigests[name].rows);
            assert.ok(before[name].hashes.includes(receipt.tableDigests[name].hash));
        }
        stage = 'authorized disposable population';
        const users = (await db.query('SELECT id FROM public."User"')).rows;
        assert.equal(users.length, 1);
        assert.ok(digest(users[0].id).startsWith('021ac1462177'));
        const owner = users[0].id;
        const orgs = (await db.query('SELECT id,"createdByUserId" FROM public."Organization"')).rows;
        assert.equal(orgs.length, 1); assert.equal(orgs[0].createdByUserId, owner);
        assert.equal(before.VaultPassword.rows, 54);
        assert.equal(before.VaultItemKeyEnvelope.rows, 54);
        assert.equal(before.UserKdfMaterial.rows, 1);
        assert.equal(before.UserTwoFactor.rows, 1);
        assert.equal((await db.query(`SELECT count(*)::int AS n FROM information_schema.columns
            WHERE table_schema='public' AND table_name='UserKdfMaterial' AND column_name IN ('rootGeneration','masterWrapProfile','recoveryWrapProfile')`)).rows[0].n, 0);
        const edges = (await db.query(`SELECT child.relname AS child,parent.relname AS parent FROM pg_constraint f
            JOIN pg_class child ON child.oid=f.conrelid JOIN pg_class parent ON parent.oid=f.confrelid
            WHERE f.contype='f' AND f.connamespace='public'::regnamespace`)).rows;
        const dependent = new Set(['User', 'Organization']);
        for (let changed = true; changed;) {
            changed = false;
            for (const edge of edges) if (dependent.has(edge.parent) && !dependent.has(edge.child)) {
                dependent.add(edge.child); changed = true;
            }
        }
        stage = 'transactional development reset';
        for (const table of ['OrganizationItemVersion', 'OrganizationItem', 'OrganizationInvite', 'OrganizationVault']) {
            await db.query('DELETE FROM ' + identifier(table) + ' WHERE "organizationId"=$1', [orgs[0].id]);
        }
        assert.equal((await db.query('DELETE FROM public."Organization" WHERE id=$1 AND "createdByUserId"=$2', [orgs[0].id, owner])).rowCount, 1);
        assert.equal((await db.query('DELETE FROM public."User" WHERE id=$1', [owner])).rowCount, 1);
        await db.query('SET CONSTRAINTS ALL IMMEDIATE');
        const after = await snapshot(db, tables);
        const removed = {};
        for (const name of tables) {
            if (!dependent.has(name)) assert.deepEqual(after[name], before[name]);
            else {
                assert.equal(after[name].rows, 0, 'Unexplained dependent rows remain');
                if (before[name].rows) removed[name] = before[name].rows;
            }
        }
        assert.equal(after.AccountIdentityRegistry.rows, 1);
        assert.deepEqual(after.auth_attempts, before.auth_attempts);
        stage = 'additive migration 007';
        await db.query(migration);
        assert.equal((await db.query(`SELECT count(*)::int AS n FROM information_schema.columns
            WHERE table_schema='public' AND table_name='UserKdfMaterial' AND column_name IN ('rootGeneration','masterWrapProfile','recoveryWrapProfile')`)).rows[0].n, 3);
        assert.equal((await db.query("SELECT count(*)::int AS n FROM pg_constraint WHERE connamespace='public'::regnamespace AND NOT convalidated")).rows[0].n, 0);
        const result = { historicalMasterFailure: live ? 'unresolved-superseded-by-authorized-development-reset' : 'unresolved-reset-rehearsed-only',
            backupChecksum: receipt.checksum, schemaMigrationChecksum: digest(migrationText), removed,
            registryAndCooldownsPreserved: true, migration007Verified: true, identity,
            committed: live, rolledBackAndPreserved: !live };
        await db.query(live ? 'COMMIT' : 'ROLLBACK');
        if (!live) assert.deepEqual(await snapshot(db, tables), before);
        writeExclusiveSecretFile(folder, live ? 'development-reset-live.json' : 'development-reset-rehearsal.json', JSON.stringify(result, null, 2));
        console.log(JSON.stringify(result));
    } finally {
        if (db) { await db.query('ROLLBACK').catch(() => {}); db.release(); }
        if (pool) await pool.end();
        if (started) control(folder, ['-m', 'fast', '-w', 'stop']);
    }
}
main().catch(error => {
    const code = /^(?:ERR_ASSERTION|[A-Z0-9_]{5})$/.test(error.code || '') ? error.code : null;
    console.error(JSON.stringify({ resetStoppedAt: stage, code }));
    process.exitCode = 1;
});
