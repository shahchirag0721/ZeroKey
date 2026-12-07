const { isPostgresqlUrl, resolveDatabase } = require('../prisma/databaseUrl');
const {
    isStrongGeneratedSecret, legacySecretAliases, legacyWindowIsOpen, looksLikeWeakSecret,
    secretValue, splitSecretList, validKeyVersion,
} = require('./secretSecurity');

const MIN_PRODUCTION_SECRET_LENGTH = 24;

const REQUIRED_PRODUCTION_SECRETS = [
    'JWT_SECRET',
    'AUTH_ATTEMPT_HASH_KEY',
    'AUTH_VERIFIER_PEPPER',
    'RECOVERY_VERIFIER_PEPPER',
    'HUMAN_CODE_PEPPER',
    'EMAIL_LOOKUP_PEPPER',
    'ACCOUNT_IDENTITY_PEPPER',
    'EMAIL_ENCRYPTION_KEY',
    'DATA_AT_REST_KEY',
    'TWO_FACTOR_ENCRYPTION_KEY',
    'TWO_FACTOR_RECOVERY_PEPPER',
];

const LEGACY_SECRET_KEYS = [
    'AUTH_VERIFIER_LEGACY_PEPPERS',
    'RECOVERY_VERIFIER_LEGACY_PEPPERS',
    'HUMAN_CODE_LEGACY_PEPPERS',
    'EMAIL_LOOKUP_LEGACY_PEPPERS',
    'EMAIL_ENCRYPTION_LEGACY_KEYS',
    'DATA_AT_REST_LEGACY_KEYS',
    'TWO_FACTOR_ENCRYPTION_LEGACY_KEYS',
    'TWO_FACTOR_RECOVERY_LEGACY_PEPPERS',
];

const REQUIRED_PRODUCTION_MODES = {
    ADMIN_STEP_UP_MODE: 'enforce',
    ADMIN_ENDPOINT_POLICY_MODE: 'enforce',
    ADMIN_DUAL_CONTROL_MODE: 'enforce',
};

const REQUIRED_PRODUCTION_BOOLEAN_FLAGS = [
    'ORG_REQUIRE_KEY_TRANSPARENCY_FOR_V3_GRANTS',
    'ORG_REQUIRE_KEY_TRANSPARENCY_FOR_V3_GRANT_ISSUER',
    'ORG_REQUIRE_ROOT_CONTRACT_BINDING_FOR_V3_GRANTS',
    'ORG_ENFORCE_V3_ITEM_SIGNATURE_VERIFY',
    'ORG_ENFORCE_V3_GRANT_SIGNATURE_VERIFY',
    'ORG_ENFORCE_V3_ORG_CRYPTO_RUNTIME_BINDING',
    'ORG_REQUIRE_APPROVAL_BINDING_FOR_V3_GRANTS',
];

function parseBooleanEnv(value, fallback = false) {
    if (typeof value === 'string') {
        const normalized = value.trim().toLowerCase();
        if (['1', 'true', 'yes', 'on'].includes(normalized)) return true;
        if (['0', 'false', 'no', 'off'].includes(normalized)) return false;
    }
    if (typeof value === 'boolean') return value;
    return fallback;
}

function isSqliteDatabaseUrl(value) {
    const normalized = String(value || '').trim().toLowerCase();
    if (!normalized || isPostgresqlUrl(normalized)) return false;
    if (normalized.startsWith('file:') || normalized.startsWith('sqlite:')) return true;
    return /\.(sqlite|sqlite3|db)(\?|$)/.test(normalized);
}

function addIssue({ productionMode, failures, warnings }, message) {
    if (productionMode) {
        failures.push(message);
    } else {
        warnings.push(message);
    }
}

function validateProductionSecret(env, keyName, context) {
    const value = String(env[keyName] || '').trim();
    if (!value) {
        addIssue(context, `${keyName} is missing.`);
        return;
    }
    if (!isStrongGeneratedSecret(value)) {
        addIssue(context, keyName + ' must be a generated secret of at least 32 bytes, encoded as base64, base64url or hex.');
    }
    if (looksLikeWeakSecret(value)) {
        addIssue(context, `${keyName} looks like a placeholder/default secret.`);
    }
}

