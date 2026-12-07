const assert = require('node:assert/strict');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const test = require('node:test');
const { pathToFileURL } = require('node:url');
const { normalizeSqliteDatabaseUrl, resolveDatabase, postgresqlConnectionOptions } = require('../prisma/databaseUrl');
const { isSqliteDatabaseUrl } = require('../lib/productionSecurityConfig');

const backendDir = path.resolve(__dirname, '..');
const repositoryDir = path.resolve(backendDir, '..');

test('relative URLs select the same database from the backend and repository root', () => {
    const resolverPath = require.resolve('../prisma/databaseUrl');
    const fixturePath = path.join(repositoryDir, 'database', 'fixture.db');
    const canonicalUrl = `file:${fixturePath.split(path.sep).join('/')}`;
    const script = 'const { normalizeSqliteDatabaseUrl } = require(process.argv[1]);'
        + 'process.stdout.write(normalizeSqliteDatabaseUrl("file:../database/fixture.db"));';

    for (const cwd of [repositoryDir, backendDir]) {
        const actual = execFileSync(process.execPath, ['-e', script, resolverPath], { cwd, encoding: 'utf8' });
        assert.equal(actual, canonicalUrl);
    }
});

test('absolute file URLs and native paths resolve identically', () => {
    const fixturePath = path.join(repositoryDir, 'database', 'fixture with spaces.db');
    const canonicalUrl = `file:${fixturePath.split(path.sep).join('/')}`;
    assert.equal(normalizeSqliteDatabaseUrl(pathToFileURL(fixturePath).href), canonicalUrl);
    assert.equal(normalizeSqliteDatabaseUrl(fixturePath), canonicalUrl);
    assert.equal(normalizeSqliteDatabaseUrl('sqlite::memory:'), 'file::memory:');
    assert.throws(() => normalizeSqliteDatabaseUrl('postgresql://example.invalid/fixture'), /must target SQLite/);
});

test('PostgreSQL uses certificate verification outside local development', () => {
    const staging = resolveDatabase('postgres://user@db.example.test/zerokey', 'test');
    assert.equal(staging.provider, 'postgresql');
    assert.equal(isSqliteDatabaseUrl('postgresql://db.example.test/zerokey.db?sslmode=verify-full'), false);
    assert.equal(new URL(staging.url).searchParams.get('sslmode'), 'verify-full');
    const development = resolveDatabase('postgresql://localhost:5432/zerokey', 'test');
    assert.equal(new URL(development.url).searchParams.get('sslmode'), 'disable');
    const production = resolveDatabase('postgresql://127.0.0.1:5432/zerokey', 'production');
    assert.equal(new URL(production.url).searchParams.get('sslmode'), 'verify-full');
    assert.throws(() => resolveDatabase('postgresql://db.example.test/zerokey?sslmode=require', 'production'), /verify-full/);
    assert.throws(() => resolveDatabase('postgresql://127.0.0.1/zerokey?sslmode=disable', ' Production '), /verify-full/);
    assert.throws(() => resolveDatabase('postgresql://localhost/zerokey?host=remote.example.test', 'test'), /must name a host/);
    assert.throws(() => resolveDatabase('postgresql://db.example.test/?password=synthetic', 'production'), /must name a host/);
    assert.throws(() => resolveDatabase('postgresql://db.example.test/zerokey?connectionString=synthetic', 'production'), /must name a host/);
});

test('PostgreSQL TLS always validates the configured certificate identity', () => {
    const certificate = { subjectaltname: 'DNS:localhost', subject: { CN: 'localhost' } };
    const configuredFor = host => {
        const database = resolveDatabase(`postgresql://${host}:5432/zerokey`, 'production');
        return postgresqlConnectionOptions(database.url).ssl;
    };
    const dnsTls = configuredFor('localhost');
    const ipTls = configuredFor('127.0.0.1');

    assert.equal(dnsTls.rejectUnauthorized, true);
    assert.equal(dnsTls.checkServerIdentity('unexpected.test', certificate), undefined);
    assert.equal(ipTls.checkServerIdentity('localhost', certificate)?.code, 'ERR_TLS_CERT_ALTNAME_INVALID');
    assert.equal(ipTls.checkServerIdentity('localhost', { subjectaltname: 'IP Address:127.0.0.1' }), undefined);
    const local = resolveDatabase('postgresql://localhost:5432/zerokey', 'test');
    assert.equal(postgresqlConnectionOptions(local.url).ssl, false);
});
