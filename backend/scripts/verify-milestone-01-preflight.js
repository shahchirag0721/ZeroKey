const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { Pool } = require('pg');
const { parse } = require('dotenv');
const { resolveDatabase, postgresqlConnectionOptions } = require('../prisma/databaseUrl');
const { writeExclusiveSecretFile } = require('../lib/privateSecretFiles');

const workspace = path.resolve(__dirname, '../..');
const runtime = path.join(workspace, 'runtime');
const pgBin = 'C:/Program Files/PostgreSQL/16/bin';
const plainEnvironment = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('PG')));
let stage = 'input';

function run(tool, args, env = plainEnvironment) {
    const result = spawnSync(path.join(pgBin, tool + '.exe'), args, {
        env, encoding: 'utf8', windowsHide: true, timeout: 90_000, maxBuffer: 12 * 1024 * 1024,
    });
    if (result.status !== 0) throw new Error('Native PostgreSQL operation failed.');
    return result.stdout;
}

function pgEnv({ host, port, user, password, rootCert }) {
    return { ...plainEnvironment, PGHOST: host, PGPORT: String(port), PGUSER: user, PGPASSWORD: password,
        PGSSLMODE: rootCert ? 'verify-full' : 'disable', ...(rootCert ? { PGSSLROOTCERT: rootCert } : {}),
        PGCONNECT_TIMEOUT: '6', PGOPTIONS: '-c default_transaction_read_only=on' };
}

function schemaDigest(database, env) {
    const sql = run('pg_dump', ['--schema-only', '--no-owner', '--no-privileges', '-d', database], env);
    return createHash('sha256').update(sql.split(/\r?\n/).filter(line => !/^\\(?:un)?restrict /.test(line)).join('\n')).digest('hex');
}

async function inspectSnapshot(client) {
    const { rows: [identity] } = await client.query(`SELECT current_database() AS db,current_user AS role,
        inet_server_port() AS port, inet_server_addr() AS host, ssl, version AS tls,
        current_setting('transaction_read_only') AS ro FROM pg_stat_ssl WHERE pid=pg_backend_pid()`);
    const { rows: [counts] } = await client.query(`SELECT
        (SELECT count(*)::int FROM public."User") AS accounts,
        (SELECT count(*)::int FROM public."Organization") AS organizations,
        (SELECT count(*)::int FROM public."VaultPassword") AS items,
        (SELECT count(*)::int FROM public."VaultItemKeyEnvelope") AS item_envelopes,
        (SELECT count(*)::int FROM public."UserTwoFactor" WHERE "isEnabled") AS totp_enabled,
        (SELECT count(*)::int FROM public."UserKdfMaterial") AS profiles,
        (SELECT count(*)::int FROM public."UserKeyEnvelope") AS root_envelopes,
        (SELECT count(*)::int FROM public."ActivityEvent" WHERE action = 'argon_profile_upgraded') AS upgrade_events,
        (SELECT count(*)::int FROM information_schema.columns
         WHERE table_schema='public' AND table_name='UserKdfMaterial'
         AND column_name IN ('rootGeneration','masterWrapProfile','recoveryWrapProfile')) AS v2_columns`);
    const { rows } = await client.query(`SELECT m."kdfAlgorithm",m."kdfSalt",m."argon2MemoryKib",m."argon2Iterations",m."argon2Parallelism",
        m."vaultKeyWrappedByMaster",m."masterWrapNonce",m."vaultKeyWrappedByRecovery",m."recoveryWrapNonce",m."keyVersion",
        k."wrapVersion", k."argonProfileVersion",
        m."vaultKeyWrappedByMaster" = k."wrappedRootKeyByUnlock" AND m."masterWrapNonce" = k."unlockWrapNonce"
        AND m."vaultKeyWrappedByRecovery" = k."wrappedRootKeyByRecovery" AND m."recoveryWrapNonce" = k."recoveryWrapNonce" AS mirrors
        FROM public."UserKdfMaterial" m JOIN public."UserKeyEnvelope" k USING ("userId")`);
    assert.equal(identity.ro, 'on');
    assert.equal(counts.v2_columns, 0);
    assert.equal(counts.items, counts.item_envelopes);
    assert.equal(counts.accounts, 1);
    assert.equal(counts.profiles, 1);
    assert.equal(counts.root_envelopes, 1);
    assert.equal(rows.length, 1);
    const { mirrors, wrapVersion, argonProfileVersion, ...profile } = rows[0];
    assert.equal(mirrors, true);
    return { identity, counts, profile, wrapVersion, argonProfileVersion };
}

async function inspect(pool) {
    const client = await pool.connect();
    try {
        await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
        return await inspectSnapshot(client);
    } finally {
        await client.query('ROLLBACK').catch(() => {});
        client.release();
    }
}

function writeOrConfirm(folder, name, content) {
    const filename = path.join(folder, name);
    if (!fs.existsSync(filename)) {
        writeExclusiveSecretFile(folder, name, content);
        return;
    }
    assert.equal(fs.realpathSync(filename).toLowerCase(), filename.toLowerCase());
    assert.ok(fs.readFileSync(filename).equals(Buffer.from(content)));
}

