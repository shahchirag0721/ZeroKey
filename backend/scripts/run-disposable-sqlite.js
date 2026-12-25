const { spawnSync } = require('node:child_process');
const path = require('node:path');
const { generateSecret } = require('../lib/secretSecurity');
const { createDisposableSqliteTarget } = require('../lib/disposableTestDatabase');

const backendDirectory = path.resolve(__dirname, '..');
const entryPoints = {
    'account-integrity': 'tests/account-integrity-check.js',
    'seed-test-account': 'scripts/seed-tested-account.js',
    'backend-suite': 'test:internal:suites',
    'recovery-e2e': 'tests/recovery-e2e-check.js',
    'totp-login': 'tests/totp-login-check.js',
    'api-policy': 'tests/api-policy-runtime-check.js',
    'api-public': 'tests/api-public-runtime-check.js',
    'api-m02': 'tests/api-m02-focused.js',
    'api-m02-roles': 'tests/api-m02-roles.js',
    'api-m02-projected': 'tests/api-m02-scenario.js',
    'api-m02-scenario': 'tests/api-m02-scenario.js',
    'api-tenant': 'tests/api-tenant-runtime-check.js',
    'api-personal-vault': 'tests/api-personal-vault-runtime-check.js',
    'api-account-services': 'tests/api-account-services-runtime-check.js',
    'dual-control-storage': 'tests/admin-dual-control-transition-fixture.js',
    'share-lifecycle': 'tests/share-replay-defense-check.js',
    'vault-performance': 'tests/vault-performance-scale-check.js',
    'admin-large-tenant': 'tests/admin-large-tenant-load-check.js',
    'emergency-flow': 'tests/emergency-package-flow-check.js',
    'admin-identity': 'tests/admin-identity-endpoints-proxy-check.js',
};

function run(args, env, timeout) {
    const result = spawnSync(process.execPath, args, { cwd: backendDirectory, env, stdio: 'inherit', windowsHide: true, timeout });
    if (result.error?.code === 'ETIMEDOUT') throw new Error('Disposable SQLite command timed out.');
    if (result.status !== 0) throw new Error('Disposable SQLite command failed.');
}

function main() {
    const mode = process.argv[2];
    const entry = mode === 'backend-case' ? process.argv[3] : entryPoints[mode];
    let timeout;
    if (mode === 'backend-case') {
        const { standardTestFiles, caseTimeoutMs } = require('./run-backend-regression');
        if (!standardTestFiles().includes(entry)) {
            throw new Error('Specify a test in the standard backend suite.');
        }
        timeout = caseTimeoutMs(entry);
    } else if (!Object.hasOwn(entryPoints, mode)) {
        throw new Error('Specify a disposable SQLite command.');
    }
    const websiteReadback = mode === 'api-m02-scenario' && ['settingsreadback', 'recoveryreadback', 'recoverycancel'].includes(process.argv[3]);
    if (websiteReadback) timeout = 180_000;
    const projected = mode === 'api-m02-projected';
    if (projected) {
        if (process.argv.length !== 4 || !['preferences', 'notices', 'ranges', 'deletion', 'cancellation', 'rollback', 'inflight', 'logout', 'rotation', 'devices',
            'admission', 'revokehistory', 'trust', 'competing', 'roster', 'activitywrites', 'activitywindow', 'inbox',
            'invitehistory', 'invitedeadline', 'invitecancel', 'invitecommit', 'profilehistory', 'profileconflict', 'wrapconflict', 'unlockconflict', 'cancelscope', 'canceloverlap', 'passkeysession', 'passkeyhistory', 'invitescope'].includes(process.argv[3])) {
            throw new Error('Specify a reviewed projected API scenario.');
        }
        timeout = 60_000;
    }
    const target = createDisposableSqliteTarget();
    try {
        const env = Object.fromEntries(Object.entries(process.env).filter(([name]) =>
            /^(?:PATH|SYSTEMROOT|WINDIR|TEMP|TMP|TMPDIR|HOME|USERPROFILE|LOCALAPPDATA|APPDATA|SYSTEMDRIVE|COMSPEC|PATHEXT)$/i.test(name)));
        if (process.argv[2] === 'seed-test-account') {
            for (const name of ['TEST_ACCOUNT_EMAIL', 'TEST_ACCOUNT_MASTER_PASSWORD', 'TEST_ACCOUNT_RECOVERY_KEY']) {
                if (process.env[name]) env[name] = process.env[name];
            }
        }
        Object.assign(env, target.env, {
            NODE_ENV: 'test', DOTENV_CONFIG_PATH: target.filename + '.isolated',
            CHECKPOINT_DISABLE: '1',
            ZEROKEY_ARGON2_PROVIDER: process.env.ZEROKEY_ARGON2_PROVIDER ?? 'noble',
            AUTH_VERIFIER_ARGON2_MEMORY_KIB: '1024', AUTH_VERIFIER_ARGON2_ITERATIONS: '1',
            RECOVERY_VERIFIER_ARGON2_MEMORY_KIB: '1024', RECOVERY_VERIFIER_ARGON2_ITERATIONS: '1',
            ORG_INTEGRATION_QUEUE_WORKER_ENABLED: 'false', ORG_ROTATION_WORKER_ENABLED: 'false',
        });
        for (const key of ['JWT_SECRET', 'EMAIL_LOOKUP_PEPPER', 'EMAIL_ENCRYPTION_KEY', 'DATA_AT_REST_KEY', 'AUTH_ATTEMPT_HASH_KEY',
            'AUTH_VERIFIER_PEPPER', 'RECOVERY_VERIFIER_PEPPER', 'HUMAN_CODE_PEPPER', 'TWO_FACTOR_ENCRYPTION_KEY', 'TWO_FACTOR_RECOVERY_PEPPER']) {
            env[key] = generateSecret();
        }
        if (['account-integrity', 'seed-test-account'].includes(process.argv[2])) {
            env.EMAIL_ENCRYPTION_KEY_VERSION = 'fixture-v1';
            env.AUTH_VERIFIER_PEPPER_VERSION = 'fixture-v1';
        }
        if (websiteReadback) {
            env.GOMAXPROCS = '1';
            env.NODE_OPTIONS = '--max-old-space-size=192';
        }
        if (projected) {
            const fixture = require('../tests/fixtures/m02-projected-sqlite.cjs');
            fixture.verifyBinding(backendDirectory);
            const sql = fixture.reviewedSql(fixture.ddlPath(backendDirectory));
            const Database = require('better-sqlite3');
            const db = new Database(target.filename);
            try {
                db.exec(sql);
            } finally {
                db.close();
            }
        } else {
            run([require.resolve('prisma/build/index.js'), 'db', 'push'], env, 45_000);
        }
        target.attest();
        require('../lib/disposableTestDatabase').assertDisposableSqliteTarget(env);
        if (process.argv[2] === 'backend-suite') {
            if (!process.env.npm_execpath) throw new Error('Run the backend suite through npm test.');
            run([process.env.npm_execpath, 'run', entry], env);
        } else {
            run([entry, ...process.argv.slice(mode === 'backend-case' ? 4 : 3)], env, timeout);
        }
    } finally {
        target.cleanup();
    }
}

try {
    main();
} catch (error) {
    console.error(error.message);
    process.exitCode = 1;
}
