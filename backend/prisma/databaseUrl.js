const path = require('node:path');
const { checkServerIdentity } = require('node:tls');
const { parse } = require('pg-connection-string');
const { fileURLToPath } = require('node:url');

const BACKEND_DIRECTORY = path.resolve(__dirname, '..');

function normalizeSqliteDatabaseUrl(value) {
    const databaseUrl = String(value || '').trim();
    if (!databaseUrl) throw new Error('DATABASE_URL is required');

    let databasePath;
    if (databaseUrl.startsWith('file://')) {
        databasePath = fileURLToPath(databaseUrl);
    } else if (databaseUrl.startsWith('file:') || databaseUrl.startsWith('sqlite:')) {
        databasePath = databaseUrl.slice(databaseUrl.indexOf(':') + 1);
    } else if (!path.isAbsolute(databaseUrl) && /^[a-z][a-z0-9+.-]+:/i.test(databaseUrl)) {
        throw new Error('DATABASE_URL must target SQLite for the SQLite client');
    } else {
        databasePath = databaseUrl;
    }

    if (!databasePath) throw new Error('DATABASE_URL must name a SQLite database');
    if (databasePath === ':memory:') return 'file::memory:';

    const absolutePath = path.resolve(BACKEND_DIRECTORY, databasePath);
    return `file:${absolutePath.split(path.sep).join('/')}`;
}

function isPostgresqlUrl(value) {
    return /^postgres(?:ql)?:\/\//i.test(String(value || '').trim());
}

function resolveDatabase(value, nodeEnv = process.env.NODE_ENV) {
    if (!isPostgresqlUrl(value)) {
        return { provider: 'sqlite', url: normalizeSqliteDatabaseUrl(value) };
    }
    let parsed;
    try {
        parsed = new URL(String(value).trim());
    } catch {
        throw new Error('DATABASE_URL is not a valid PostgreSQL connection URL.');
    }
    if (!parsed.hostname || parsed.hostname.includes('%') || parsed.pathname.length < 2 || parsed.hash || parsed.searchParams.has('host')
        || parsed.searchParams.has('port') || parsed.searchParams.has('connectionString') || parsed.searchParams.has('ssl') || parsed.searchParams.has('uselibpqcompat')
        || (parsed.searchParams.has('schema') && parsed.searchParams.get('schema') !== 'public')) {
        throw new Error('PostgreSQL DATABASE_URL must name a host and database using the public schema.');
    }
    const production = String(nodeEnv || '').trim().toLowerCase() === 'production';
    const localDevelopment = !production && ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname);
    const mode = parsed.searchParams.get('sslmode') || (localDevelopment ? 'disable' : 'verify-full');
    if (mode !== 'verify-full' && !(localDevelopment && mode === 'disable')) {
        throw new Error('PostgreSQL requires sslmode=verify-full outside local development.');
    }
    parsed.searchParams.set('sslmode', mode);
    return { provider: 'postgresql', url: parsed.toString() };
}

function postgresqlConnectionOptions(connectionUrl) {
    const { connectionString: _ignored, ...config } = parse(connectionUrl);
    if (!config.ssl) return config;

    const host = config.host;
    return {
        ...config,
        ssl: {
            ...config.ssl,
            rejectUnauthorized: true,
            // Check the configured host even when the driver omits SNI for an IP address.
            checkServerIdentity: (_, certificate) => checkServerIdentity(host, certificate),
        },
    };
}

module.exports = { normalizeSqliteDatabaseUrl, isPostgresqlUrl, resolveDatabase, postgresqlConnectionOptions };
