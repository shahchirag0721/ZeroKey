const { isPostgresqlUrl } = require('./databaseUrl');

function usesPostgresql() {
    return isPostgresqlUrl(process.env.DATABASE_URL);
}

// SQL fragments at these call sites are static. Runtime input only goes into values.
function bindStoreSql(statement, values) {
    const parts = statement.split('?');
    if (parts.length !== values.length + 1) {
        throw new Error('Store SQL parameter count mismatch.');
    }
    Object.defineProperty(parts, 'raw', { value: parts });
    return parts;
}

function queryStore(tx, statement, ...values) {
    return tx.$queryRaw(bindStoreSql(statement, values), ...values);
}

function executeStore(tx, statement, ...values) {
    return tx.$executeRaw(bindStoreSql(statement, values), ...values);
}

// Multiple reads in one response must agree even if another tab commits
// between statements. PostgreSQL's default READ COMMITTED cannot guarantee that.
function readSnapshot(prisma, read) {
    return prisma.$transaction(read, {
        isolationLevel: usesPostgresql() ? 'RepeatableRead' : 'Serializable',
    });
}

function memberIdMatchesJson(column) {
    if (usesPostgresql()) {
        return `EXISTS (SELECT 1 FROM json_array_elements(
            CASE WHEN ${column} IS JSON ARRAY THEN ${column}::json ELSE '[]'::json END
        ) AS member(entry) WHERE json_typeof(entry) = 'string' AND entry #>> '{}' = ?)`;
    }
    return `EXISTS (SELECT 1 FROM json_each(
        CASE WHEN json_valid(${column}) THEN
            CASE WHEN json_type(${column}) = 'array' THEN ${column} ELSE '[]' END
        ELSE '[]' END
    ) WHERE type = 'text' AND value = ?)`;
}

module.exports = { usesPostgresql, queryStore, executeStore, readSnapshot, memberIdMatchesJson };