function validateLegacySecrets(env, context) {
    const primary = new Map();
    for (const name of REQUIRED_PRODUCTION_SECRETS) {
        const value = secretValue(name, env);
        if (!value) continue;
        const previous = primary.get(value);
        if (previous) addIssue(context, name + ' reuses ' + previous + '.');
        else primary.set(value, name);
    }
    const allAliases = REQUIRED_PRODUCTION_SECRETS.flatMap(name => legacySecretAliases(name));
    for (const name of new Set(allAliases)) {
        const values = splitSecretList(env[name]);
        if (!values.length) continue;
        if (!LEGACY_SECRET_KEYS.includes(name)) {
            addIssue(context, name + ' is a deprecated alias. Use the canonical legacy variable.');
        }
        if (!legacyWindowIsOpen(env)) addIssue(context, name + ' requires a future SECRET_LEGACY_UNTIL within 30 days.');
        if (values.length > 4) addIssue(context, name + ' contains too many legacy values.');
        if (values.some(value => value.length < 16 || looksLikeWeakSecret(value))) {
            addIssue(context, name + ' contains a placeholder/default legacy secret.');
        }
        if (values.some(value => primary.has(value))) addIssue(context, name + ' duplicates an active key.');
    }
    if (secretValue('SECRET_LEGACY_UNTIL', env) && !legacyWindowIsOpen(env)) {
        addIssue(context, 'SECRET_LEGACY_UNTIL has expired or exceeds 30 days. Retire the configured aliases.');
    }
    const version = secretValue('AUTH_VERIFIER_PEPPER_VERSION', env);
    const previous = secretValue('AUTH_VERIFIER_PEPPER_PREVIOUS_VERSION', env);
    const legacy = splitSecretList(env.AUTH_VERIFIER_LEGACY_PEPPERS);
    const transition = require('./secretHash').authVerifierTransitionStatus(env);
    if (!validKeyVersion(version)) addIssue(context, 'AUTH_VERIFIER_PEPPER_VERSION is required in production. Set a valid key generation label.');
    if ((legacy.length && (!validKeyVersion(previous) || version === previous || legacy.length !== 1))
        || (previous && !legacy.length && transition === 'inactive')) {
        addIssue(context, 'Verifier rotation requires distinct current and previous generation labels and one previous pepper.');
    }
    if (transition === 'expired' || transition === 'invalid') {
        addIssue(context, 'The dedicated previous verifier pepper requires a valid, time-bounded transition.');
    }
    const email = secretValue('EMAIL_ENCRYPTION_KEY_VERSION', env);
    const previousEmail = secretValue('EMAIL_ENCRYPTION_KEY_PREVIOUS_VERSION', env);
    if (!validKeyVersion(email)) addIssue(context, 'EMAIL_ENCRYPTION_KEY_VERSION is required in production. Set a valid key generation label.');
    if (previousEmail && (!validKeyVersion(previousEmail) || email === previousEmail
        || splitSecretList(env.EMAIL_ENCRYPTION_LEGACY_KEYS).length !== 1)) {
        addIssue(context, 'A previous email encryption generation requires a valid, distinct label and exactly one previous key.');
    }
    const atRest = secretValue('DATA_AT_REST_KEY_VERSION', env);
    const previousAtRest = secretValue('DATA_AT_REST_KEY_PREVIOUS_VERSION', env);
    if ((atRest && !validKeyVersion(atRest)) || (previousAtRest && (!validKeyVersion(atRest)
        || !validKeyVersion(previousAtRest) || atRest === previousAtRest
        || splitSecretList(env.DATA_AT_REST_LEGACY_KEYS).length !== 1))) {
        addIssue(context, 'An at-rest key generation requires a valid label. A previous generation requires a distinct label and exactly one previous key.');
    }
}