async function main() {
    const name = process.argv[2];
    assert.match(name ?? '', /^verified-authorized-cleanup-\d{13}-[a-f0-9]{8}$/);
    const folder = path.join(runtime, name);
    assert.equal(fs.realpathSync(folder).toLowerCase(), folder.toLowerCase());
    const receipt = JSON.parse(fs.readFileSync(path.join(folder, 'verification.json'), 'utf8'));
    assert.equal(receipt.restoreVerified, true);
    const env = fs.readFileSync(path.join(workspace, 'backend', '.env'));
    assert.ok(env.equals(fs.readFileSync(path.join(folder, '.env.precutover'))));
    const config = parse(env);
    const liveUrl = new URL(resolveDatabase(config.DATABASE_URL, 'production').url);
    assert.ok(liveUrl.hostname === '127.0.0.1' && liveUrl.port === '5433'
        && liveUrl.pathname === '/zerokey' && liveUrl.username === 'zerokey_runtime');
    const rootCert = liveUrl.searchParams.get('sslrootcert');
    assert.ok(rootCert && fs.existsSync(rootCert));
    const migration = JSON.parse(fs.readFileSync(path.join(runtime, 'phase1-postgresql-service/private-connections.json'), 'utf8'));
    const restore = JSON.parse(fs.readFileSync(path.join(folder, 'rehearsal-target.json'), 'utf8'));
    assert.ok(restore.host === '127.0.0.1' && Number.isInteger(restore.port) && restore.port > 1024
        && restore.port !== 5433 && restore.user === 'zk_cleanup_fixture' && restore.database === 'zk_cleanup_restore');
    const dump = fs.readFileSync(path.join(folder, 'zerokey-precutover.dump'));
    assert.equal(createHash('sha256').update(dump).digest('hex'), receipt.checksum);
    const dependencyNames = ['JWT_SECRET', 'AUTH_VERIFIER_PEPPER', 'EMAIL_ENCRYPTION_KEY', 'EMAIL_LOOKUP_PEPPER',
        'AUTH_ATTEMPT_HASH_KEY', 'HUMAN_CODE_PEPPER', 'DATA_AT_REST_KEY', 'TWO_FACTOR_ENCRYPTION_KEY'];
    assert.ok(dependencyNames.every(key => config[key]?.trim()));
    const migrationEnv = pgEnv({ host: '127.0.0.1', port: 5433, user: 'zerokey_migration', password: migration.migration, rootCert });
    const restoreEnv = pgEnv(restore);
    const data = path.join(folder, 'restore-cluster');
    assert.equal(fs.realpathSync(data).toLowerCase(), data.toLowerCase());
    const livePool = new Pool({ ...postgresqlConnectionOptions(liveUrl.toString()), max: 1, connectionTimeoutMillis: 5000,
        options: '-c default_transaction_read_only=on' });
    const restorePool = new Pool({ ...restore, max: 1, connectionTimeoutMillis: 5000,
        options: '-c default_transaction_read_only=on' });
    let started = false;
    try {
        stage = 'live runtime baseline';
        const before = await inspect(livePool);
        assert.ok(before.identity.db === 'zerokey' && before.identity.role === 'zerokey_runtime'
            && before.identity.host === '127.0.0.1' && before.identity.port === 5433
            && before.identity.ssl && before.identity.tls === 'TLSv1.3');

        stage = 'restore identity';
        run('pg_ctl', ['-D', data, '-l', path.join(folder, 'restore.log'),
            '-o', '-h 127.0.0.1 -p ' + restore.port, '-w', 'start']);
        started = true;
        assert.equal((await restorePool.query("SELECT current_setting('data_directory') AS dir")).rows[0].dir
            .replaceAll('\\', '/').toLowerCase(), data.replaceAll('\\', '/').toLowerCase());
        const after = await inspect(restorePool);
        assert.ok(after.identity.db === restore.database && after.identity.role === restore.user
            && after.identity.port === restore.port && after.identity.host === restore.host);
        stage = 'profile and schema comparison';
        assert.deepEqual(after.counts, before.counts);
        assert.equal(after.wrapVersion, before.wrapVersion);
        assert.deepEqual(after.profile, before.profile);
        assert.equal(schemaDigest(before.identity.db, migrationEnv), schemaDigest(after.identity.db, restoreEnv));

        stage = 'protected recovery snapshot';
        writeOrConfirm(folder, 'owner-recovery-profile.json', JSON.stringify(after.profile) + '\n');
        const result = { baseline: before.counts, tls: before.identity.tls, wrapVersion: before.wrapVersion,
            keyVersion: before.profile.keyVersion, argonProfileVersion: before.argonProfileVersion,
            rootMirrorsMatch: true, sameSchema: true, runtimeReadOnly: true, restoreProfileMatched: true,
            restoration: { tables: receipt.tables, rows: receipt.rows, foreignKeys: receipt.foreignKeys,
                allTableDigestsMatched: true, backupChecksumVerified: true, runtimeSecretsInProtectedEscrow: true,
                tlsTrustFilePresent: true, dependencyNames } };
        writeOrConfirm(folder, 'milestone-01-preflight.json', JSON.stringify(result, null, 2) + '\n');
        console.log(JSON.stringify(result));
    } finally {
        await restorePool.end();
        await livePool.end();
        if (started) run('pg_ctl', ['-D', data, '-m', 'fast', '-w', 'stop']);
    }
}

main().catch(error => {
    const code = /^[A-Z0-9_]{3,25}$/.test(error.code || '') ? ' [' + error.code + ']' : '';
    console.error('Milestone preflight stopped at ' + stage + code + '.');
    process.exitCode = 1;
});
