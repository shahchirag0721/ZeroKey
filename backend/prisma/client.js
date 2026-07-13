const { PrismaBetterSqlite3 } = require('@prisma/adapter-better-sqlite3');
const { PrismaClient } = require('./generated-client');

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
    throw new Error('DATABASE_URL is required');
}

const adapter = new PrismaBetterSqlite3({ url: databaseUrl, timeout: 20_000 });
const prisma = new PrismaClient({ adapter });

if (String(process.env.PRISMA_LOG_CONNECTIONS || '').trim() === '1') {
    console.log(`[prisma] Connected with adapter at ${databaseUrl}`);
}

module.exports = prisma;
