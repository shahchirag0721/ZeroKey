const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const { AttemptLimiter } = require('../lib/attemptLimiter');
const {
    COOKIE_HEADER_MAX_LENGTH,
    getCookieSameSite,
    parseCookies,
} = require('../lib/session');
const { isSecureRequest } = require('../lib/security');
const twoFactor = require('../lib/twoFactor');
const { validateProductionSecurityConfig } = require('../lib/productionSecurityConfig');

const ROOT = path.join(__dirname, '..');

function readRepoFile(...parts) {
    return fs.readFileSync(path.join(ROOT, ...parts), 'utf8');
}

function assertNoTotpCodeLeak() {
    const authSource = readRepoFile('routes', 'auth.js');
    assert.equal(authSource.includes('expectedNow='), false, '2FA logs must not include current TOTP codes');
    assert.equal(authSource.includes('expectedNext='), false, '2FA logs must not include next TOTP codes');
    assert.equal(authSource.includes('code=${code}'), false, '2FA setup logs must not echo submitted OTP codes');
    const verification = authSource.slice(authSource.indexOf('async function verifyTwoFactorInput('));
    const verifierBody = verification.slice(0, verification.indexOf('\n}\n'));
    assert.match(verifierBody, /catch\s*\(error\)\s*\{[\s\S]*error: '2FA verification failed\.'/);
    assert.doesNotMatch(verifierBody, /\berror\??\.message/);
}

function assertAttemptLimiterBounded() {
    const limiter = new AttemptLimiter({ maxAttempts: 100, blockWindowMs: 1000, forgetAfterMs: 2000, maxEntries: 3 });
    limiter.fail('a', 1);
    limiter.fail('b', 2);
    limiter.fail('c', 3);
    limiter.fail('d', 4);
    assert.equal(limiter.entries.size, 3, 'limiter must evict entries over maxEntries');
    assert.equal(limiter.entries.has('a'), false, 'limiter must evict oldest entry first');
}

function getRouteSlice(source, routeStart) {
    const start = source.indexOf(routeStart);
    assert.ok(start >= 0, `${routeStart} route must exist`);
    const end = source.indexOf('\nrouter.', start + routeStart.length);
    return source.slice(start, end > start ? end : source.length);
}

function assertRecoveryRoutesAreRateLimitedAndCredentialFirst() {
    const source = readRepoFile('routes', 'auth.js');
    assert.ok(/getAuthThrottle\(\)\.reserve\(scope, subject\)/.test(source), 'account verification must reserve an attempt before processing');
    assert.ok(/reserve\(recovery \? 'source-recovery' : 'source-auth', sourceThrottleSubject\(req\)/.test(source), 'recovery flows must have a separate source budget');

    for (const routeStart of [
        "router.post('/account-deletion/cancel'",
        "router.post('/recovery/unlock'",
        "router.post('/recovery/reset'",
    ]) {
        const route = getRouteSlice(source, routeStart);
        const guard = route.indexOf("guardAuthAttempt(res, 'recovery', emailThrottleSubject(email))");
        const verification = route.indexOf('validateRecoveryCredential');
        assert.ok(guard >= 0 && guard < verification, `${routeStart} must reserve a recovery attempt before verifying credentials`);
        if (route.includes('getAccountDeletionState')) {
            assert.ok(
                verification < route.indexOf('getAccountDeletionState'),
                `${routeStart} must not reveal account deletion state before a valid recovery credential`,
            );
        }
    }
}

function assertForwardedProtoRequiresTrustProxy() {
    const previous = process.env.TRUST_PROXY;
    const previousNodeEnv = process.env.NODE_ENV;
    try {
        process.env.NODE_ENV = 'development';
        delete process.env.TRUST_PROXY;
        assert.equal(isSecureRequest({ secure: false, headers: { 'x-forwarded-proto': 'https' } }), false);
        process.env.TRUST_PROXY = 'true';
        assert.equal(isSecureRequest({ secure: false, headers: { 'x-forwarded-proto': 'https' } }), true);
    } finally {
        if (previous === undefined) delete process.env.TRUST_PROXY;
        else process.env.TRUST_PROXY = previous;
        if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
        else process.env.NODE_ENV = previousNodeEnv;
    }
}

function assertCsrfExemptMatchingIsBounded() {
    const { requiresSessionCsrf } = require('../lib/apiRoutePolicy');
    assert.equal(requiresSessionCsrf('POST', '/api/auth/login/2fa-verify'), false);
    assert.equal(requiresSessionCsrf('POST', '/api/share/public/fixture/open/challenge'), false);
    assert.equal(requiresSessionCsrf('POST', '/api/auth/login/example-extension'), true);
    assert.equal(requiresSessionCsrf('POST', '/api/share/public/fixture/example-extension'), true);
    assert.equal(requiresSessionCsrf('PUT', '/api/auth/login'), true);
}

function assertLegacyRecoveryComparisonIsTimingSafe() {
    const source = readRepoFile('lib', 'twoFactor.js');
    assert.match(source, /crypto\.timingSafeEqual/, 'legacy recovery fallback must use timingSafeEqual');
    assert.equal(source.includes('return entry === legacyHash;'), false, 'legacy recovery fallback must not use direct string equality');

    const previousPepper = process.env.TWO_FACTOR_RECOVERY_PEPPER;
    try {
        process.env.TWO_FACTOR_RECOVERY_PEPPER = 'test-recovery-pepper-12345';
        const legacyHash = require('node:crypto')
            .createHmac('sha256', process.env.TWO_FACTOR_RECOVERY_PEPPER)
            .update('ABCDEFGH')
            .digest('hex');
        assert.equal(twoFactor.consumeRecoveryCode('ABCD-EFGH', [legacyHash]).valid, true, 'legacy recovery code should still validate');
        assert.equal(twoFactor.consumeRecoveryCode('XXXX-YYYY', [legacyHash]).valid, false, 'wrong legacy recovery code must fail');
    } finally {
        if (previousPepper === undefined) delete process.env.TWO_FACTOR_RECOVERY_PEPPER;
        else process.env.TWO_FACTOR_RECOVERY_PEPPER = previousPepper;
    }
}

function assertAuditFixAnchorsPresent() {
    const authSource = readRepoFile('routes', 'auth.js');
    const accountIdentitySource = readRepoFile('lib', 'accountIdentity.js');
    const emergencySource = readRepoFile('routes', 'emergency-access.js');
    const serverSource = readRepoFile('server.js');
    assert.doesNotMatch(authSource + accountIdentitySource, /findUserByLegacyEmailFallback|LEGACY_EMAIL_SCAN_MAX_PAGES/, 'login must avoid user-table fallback scans');
    assert.match(authSource, /return findAccountByEmail\(prisma, normalizedEmail, include\)/, 'login lookup must call the shared identity helper');
    assert.match(accountIdentitySource, /emailLookupHash:\s*\{\s*in: candidates/, 'login must use indexed email hash candidates');
    assert.match(emergencySource, /EMERGENCY_REQUEST_MAX_ATTEMPTS/, 'emergency request creation must be rate limited');
    assert.match(serverSource, /globalRateLimit/, 'server must install global rate limiting middleware');
    assert.match(serverSource, /assignRequestId/, 'server must attach request correlation ids');
    assert.match(serverSource, /registerGracefulShutdown/, 'server must register graceful shutdown handlers');
    assert.ok(/if \(origin === undefined\) return callback\(null, false\)/.test(serverSource), 'requests without Origin must not receive CORS permission');
}

function assertVaultListIsReadOnly() {
    const vaultSource = readRepoFile('routes', 'vault.js');
    const start = vaultSource.indexOf("router.get('/', auth");
    const end = vaultSource.indexOf("router.post('/export-start'", start);
    assert.ok(start >= 0 && end > start, 'vault list route must be discoverable');
    const listRoute = vaultSource.slice(start, end);
    assert.doesNotMatch(listRoute, /migrateLegacyPlainFoldersAtRestForUser\(/, 'vault list must not run maintenance through a helper');
    assert.equal(/vaultPassword\.(deleteMany|updateMany|delete|update)\(/.test(listRoute), false, 'vault GET list route must not write to the database');
    assert.equal(vaultSource.includes("router.post('/maintenance'"), true, 'vault maintenance writes must be explicit POST-only');
    assert.equal(vaultSource.includes("fingerprint: item.itemType === 'sshkey' ? null : item.fingerprint"), true, 'legacy SSH fingerprints must not be exposed in list response');
}

function assertCookiePolicyIsConsistentAndBounded() {
    const authSource = readRepoFile('routes', 'auth.js');
    const previous = process.env.COOKIE_SAME_SITE;
    try {
        delete process.env.COOKIE_SAME_SITE;
        assert.equal(getCookieSameSite(), 'strict', 'session cookies must default to strict SameSite');
        process.env.COOKIE_SAME_SITE = 'lax';
        assert.equal(getCookieSameSite(), 'lax', 'lax SameSite must remain opt-in');
    } finally {
        if (previous === undefined) delete process.env.COOKIE_SAME_SITE;
        else process.env.COOKIE_SAME_SITE = previous;
    }

    assert.equal(authSource.includes("sameSite: 'lax'"), false, 'CSRF refresh must not hard-code SameSite lax');
    assert.equal(authSource.includes('sameSite: getCookieSameSite()'), true, 'CSRF refresh must share session cookie SameSite policy');
    assert.deepEqual(parseCookies(`a=${'x'.repeat(COOKIE_HEADER_MAX_LENGTH + 1)}`), {}, 'oversized cookie headers must be ignored');
}

function assertAccountDeletionDoesNotDeleteDuringRequests() {
    const authMiddlewareSource = readRepoFile('middleware', 'auth.js');
    const authRoutesSource = readRepoFile('routes', 'auth.js');
    assert.equal(authMiddlewareSource.includes('prisma.user.delete'), false, 'auth middleware must not delete accounts as a request side effect');
    assert.equal(authRoutesSource.includes('Account permanently deleted after waiting window.'), false, 'request paths must not claim deletion happened inline');
}

function assertSecurityHeadersCoverApiCaching() {
    const source = readRepoFile('middleware', 'securityHeaders.js');
    assert.equal(source.includes("res.setHeader('Cache-Control', 'no-store')"), true, 'API responses should disable shared caching');
    assert.equal(source.includes("res.setHeader('X-Download-Options', 'noopen')"), true, 'download hardening header should be set');
}

function assertDatabaseUrlLoggingIsRedacted() {
    const markers = ['fixture_db_role', 'fixture_db_password', 'test.invalid', 'fixture_db_name'];
    const [user, password, host, database] = markers;
    // The logging test needs the real adapter wrapper, but CI may only generate the SQLite client.
    const probe = `
        const Module = require('node:module');
        const originalLoad = Module._load;
        Module._load = function (request, ...args) {
            if (request === './generated-postgresql-client') {
                return { PrismaClient: class {} };
            }
            return originalLoad.call(this, request, ...args);
        };
        require('./prisma/client');
    `;
    const output = execFileSync(process.execPath, [
        '-e', probe,
    ], {
        cwd: ROOT,
        encoding: 'utf8',
        env: {
            ...process.env,
            NODE_ENV: 'test',
            DATABASE_URL: 'postgresql://' + user + ':' + password + '@' + host + '/' + database,
            PRISMA_LOG_CONNECTIONS: '1',
        },
    });
    assert.match(output, /Configured postgresql adapter/);
    for (const marker of markers) assert.equal(output.includes(marker), false, 'Database connection detail appeared in the log');
}

function assertBillingWebhookCompareIsLengthHardened() {
    const source = readRepoFile('lib', 'billingWebhook.js');
    assert.match(source, /Buffer\.alloc\(first\.length\)/, 'billing webhook compare must do timingSafeEqual work even on length mismatch');
    assert.equal(source.includes('if (first.length !== second.length) return false;'), false, 'billing webhook compare must not early return on length mismatch');
    assert.match(source, /timingSafeEqual\(first, second\) && secondRaw\.length === first\.length/, 'billing webhook compare must still reject mismatched lengths');
}

function assertAccountDeletionPurgeIsOpsOnly() {
    const accountDeletionSource = readRepoFile('lib', 'accountDeletion.js');
    const packageJson = readRepoFile('package.json');
    const scriptSource = readRepoFile('scripts', 'purge-due-account-deletions.js');
    assert.match(accountDeletionSource, /purgeDueAccountDeletions/, 'account deletion purge helper must exist');
    assert.match(scriptSource, /dryRun: !options\.apply/, 'account deletion purge script must default to dry-run');
    assert.match(scriptSource, /--apply/, 'account deletion purge script must require explicit apply mode for deletion');
    assert.match(packageJson, /ops:purge:account-deletions/, 'package scripts must expose account deletion purge job');
}

function assertInputLengthsAreBounded() {
    const vaultSource = readRepoFile('routes', 'vault.js');
    const vaultValidation = readRepoFile('lib', 'vaultItemWriteValidation.js');
    const shareSource = readRepoFile('routes', 'share.js');
    assert.match(vaultSource, /getVaultEncryptedFieldErrors\(/, 'vault writes must call the shared encrypted-field validator');
    assert.match(vaultValidation, /MAX_ENCRYPTED_FIELD_LENGTH/, 'vault encrypted fields must have explicit max lengths');
    assert.match(vaultValidation, /MAX_ENCRYPTED_NONCE_LENGTH/, 'vault nonce fields must have explicit max lengths');
    assert.match(vaultSource, /MAX_FOLDER_FIELD_LENGTH/, 'vault folder field must have an explicit max length');
    assert.match(shareSource, /MAX_SHARE_PAYLOAD_LENGTH/, 'share payload must have an explicit max length');
    assert.match(shareSource, /MAX_ACCESS_CODE_LENGTH/, 'share access-code input must have an explicit max length');
}

function buildSafeProductionEnv() {
    const { randomBytes } = require('node:crypto');
    const secret = () => randomBytes(32).toString('hex');
    return {
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://zerokey:' + secret() + '@db.example.test:5432/zerokey',
        JWT_SECRET: secret(),
        AUTH_ATTEMPT_HASH_KEY: secret(),
        AUTH_VERIFIER_PEPPER: secret(),
        AUTH_VERIFIER_PEPPER_VERSION: 'v1',
        RECOVERY_VERIFIER_PEPPER: secret(),
        HUMAN_CODE_PEPPER: secret(),
        EMAIL_LOOKUP_PEPPER: secret(),
        ACCOUNT_IDENTITY_PEPPER: secret(),
        EMAIL_ENCRYPTION_KEY: secret(),
        EMAIL_ENCRYPTION_KEY_VERSION: 'v1',
        DATA_AT_REST_KEY: secret(),
        TWO_FACTOR_ENCRYPTION_KEY: secret(),
        TWO_FACTOR_RECOVERY_PEPPER: secret(),
        ADMIN_STEP_UP_MODE: 'enforce',
        ADMIN_ENDPOINT_POLICY_MODE: 'enforce',
        ADMIN_DUAL_CONTROL_MODE: 'enforce',
        ORG_REQUIRE_KEY_TRANSPARENCY_FOR_V3_GRANTS: 'true',
        ORG_REQUIRE_KEY_TRANSPARENCY_FOR_V3_GRANT_ISSUER: 'true',
        ORG_REQUIRE_ROOT_CONTRACT_BINDING_FOR_V3_GRANTS: 'true',
        ORG_ENFORCE_V3_ITEM_SIGNATURE_VERIFY: 'true',
        ORG_ENFORCE_V3_GRANT_SIGNATURE_VERIFY: 'true',
        ORG_ENFORCE_V3_ORG_CRYPTO_RUNTIME_BINDING: 'true',
        ORG_REQUIRE_APPROVAL_BINDING_FOR_V3_GRANTS: 'true',
        PRISMA_LOG_CONNECTIONS: '0',
    };
}

function assertProductionConfigGuardrails() {
    const safeEnv = buildSafeProductionEnv();
    const safeValidation = validateProductionSecurityConfig({
        env: safeEnv,
        productionMode: true,
    });
    assert.equal(safeValidation.valid, true, 'safe production config should pass');

    const missingGenerations = validateProductionSecurityConfig({
        env: { ...safeEnv, AUTH_VERIFIER_PEPPER_VERSION: '', EMAIL_ENCRYPTION_KEY_VERSION: '' },
        productionMode: true,
    });
    assert.equal(missingGenerations.valid, false, 'production must tag new identity records');
    assert.match(missingGenerations.failures.join(' '), /AUTH_VERIFIER_PEPPER_VERSION is required/);
    assert.match(missingGenerations.failures.join(' '), /EMAIL_ENCRYPTION_KEY_VERSION is required/);

    const sqliteValidation = validateProductionSecurityConfig({
        env: {
            ...safeEnv,
            DATABASE_URL: 'file:../database/dev.db',
        },
        productionMode: true,
    });
    assert.equal(sqliteValidation.valid, false, 'SQLite must fail production config validation');
    assert.match(sqliteValidation.failures.join(' '), /SQLite\/file storage/, 'SQLite failure should be explicit');

    const weakLegacyValidation = validateProductionSecurityConfig({
        env: {
            ...safeEnv,
            AUTH_VERIFIER_LEGACY_PEPPERS: 'change-me',
        },
        productionMode: true,
    });
    assert.equal(weakLegacyValidation.valid, false, 'default legacy secrets must fail production config validation');
    assert.match(weakLegacyValidation.failures.join(' '), /placeholder\/default legacy secret/, 'weak legacy failure should be explicit');

    const connectionLoggingValidation = validateProductionSecurityConfig({
        env: {
            ...safeEnv,
            PRISMA_LOG_CONNECTIONS: '1',
        },
        productionMode: true,
    });
    assert.equal(connectionLoggingValidation.valid, false, 'database URL logging must fail production config validation');

    const serverSource = readRepoFile('server.js');
    const packageJson = readRepoFile('package.json');
    assert.match(serverSource, /validateProductionSecurityConfig/, 'server startup must enforce production security config');
    assert.match(packageJson, /verify:production-security-config/, 'package script must expose production security config verification');
}

function run() {
    assertNoTotpCodeLeak();
    assertAttemptLimiterBounded();
    assertRecoveryRoutesAreRateLimitedAndCredentialFirst();
    assertForwardedProtoRequiresTrustProxy();
    assertCsrfExemptMatchingIsBounded();
    assertLegacyRecoveryComparisonIsTimingSafe();
    assertAuditFixAnchorsPresent();
    assertVaultListIsReadOnly();
    assertCookiePolicyIsConsistentAndBounded();
    assertAccountDeletionDoesNotDeleteDuringRequests();
    assertSecurityHeadersCoverApiCaching();
    assertDatabaseUrlLoggingIsRedacted();
    assertBillingWebhookCompareIsLengthHardened();
    assertAccountDeletionPurgeIsOpsOnly();
    assertInputLengthsAreBounded();
    assertProductionConfigGuardrails();
    console.log('PASS: security audit regression checks verified.');
}

run();
