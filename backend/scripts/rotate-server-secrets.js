const { parseArgs } = require('node:util');
const { verifyProtectedBackup } = require('../lib/protectedDatabaseBackup');
const { resolveDatabase } = require('../prisma/databaseUrl');
const { rotateServerSecrets, SERVER_ENCRYPTION_KEYS } = require('../lib/secretRotation');
const { isStrongGeneratedSecret, production, readLegacySecretValues, secretValue } = require('../lib/secretSecurity');
const { authVerifierTransitionStatus, classifyAuthVerifier } = require('../lib/secretHash');

function safeFailure(message) {
    throw Object.assign(new Error(message), { safeRotationFailure: true });
}

async function main() {
    const { values } = parseArgs({ options: {
        apply: { type: 'boolean' },
        stage: { type: 'string', default: 'all' },
        'check-verifier-retirement': { type: 'boolean' },
        'confirm-offline-and-backup-restore': { type: 'boolean' },
        'expected-host': { type: 'string' },
        'expected-port': { type: 'string' },
        'expected-database': { type: 'string' },
        backup: { type: 'string' },
        'backup-sha256': { type: 'string' },
        'pg-restore': { type: 'string' },
    } });
    if (!process.env.DATABASE_URL) safeFailure('Inject the PostgreSQL connection into the command environment.');
    const database = resolveDatabase(process.env.DATABASE_URL, production() ? 'production' : process.env.NODE_ENV);
    if (database.provider !== 'postgresql') safeFailure('Server rotation requires PostgreSQL.');
    const destination = new URL(database.url);
    if (!values['expected-database'] || decodeURIComponent(destination.pathname.slice(1)) !== values['expected-database']
        || destination.hostname !== values['expected-host'] || (destination.port || '5432') !== values['expected-port']) {
        safeFailure('The approved database name, host and port must match the configured connection.');
    }
    if (values['check-verifier-retirement']) {
        if (values.apply) safeFailure('Verifier retirement inspection is read-only.');
        await reportVerifierRetirement(values['expected-database']);
        return;
    }

    if (!['all', 'independent', 'identity'].includes(values.stage)) safeFailure('Unknown rotation stage.');
    const includeSessions = values.stage !== 'identity';
    const includeIdentity = values.stage !== 'independent';
    const nextNames = values.stage === 'all'
        ? [...SERVER_ENCRYPTION_KEYS, 'AUTH_VERIFIER_PEPPER', 'JWT_SECRET']
        : includeSessions ? ['DATA_AT_REST_KEY', 'TWO_FACTOR_ENCRYPTION_KEY', 'JWT_SECRET']
            : ['EMAIL_ENCRYPTION_KEY', 'AUTH_VERIFIER_PEPPER'];
    const adoptThrottle = includeSessions && !secretValue('AUTH_ATTEMPT_HASH_KEY');
    const adoptHumanCode = includeSessions && !secretValue('HUMAN_CODE_PEPPER');
    if (values.apply && adoptThrottle) nextNames.push('AUTH_ATTEMPT_HASH_KEY');
    if (values.apply && adoptHumanCode) nextNames.push('HUMAN_CODE_PEPPER');
    const next = Object.fromEntries(nextNames.map(name => [name, secretValue('ROTATION_NEXT_' + name)]));
    if (nextNames.some(name => !isStrongGeneratedSecret(next[name])) || new Set(Object.values(next)).size !== nextNames.length) {
        safeFailure('Inject fresh distinct replacement credentials through the protected environment.');
    }
    const forbidden = new Set([
        ...Object.entries(process.env).filter(([name]) => !name.startsWith('ROTATION_NEXT_')
            && /(?:SECRET|PEPPER|KEY|PASSWORD|TOKEN)/.test(name)).map(([, value]) => String(value || '').trim()),
        ...nextNames.flatMap(name => readLegacySecretValues(name)),
    ]);
    if (Object.values(next).some(value => forbidden.has(value))) safeFailure('A proposed credential matches an active or legacy value.');
    const currentVersion = secretValue('AUTH_VERIFIER_PEPPER_VERSION');
    const nextVersion = secretValue('ROTATION_NEXT_AUTH_VERIFIER_PEPPER_VERSION');
    const emailGeneration = secretValue('ROTATION_NEXT_EMAIL_ENCRYPTION_KEY_VERSION');
    if (includeIdentity && (nextVersion === currentVersion || nextVersion === secretValue('AUTH_VERIFIER_PEPPER_PREVIOUS_VERSION'))) {
        safeFailure('The proposed verifier label must be a new generation.');
    }
    if (values.stage === 'identity' && values.apply && !emailGeneration) safeFailure('Set the next email encryption key generation before applying.');

    if (values.apply && includeSessions) {
        const throttleKey = adoptThrottle ? next.AUTH_ATTEMPT_HASH_KEY : secretValue('AUTH_ATTEMPT_HASH_KEY');
        if (!isStrongGeneratedSecret(throttleKey) || throttleKey === secretValue('JWT_SECRET')) {
            safeFailure('Establish a separate authentication attempt key and preserve the cooldown window before rotating session credentials.');
        }
        if (!adoptHumanCode && secretValue('HUMAN_CODE_PEPPER').length < 16) {
            safeFailure('HUMAN_CODE_PEPPER must be explicitly configured without falling back to the old session secret.');
        }
        for (const name of ['EMAIL_LOOKUP_PEPPER', 'EMAIL_ENCRYPTION_KEY', 'AUTH_VERIFIER_PEPPER', 'RECOVERY_VERIFIER_PEPPER', 'TWO_FACTOR_RECOVERY_PEPPER']) {
            if (secretValue(name).length < 16) safeFailure(name + ' must be explicitly configured before changing the session secret.');
        }
    }
    if (values.apply) await verifyProtectedBackup(values, { databaseName: values['expected-database'] });

    const prisma = require('../prisma/client');
    try {
        const [identity] = await prisma.$queryRaw`SELECT current_database() AS name`;
        if (identity?.name !== values['expected-database']) safeFailure('Server-reported database identity did not match.');
        const result = await rotateServerSecrets(prisma, {
            nextSecrets: next, pepperVersion: nextVersion, emailGeneration,
            atRestGeneration: secretValue('ROTATION_NEXT_DATA_AT_REST_KEY_VERSION'),
            adoptThrottle, adoptHumanCode, apply: values.apply, stage: values.stage,
        });
        console.log(JSON.stringify(result, null, 2));
    } finally {
        await prisma.$disconnect();
    }
}