function normalizeEnvMode(value) {
    return String(value || '').trim().toLowerCase();
}

function validateRequiredProductionModes(env, context) {
    for (const [keyName, requiredMode] of Object.entries(REQUIRED_PRODUCTION_MODES)) {
        if (normalizeEnvMode(env[keyName]) !== requiredMode) {
            addIssue(context, `${keyName} must be ${requiredMode} in production.`);
        }
    }
}

function validateRequiredProductionBooleanFlags(env, context) {
    for (const keyName of REQUIRED_PRODUCTION_BOOLEAN_FLAGS) {
        if (!parseBooleanEnv(env[keyName], false)) {
            addIssue(context, `${keyName} must be enabled in production.`);
        }
    }
}

function validateProductionSecurityConfig({ env = process.env, productionMode = false } = {}) {
    const failures = [];
    const warnings = [];
    const context = { productionMode, failures, warnings };
    const databaseUrl = String(env.DATABASE_URL || '').trim();

    if (!databaseUrl) {
        addIssue(context, 'DATABASE_URL is missing.');
    } else if (isSqliteDatabaseUrl(databaseUrl)) {
        addIssue(context, 'DATABASE_URL uses SQLite/file storage; production must use PostgreSQL.');
    } else if (!isPostgresqlUrl(databaseUrl)) {
        addIssue(context, 'DATABASE_URL must use PostgreSQL.');
    } else if (productionMode) {
        try {
            const url = new URL(resolveDatabase(databaseUrl, 'production').url);
            if (!url.username || !url.password || looksLikeWeakSecret(decodeURIComponent(url.password))) throw new Error();
        } catch {
            addIssue(context, 'DATABASE_URL requires valid PostgreSQL credentials and verified TLS.');
        }
    }

    if (productionMode && secretValue('REDIS_URL', env)) {
        try {
            const url = new URL(secretValue('REDIS_URL', env));
            if (url.protocol !== 'rediss:' || !url.hostname || !url.username || url.username === 'default'
                || !url.password || looksLikeWeakSecret(decodeURIComponent(url.password)) || url.search || url.hash
                || (url.pathname && !/^\/\d*$/.test(url.pathname))) throw new Error();
        } catch {
            addIssue(context, 'REDIS_URL requires TLS and a named ACL user with a non-default credential.');
        }
    }

    for (const keyName of REQUIRED_PRODUCTION_SECRETS) {
        validateProductionSecret(env, keyName, context);
    }
    validateLegacySecrets(env, context);
    validateRequiredProductionModes(env, context);
    validateRequiredProductionBooleanFlags(env, context);

    if (parseBooleanEnv(env.PRISMA_LOG_CONNECTIONS, false)) {
        addIssue(context, 'PRISMA_LOG_CONNECTIONS must be disabled so database URLs are not logged.');
    }

    return {
        valid: failures.length === 0,
        failures,
        warnings,
        config: {
            databaseConfigured: databaseUrl.length > 0,
            databaseUsesSqlite: isSqliteDatabaseUrl(databaseUrl),
            sqliteProductionOverride: parseBooleanEnv(env.ALLOW_SQLITE_PRODUCTION, false),
            requiredSecretCount: REQUIRED_PRODUCTION_SECRETS.length,
            legacySecretKeyCount: LEGACY_SECRET_KEYS.length,
            requiredProductionModeCount: Object.keys(REQUIRED_PRODUCTION_MODES).length,
            requiredProductionBooleanFlagCount: REQUIRED_PRODUCTION_BOOLEAN_FLAGS.length,
        },
    };
}

module.exports = {
    MIN_PRODUCTION_SECRET_LENGTH,
    REQUIRED_PRODUCTION_SECRETS,
    LEGACY_SECRET_KEYS,
    REQUIRED_PRODUCTION_MODES,
    REQUIRED_PRODUCTION_BOOLEAN_FLAGS,
    parseBooleanEnv,
    splitSecretList,
    looksLikeWeakSecret,
    isSqliteDatabaseUrl,
    validateProductionSecurityConfig,
};
