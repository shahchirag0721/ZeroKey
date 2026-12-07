const { resolveDatabase, postgresqlConnectionOptions } = require('./databaseUrl');
const { production } = require('../lib/secretSecurity');

const database = resolveDatabase(process.env.DATABASE_URL, production() ? 'production' : process.env.NODE_ENV);

function createClient() {
    if (database.provider === 'postgresql') {
        const { PrismaPg } = require('@prisma/adapter-pg');
        let PrismaClient;
        try {
            ({ PrismaClient } = require('./generated-postgresql-client'));
        } catch (error) {
            if (error.code !== 'MODULE_NOT_FOUND' || !error.message.startsWith("Cannot find module './generated-postgresql-client'")) throw error;
            throw new Error('Generate the PostgreSQL client with npm run prisma:generate:postgresql.');
        }
        return new PrismaClient({
            adapter: new PrismaPg({
                ...postgresqlConnectionOptions(database.url),
                connectionTimeoutMillis: 5000,
            }, { schema: 'public' }),
        });
    }
    const { PrismaBetterSqlite3 } = require('@prisma/adapter-better-sqlite3');
    let PrismaClient;
    try {
        ({ PrismaClient } = require('./generated-client'));
    } catch (error) {
        if (error.code !== 'MODULE_NOT_FOUND' || !error.message.startsWith("Cannot find module './generated-client'")) throw error;
        throw new Error('Generate the SQLite client with npm run prisma:generate.');
    }
    return new PrismaClient({
        adapter: new PrismaBetterSqlite3({ url: database.url, timeout: 20_000 }),
    });
}

const prisma = createClient();
if (String(process.env.PRISMA_LOG_CONNECTIONS || '').trim() === '1') {
    console.log(`[prisma] Configured ${database.provider} adapter`);
}

module.exports = prisma;