async function reportVerifierRetirement(expectedDatabase) {
    const prisma = require('../prisma/client');
    try {
        const [identity] = await prisma.$queryRaw`SELECT current_database() AS name`;
        if (identity?.name !== expectedDatabase) safeFailure('Server-reported database identity did not match.');
        const counts = await prisma.$transaction(async tx => {
            const result = { current: 0, olderVersion: 0, legacyArgon2id: 0, legacyBcrypt: 0, unrecognized: 0 };
            let afterId;
            while (true) {
                const rows = await tx.user.findMany({
                    select: { id: true, passwordHash: true }, orderBy: { id: 'asc' }, take: 200,
                    ...(afterId ? { where: { id: { gt: afterId } } } : {}),
                });
                if (!rows.length) return result;
                for (const row of rows) result[classifyAuthVerifier(row.passwordHash)] += 1;
                afterId = rows.at(-1).id;
            }
        }, { isolationLevel: 'RepeatableRead', timeout: 30_000 });
        const previousKeyCanRetire = !counts.olderVersion && !counts.legacyArgon2id && !counts.legacyBcrypt && !counts.unrecognized;
        console.log(JSON.stringify({ counts, previousKeyCanRetire, transition: authVerifierTransitionStatus() }, null, 2));
        if (!previousKeyCanRetire) process.exitCode = 2;
    } finally {
        await prisma.$disconnect();
    }
}

main().catch(error => {
    if (error.safeRotationFailure || error.safeBackupFailure || error.rotationIntegrity) console.error(error.message);
    else console.error('Rotation did not finish. Check the approved connection and rotation inputs.');
    process.exitCode = 1;
});
