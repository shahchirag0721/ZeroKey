const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const { createHash, randomBytes } = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const { availableMemoryBytes, totalMemoryBytes } = require('../../scripts/qualification-memory.cjs');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { createPrivateDirectory, writeExclusiveSecretFile } = require('../lib/privateSecretFiles');
const { generateSecret } = require('../lib/secretSecurity');
const { QualificationBlocked, browserMinimumMiB, combinedMinimumMiB, launcherOptions, selectWorkload,
    checkBrowserCapability, postgresStartupOptions, verifyWorkloadEvidence } = require('./browser-qualification-contract.cjs');

const { values, tokens } = parseArgs({ tokens: true, options: {
    'pg-bin': { type: 'string' }, schema: { type: 'string' }, 'schema-dir': { type: 'string' }, scratch: { type: 'string' },
    'm02-api-only': { type: 'string' },
    'registry-only': { type: 'boolean' }, 'stores-only': { type: 'boolean' }, 'profile-only': { type: 'boolean' },
    'profile-race-only': { type: 'boolean' }, 'profile-repeat-only': { type: 'boolean' },
    ...launcherOptions, 'release-dist': { type: 'string' }, 'aligned-tools': { type: 'string' },
    'playwright-module': { type: 'string' }, 'playwright-engine': { type: 'string' },
    'release-stage': { type: 'string' }, 'release-rollback': { type: 'boolean' }, 'previous-local-release': { type: 'string' },
} });
const names = [
    'JWT_SECRET', 'AUTH_ATTEMPT_HASH_KEY', 'AUTH_VERIFIER_PEPPER', 'RECOVERY_VERIFIER_PEPPER', 'HUMAN_CODE_PEPPER',
    'EMAIL_LOOKUP_PEPPER', 'EMAIL_ENCRYPTION_KEY', 'DATA_AT_REST_KEY', 'TWO_FACTOR_ENCRYPTION_KEY', 'TWO_FACTOR_RECOVERY_PEPPER',
];
const rotated = ['JWT_SECRET', 'AUTH_VERIFIER_PEPPER', 'EMAIL_ENCRYPTION_KEY', 'DATA_AT_REST_KEY', 'TWO_FACTOR_ENCRYPTION_KEY'];
let stage = 'setup';
let scratch;
let outcome;

function check(condition, message) { if (!condition) throw new Error(message); }

function executable(name) {
    return path.join(values['pg-bin'], name + (process.platform === 'win32' ? '.exe' : ''));
}

function run(command, args, extra = {}) {
    const result = spawnSync(command, args, {
        encoding: 'utf8', timeout: extra.timeout ?? 90_000, windowsHide: true, env: extra.env ?? process.env,
        cwd: process.cwd(), maxBuffer: 8 * 1024 * 1024, ...(extra.silent ? { stdio: 'ignore' } : {}),
    });
    if (result.status !== (extra.status ?? 0)) {
        const diagnostic = String(result.stderr || '');
        const recoveryFailure = /^FAIL: PostgreSQL recovery profile fixture at recovery-e2e-check\.js:\d+\.$/m.exec(diagnostic)?.[0];
        const lastCheckpoint = (result.stdout || '').split(/\r?\n/)
            .filter(line => /^CHECKPOINT: [a-z ]+\.$/.test(line)).at(-1);
        const category = /10013|permission denied/i.test(diagnostic) ? 'local access denied'
            : /password authentication failed/i.test(diagnostic) ? 'fixture authentication rejected'
            : /connection refused|could not connect/i.test(diagnostic) ? 'fixture connection failed'
            : /does not exist/i.test(diagnostic) ? 'fixture dependency missing'
            : result.error?.code === 'ETIMEDOUT' ? 'timed out' : 'command exited unsuccessfully';
        throw new Error('Unexpected result from ' + path.basename(command)
            + (extra.stage ? ' during ' + extra.stage : '') + ' (' + category + ').'
            + (recoveryFailure ? ' ' + recoveryFailure : '') + (lastCheckpoint ? ' ' + lastCheckpoint : ''));
    }
    return result.stdout;
}

async function freePort() {
    const server = net.createServer();
    await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    await new Promise(resolve => server.close(resolve));
    return port;
}

function admitsCombinedBrowser(phase) {
    const minimumMiB = combinedMinimumMiB;
    const availableMiB = Math.floor(availableMemoryBytes() / 1048576);
    if (availableMiB >= minimumMiB) return;
    fs.writeFileSync(path.join(scratch, 'browser-admission.json'), JSON.stringify({
        status: 'blocked', phase, availableMiB, minimumMiB,
        startedBrowser: false, startedPostgreSQL: false,
    }, null, 2), { flag: 'wx' });
    throw new QualificationBlocked('memory-admission',
        `Combined browser/PostgreSQL admission stopped at ${availableMiB} MiB free. Requires ${minimumMiB} MiB.`);
}

// Some local fixtures run from extracted sources. Keep missing provenance explicit.
function sourceRevision() {
    const git = args => spawnSync('git', args, { cwd: path.resolve(__dirname, '../..'),
        encoding: 'utf8', windowsHide: true, timeout: 10000, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } });
    const head = git(['rev-parse', '--verify', 'HEAD']);
    if (head.status !== 0 || !/^[0-9a-f]{40}$/.test(head.stdout.trim())) return { sourceCommit: null, sourceModified: null };
    const changes = git(['status', '--porcelain', '--untracked-files=normal']);
    return { sourceCommit: head.stdout.trim(), sourceModified: changes.status === 0 ? changes.stdout.length > 0 : null };
}

async function main() {
    if (Boolean(values.schema) === Boolean(values['schema-dir']) || !values.scratch || !values['pg-bin']) {
        throw new Error('Provide PostgreSQL binaries, one schema-only fixture source, and a new scratch directory.');
    }
    const workload = selectWorkload(values);
    const scenario = values['m02-api-only'];
    if (scenario !== undefined) {
        const allowed = ['pg-bin', 'schema-dir', 'scratch', 'm02-api-only'];
        assert.ok(['retries', 'secrets', 'members', 'invites', 'closed', 'passkeys', 'preferences', 'notices', 'ranges', 'deletion', 'cancellation', 'rollback', 'inflight', 'logout', 'rotation', 'devices',
            'admission', 'revokehistory', 'trust', 'competing', 'roster', 'activitywrites', 'activitywindow', 'inbox',
            'invitehistory', 'invitedeadline', 'invitecancel', 'invitecommit', 'profilehistory', 'settingsreadback', 'recoveryreadback', 'recoverycancel', 'profileconflict', 'wrapconflict', 'unlockconflict', 'cancelscope', 'canceloverlap', 'passkeysession', 'passkeyhistory', 'invitescope', 'invitecontention'].includes(scenario));
        assert.ok(tokens.length === allowed.length && allowed.every(key => tokens.some(t => t.name === key)));
        assert.equal(fs.realpathSync(values['schema-dir']), fs.realpathSync(path.resolve(__dirname, '../../database/postgresql')));
        assert.equal(path.dirname(path.resolve(values.scratch)), fs.realpathSync(path.resolve(__dirname, '../../runtime')));
        assert.match(path.basename(values.scratch), /^m02-pg-api-[a-zA-Z0-9-]+$/);
    }
    const playwrightEngine = values['playwright-engine'];
    const aligned = values['aligned-tools'];
    if (aligned !== undefined) {
        assert.equal(workload?.name, 'release-smoke', 'External aligned tools are for HTTP smoke only.');
        assert.equal(tokens.filter(token => token.name === 'aligned-tools').length, 1, 'Specify aligned tools once.');
        assert.ok(!Object.keys(values).some(key => key.endsWith('-only')), 'Conflicting fixture mode.');
        assert.ok(values['schema-dir'] && !values.schema, 'Use the local fixture SQL directory.');
        assert.equal(fs.realpathSync(values['schema-dir']), fs.realpathSync(path.resolve(__dirname, '../../database/postgresql')));
        const runtime = fs.realpathSync(path.resolve(__dirname, '../../runtime'));
        for (const [folder, pattern] of [
            [aligned, /^m02-aligned-[a-zA-Z0-9]+$/],
            [values['release-stage'], /^m02-local-stage-[a-zA-Z0-9-]+$/],
        ]) {
            assert.ok(folder && path.isAbsolute(folder));
            assert.equal(fs.realpathSync(folder), folder);
            assert.equal(path.dirname(folder), runtime);
            assert.match(path.basename(folder), pattern);
        }
        assert.equal(path.dirname(path.resolve(values.scratch)), runtime);
        assert.match(path.basename(values.scratch), /^m02-local-smoke-[a-zA-Z0-9-]+$/);
        assert.ok(!values['previous-local-release'] && !values['release-dist']);
        assert.equal(process.env.ZEROKEY_EXPECT_WEBSITE_READBACK, values['release-rollback'] ? 'esm' : 'rust');
    }
    scratch = createPrivateDirectory(values.scratch);
    if (workload) outcome = { ...sourceRevision(), workload: workload.name, requestedSeconds: workload.seconds,
        releaseVariant: values['release-stage'] ? (values['release-rollback'] ? 'rollback' : 'candidate') : null,
        engine: workload.browser ? playwrightEngine || 'chromium' : null };
    const wantsPlaywright = Boolean(values['playwright-module'] || playwrightEngine);
    if (wantsPlaywright) {
        assert.ok(values['playwright-module'] && playwrightEngine && workload?.browser &&
            (values['release-stage'] || values['release-dist'] || values['previous-local-release']),
        'Provide a Playwright module and engine with a compiled browser fixture.');
        checkBrowserCapability(workload, playwrightEngine);
    }
    const combinedBrowser = workload?.browser;
    if (combinedBrowser) admitsCombinedBrowser('before fixture startup');
    if (workload?.name === 'auth-http-sustained') {
        const availableMiB = Math.floor(availableMemoryBytes() / 1048576);
        if (availableMiB < browserMinimumMiB) {
            const report = { node: process.version, requestedSeconds: workload.seconds, complete: false,
                totalMemoryMiB: Math.floor(totalMemoryBytes() / 1048576),
                stopped: { reason: 'memory', phase: 'before cluster startup', availableMiB, minimumMiB: browserMinimumMiB },
                requestsSent: 0 };
            fs.writeFileSync(path.join(scratch, workload.receipt), JSON.stringify(report, null, 2), { flag: 'wx' });
            throw new QualificationBlocked('memory-admission', `HTTP soak admission stopped at ${availableMiB} MiB free.`);
        }
    }
    stage = 'release and fixture validation';
    const releaseStage = values['release-stage'] ? fs.realpathSync(values['release-stage']) : '';
    const previousRelease = values['previous-local-release'] ? fs.realpathSync(values['previous-local-release']) : '';
    assert.ok(!releaseStage || !values['release-dist'], 'Choose a compiled frontend or a complete stage.');
    assert.ok(!values['release-rollback'] || releaseStage, 'Select rollback from a complete stage.');
    assert.ok(workload?.release !== 'stage' || releaseStage, 'Provide a verified release stage for this workload.');
    if (previousRelease) {
        assert.ok(!releaseStage && !values['release-dist'] && values['browser-mfa-audit'],
            'Run the previous paired backend and frontend with the isolated MFA audit fixture.');
        const runtime = fs.realpathSync(path.join(__dirname, '../../runtime'));
        assert.equal(path.dirname(previousRelease), runtime, 'The previous release must be under runtime.');
        const receipt = JSON.parse(fs.readFileSync(path.join(previousRelease, 'staged.json'), 'utf8'));
        const hashes = new Map(Object.entries(receipt.files).map(([name, digest]) => [name.replaceAll('\\', '/'), digest]));
        for (const required of ['backend/server.js', 'backend/routes/auth.js', 'frontend/dist/index.html', 'frontend/vite.config.ts']) {
            assert.ok(hashes.has(required), 'Previous paired release has an incomplete staging receipt.');
        }
        for (const [name, expected] of hashes) {
            const file = path.resolve(previousRelease, name);
            const relative = path.relative(previousRelease, fs.realpathSync(file));
            assert.ok(relative && !relative.startsWith('..') && !path.isAbsolute(relative), 'Previous release entry escaped the release directory.');
            assert.match(expected, /^[a-f\d]{64}$/i);
            assert.ok(createHash('sha256').update(fs.readFileSync(file)).digest('hex') === expected.toLowerCase(),
                'Previous release did not match its staging receipt.');
        }
        console.log(`PASS: ${hashes.size} files match the previous paired frontend and backend staging receipt.`);
    }
    if (releaseStage) {
        const args = [path.resolve(__dirname, '../../scripts/stage-crypto-release.mjs'), '--verify', releaseStage];
        if (aligned) args.push('--aligned-tools', aligned);
        run(process.execPath, args,
            { stage: 'release inventory verification', timeout: 600_000 });
        if (outcome) outcome.releaseInventorySha256 = createHash('sha256')
            .update(fs.readFileSync(path.join(releaseStage, 'crypto-release-inventory.json'))).digest('hex');
    }
    const releaseDist = (releaseStage || previousRelease)
        ? path.join(releaseStage || previousRelease, values['release-rollback'] ? 'rollback-dist' : 'frontend/dist')
        : values['release-dist'] ? fs.realpathSync(values['release-dist']) : '';
    const playwrightModule = values['playwright-module'] ? fs.realpathSync(values['playwright-module']) : '';
    if (releaseDist) {
        const relative = path.relative(fs.realpathSync(path.join(__dirname, '../../runtime')), releaseDist);
        assert.ok(relative && !relative.startsWith('..') && !path.isAbsolute(relative), 'Release build must be under runtime.');
        assert.ok(workload?.release, 'Select a workload that supports a release build.');
        assert.ok(fs.existsSync(path.join(releaseDist, 'index.html')), 'Release HTML is missing.');
        if (aligned) {
            const inventory = JSON.parse(fs.readFileSync(path.join(releaseStage, 'crypto-release-inventory.json')));
            const entry = values['release-rollback'] ? 'rollback-dist/index.html' : 'frontend/dist/index.html';
            outcome.entryHtmlSha256 = inventory.files[entry];
            assert.match(outcome.entryHtmlSha256, /^[0-9a-f]{64}$/);
        }
    }
    const fixture = path.resolve(values.schema || values['schema-dir']);
    values['pg-bin'] = path.resolve(values['pg-bin']);
    if (combinedBrowser) admitsCombinedBrowser('before disposable PostgreSQL startup');
    process.chdir(scratch);
    for (const name of Object.keys(process.env)) {
        if (/^(?:PG|DATABASE_URL$|REDIS_|JWT_SECRET$|(?:ACCOUNT|AUTH|ORG|SECURITY|APP|EMAIL|DATA_AT_REST|HUMAN_CODE|RECOVERY|TWO_FACTOR)_)/.test(name)) delete process.env[name];
    }
    if (scenario) {
        // Keep the focused API fixture independent of host application settings.
        for (const key of Object.keys(process.env)) {
            if (!/^(?:PATH|SYSTEMROOT|WINDIR|TEMP|TMP|TMPDIR|HOME|USERPROFILE|LOCALAPPDATA|APPDATA|SYSTEMDRIVE|COMSPEC|PATHEXT)$/i.test(key)) {
                delete process.env[key];
            }
        }
        Object.assign(process.env, {
            CHECKPOINT_DISABLE: '1', ZEROKEY_ARGON2_PROVIDER: 'noble', ADMIN_STEP_UP_MODE: 'enforce',
            ORG_INTEGRATION_QUEUE_WORKER_ENABLED: 'false', ORG_ROTATION_WORKER_ENABLED: 'false',
            ORG_ROTATION_IN_PROCESS_WORKER_ENABLED: 'false',
        });
    }
    process.env.NODE_ENV = 'test';
    process.env.AUTH_VERIFIER_ARGON2_MEMORY_KIB = '1024';
    process.env.AUTH_VERIFIER_ARGON2_ITERATIONS = '1';
    process.env.TWO_FACTOR_RECOVERY_ARGON2_MEMORY_KIB = '1024';
    for (const name of names) process.env[name] = generateSecret();
    process.env.EMAIL_LOOKUP_LEGACY_PEPPERS = generateSecret();
    const previousPepper = process.env.AUTH_VERIFIER_PEPPER;
    const next = Object.fromEntries(rotated.map(name => [name, generateSecret()]));
    for (const name of rotated) process.env['ROTATION_NEXT_' + name] = next[name];
    process.env.ROTATION_NEXT_AUTH_VERIFIER_PEPPER_VERSION = 'fixture-v2';
    process.env.ROTATION_NEXT_DATA_AT_REST_KEY_VERSION = 'fixture-v2';

    const password = randomBytes(36).toString('base64url');
    const pwfile = path.join(scratch, 'init-password');
    const data = path.join(scratch, 'postgres');
    writeExclusiveSecretFile(scratch, 'init-password', password + '\n');
    stage = 'disposable PostgreSQL initialization';
    try {
        run(executable('initdb'), ['-D', data, '-U', 'zk_fixture', '--pwfile', pwfile, '--auth=scram-sha-256', '--no-locale', '--encoding=UTF8']);
    } finally { fs.unlinkSync(pwfile); }
    const port = await freePort();
    process.env.PGHOST = '127.0.0.1';
    process.env.PGPORT = String(port);
    process.env.PGUSER = 'zk_fixture';
    process.env.PGPASSWORD = password;
    process.env.PGSSLMODE = 'disable';
    const database = 'rotate_fixture';
    const restored = 'rotate_restore_fixture';
    const registryDatabase = 'account_registry_fixture';
    const profileDatabase = 'kdf_profile_fixture';
    const url = 'postgresql://zk_fixture:' + password + '@127.0.0.1:' + port + '/';
    process.env.DATABASE_URL = url + database;
    let prisma;
    let server;
    let started = false;
    try {
        stage = 'disposable PostgreSQL startup';
        // On Windows the server can inherit the launcher's capture handles. Its own log is private to this fixture.
        run(executable('pg_ctl'), ['-D', data, '-l', path.join(scratch, 'postgres.log'), '-o', postgresStartupOptions(port), '-t', '60', '-w', 'start'],
            { silent: true, stage: 'starting the disposable TCP-only cluster (see the private postgres.log)' });
        started = true;
        stage = 'database creation';
        const storageOnly = values['stores-only'] || Boolean(scenario);
        const browserFixture = workload !== null;
        const profileOnly = values['profile-only'] || values['profile-race-only'] || values['profile-repeat-only'] || browserFixture;
        const profileFixture = !storageOnly && !values['registry-only'];
        const schemaTargets = profileOnly ? [] : storageOnly ? [database] : [database, registryDatabase];
        if (profileFixture) schemaTargets.push(profileDatabase);
        const blankTargets = profileOnly || storageOnly ? [] : [restored];
        if (profileFixture) blankTargets.push('kdf_profile_restore_fixture');
        for (const target of [...schemaTargets, ...blankTargets]) run(executable('createdb'), [target]);
        for (const target of schemaTargets) {
            if (values['schema-dir']) {
                for (const file of ['001_baseline.sql', '002_integrity.sql', '003_core_queries.sql', '004_runtime.sql', '005_hot_reads.sql']) {
                    stage = 'schema ' + file;
                    run(executable('psql'), ['-X', '-v', 'ON_ERROR_STOP=1', '-d', target, '-f', path.join(fixture, file)]);
                }
            } else {
                run(executable('pg_restore'), ['--schema-only', '--no-owner', '--no-privileges', '--exit-on-error', '-d', target, fixture]);
            }
            if (profileFixture && target === profileDatabase && values['schema-dir']) {
                stage = 'pre-migration schema check';
                run(executable('psql'), ['-X', '-v', 'ON_ERROR_STOP=1', '-d', target, '-c',
                    'SELECT "rootGeneration", "masterWrapProfile", "recoveryWrapProfile" FROM public."UserKdfMaterial" LIMIT 0'], { status: 1 });
            }
            if (target === profileDatabase && values['profile-repeat-only']) continue;
            stage = 'independent vault root profiles schema';
            run(executable('psql'), ['-X', '-v', 'ON_ERROR_STOP=1', '-d', target,
                '-f', path.resolve(__dirname, '../../database/postgresql/007_vault_root_profiles.sql')]);
        }
        if (profileFixture) {
            if (browserFixture) {
                stage = 'isolated browser account identity registry schema';
                run(executable('psql'), ['-X', '-v', 'ON_ERROR_STOP=1', '-d', profileDatabase,
                    '-f', path.resolve(__dirname, '../../database/postgresql/006_account_identity_registry.sql')]);
                stage = 'isolated browser and PostgreSQL lifecycle';
                const script = path.resolve(__dirname, 'postgresql-browser-lifecycle.mjs');
                await new Promise((resolve, reject) => {
                    const args = [script, ...workload.args];
                    if (aligned) args.push('--aligned-tools', aligned);
                    const child = spawn(process.execPath, args, {
                        stdio: 'inherit', windowsHide: true, timeout: 2_400_000,
                        env: { ...process.env, DATABASE_URL: url + profileDatabase, PGDATABASE: profileDatabase,
                            ACCOUNT_IDENTITY_PEPPER: generateSecret(),
                            ZEROKEY_FIXTURE_RELEASE_DIST: releaseDist,
                            ZEROKEY_FIXTURE_RELEASE_STAGE: releaseStage,
                            ZEROKEY_FIXTURE_PREVIOUS_RELEASE: previousRelease,
                            ZEROKEY_FIXTURE_PLAYWRIGHT_MODULE: playwrightModule,
                            ZEROKEY_FIXTURE_PLAYWRIGHT_ENGINE: playwrightEngine || '',
                            ...((workload.cdp || workload.name === 'browser-unlock-capacity') && { AUTH_VERIFIER_ARGON2_MEMORY_KIB: '65536',
                                AUTH_VERIFIER_ARGON2_ITERATIONS: '3', AUTH_VERIFIER_ARGON2_PARALLELISM: '1',
                                TWO_FACTOR_RECOVERY_ARGON2_MEMORY_KIB: '19456', TWO_FACTOR_RECOVERY_ARGON2_ITERATIONS: '2',
                                TWO_FACTOR_RECOVERY_ARGON2_PARALLELISM: '1' }),
                            ZEROKEY_PROFILE_PG_DATA: data, ZEROKEY_PROFILE_PG_BIN: values['pg-bin'],
                            ORG_INTEGRATION_QUEUE_WORKER_ENABLED: 'false', ORG_ROTATION_WORKER_ENABLED: 'false',
                            ORG_ROTATION_IN_PROCESS_WORKER_ENABLED: 'false' },
                    });
                    child.once('error', reject);
                    child.once('close', (code, signal) => {
                        if (code === 0) resolve();
                        else if (code === 2 && !signal) reject(new QualificationBlocked('child-environment-blocked', 'The workload was blocked. See the child diagnostic receipt.'));
                        else reject(new Error(signal ? 'Browser lifecycle process was interrupted.' : 'Browser lifecycle did not complete.'));
                    });
                });
                if (workload.receipt) {
                    const bytes = fs.readFileSync(path.join(scratch, workload.receipt));
                    outcome.receipt = workload.receipt;
                    outcome.receiptSha256 = createHash('sha256').update(bytes).digest('hex');
                    verifyWorkloadEvidence(workload, JSON.parse(bytes.toString('utf8')), outcome);
                }
                return;
            }
            stage = 'independent vault root recovery workflow';
            const fixtureMode = values['profile-repeat-only'] ? '--repeated-profile-upgrades'
                : values['profile-race-only'] ? '--credential-race-only' : '--profile-upgrade';
            const unavailableRedisPort = await freePort();
            const output = run(process.execPath, [path.join(__dirname, 'recovery-e2e-check.js'), fixtureMode, '--postgresql-fixture'], {
                stage, timeout: 600_000,
                env: { ...process.env, DATABASE_URL: url + profileDatabase, PGDATABASE: profileDatabase,
                    REDIS_URL: 'redis://127.0.0.1:' + unavailableRedisPort,
                    RECOVERY_VERIFIER_ARGON2_MEMORY_KIB: '1024', RECOVERY_VERIFIER_ARGON2_ITERATIONS: '1',
                    ZEROKEY_PROFILE_PG_DATA: data, ZEROKEY_PROFILE_PG_BIN: values['pg-bin'] },
            });
            for (const line of output.split(/\r?\n/).filter(line => line.startsWith('PASS:'))) console.log(line);
            if (profileOnly) return;
        }
        if (!storageOnly) {
            stage = 'account registry schema';
            run(executable('psql'), ['-X', '-v', 'ON_ERROR_STOP=1', '-d', registryDatabase,
                '-f', path.resolve(__dirname, '../../database/postgresql/006_account_identity_registry.sql')]);
            stage = 'account registry fixture';
            await require('./postgresql-account-registry-fixture').verifyAccountRegistry(url + registryDatabase, port, () => {
                const output = run(executable('psql'), ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-d', registryDatabase, '-c',
                    'COPY (SELECT x.v FROM (SELECT row_to_json(u)::text AS v FROM public."User" u) x ORDER BY x.v COLLATE "C") TO STDOUT']);
                return { hash: createHash('sha256').update(output).digest('hex'), rows: output.split('\n').length - 1 };
            });
            console.log('PostgreSQL account identity registry activation and cross-generation uniqueness passed.');
        }
        if (values['registry-only']) return;

        stage = 'account integrity and registration';
        prisma = require('../prisma/client');
        const [target] = await prisma.$queryRaw`SELECT current_database() AS name, current_user AS role, inet_server_port() AS port`;
        check(target?.name === database && target.role === 'zk_fixture' && target.port === port, 'Incorrect disposable PostgreSQL target.');
        if (scenario) {
            stage = 'M02 isolated API ' + scenario;
            const { withPostgresTarget } = require('./fixtures/m02-target');
            const result = await withPostgresTarget(prisma, data, port, async () => {
                const { run } = require('./api-m02-scenario');
                return run(scenario);
            });
            console.log(JSON.stringify(result));
            return;
        }
        if (!storageOnly) {
            console.log('PostgreSQL account integrity passed', await require('./account-integrity-check').verifyAccountIntegrity(prisma, { postgresql: true }));
        }
        stage = 'dual-control transitions';
        await require('./admin-dual-control-transition-fixture').verifyDualControlTransitions(prisma, { concurrentTransactions: true });
        console.log('PostgreSQL dual-control transition isolation and concurrent state preservation passed.');
        stage = 'billing receipt concurrency';
        await require('./billing-receipt-transition-fixture').verifyBillingReceiptConcurrency(prisma);
        console.log('PostgreSQL matching billing deliveries converged on one persisted receipt.');
        if (storageOnly) return;
        stage = 'HTTP tenant boundaries';
        await require('./api-tenant-runtime-check').verifyApiTenantBoundaries(prisma);
        stage = 'email integrity and reindex';
        await require('./email-integrity-fixture').verifyIntegrityFixture(prisma, { postgresql: true });
        console.log('PostgreSQL email integrity, collision refusal, and transactional reindex fixture passed.');
        stage = 'before rotation authentication fixture';
        const { encryptEmail, decryptEmail, encryptAtRest, decryptAtRestVerified, hashEmailLookup, hashEmailLookupWithPepper } = require('../lib/security');
        const { encryptTwoFactorSecret, decryptTwoFactorSecret, generateBase32Secret, generateTotpCode, hashRecoveryCodes } = require('../lib/twoFactor');
        const { hashAuthVerifier, hashRecoveryVerifier, verifyAuthVerifier } = require('../lib/secretHash');
        const { createApp } = require('../server');
        const email = 'rotation-fixture@example.test';
        const verifier = generateSecret();
        const recoveryVerifier = generateSecret();
        const totp = generateBase32Secret();
        const recoveryCode = 'KJ36-NW7M';
        const wrapped = generateSecret();
        const user = await prisma.user.create({ data: {
            emailEncrypted: encryptEmail(email), emailLookupHash: hashEmailLookup(email),
            passwordHash: hashAuthVerifier(verifier), recoveryHash: hashRecoveryVerifier(recoveryVerifier),
            kdfMaterial: { create: {
                kdfSalt: generateSecret(), argon2MemoryKib: 1024, argon2Iterations: 1, argon2Parallelism: 1,
                vaultKeyWrappedByMaster: wrapped, masterWrapNonce: randomBytes(12).toString('base64'),
                vaultKeyWrappedByRecovery: generateSecret(), recoveryWrapNonce: randomBytes(12).toString('base64'),
            } },
            twoFactor: { create: {
                isEnabled: true, secretEncrypted: encryptTwoFactorSecret(totp), pendingSecretEncrypted: encryptTwoFactorSecret(totp),
                recoveryCodesHashJson: JSON.stringify(hashRecoveryCodes([recoveryCode])),
            } },
        } });
        check(!user.passwordHash.includes('pver='), 'Initial hash must be unversioned.');
        const monitoredEmail = 'legacy-index-fixture@example.test';
        await prisma.breachMonitoredEmail.create({ data: {
            userId: user.id, email: encryptEmail(monitoredEmail),
            emailLookupHash: hashEmailLookupWithPepper(monitoredEmail, process.env.EMAIL_LOOKUP_LEGACY_PEPPERS),
        } });
        const opaque = generateSecret();
        const item = await prisma.vaultPassword.create({ data: {
            userId: user.id, siteEncrypted: opaque, siteNonce: generateSecret(),
            usernameEncrypted: generateSecret(), usernameNonce: generateSecret(),
            passwordEncrypted: generateSecret(), passwordNonce: generateSecret(),
            folder: encryptAtRest('Fixture folder', 'vault.folder'),
        } });
        const orgId = 'rotation-org-fixture';
        const legacyMetadata = randomBytes(40).toString('base64');
        const legacyOrg = await prisma.organization.create({ data: {
            name: encryptAtRest('Legacy fixture', 'orgs.organization_name'),
            slug: 'legacy-metadata-fixture',
            encryptedPrivateMetadata: legacyMetadata,
            createdByUserId: user.id,
        } });
        const adminContext = 'orgs.admin_secret.' + orgId + '.scim_token';
        const adminRaw = generateSecret();
        const initialAdmin = encryptAtRest(adminRaw, adminContext);
        const org = await prisma.organization.create({ data: {
            id: orgId, name: encryptAtRest('Rotation fixture', 'orgs.organization_name'), slug: 'rotation-fixture',
            encryptedPrivateMetadata: encryptAtRest(JSON.stringify({
                adminSecretStore: { legacy: { purpose: 'scim_token', encryptedSecret: initialAdmin } },
            }), 'orgs.organization_private_metadata'),
            createdByUserId: user.id,
        } });
        await prisma.adminSecretReference.create({ data: {
            id: 'fixture-secret', organizationId: org.id, purpose: 'scim_token', encryptedSecret: initialAdmin,
        } });

        server = createApp().listen(0, '127.0.0.1');
        await new Promise((resolve, reject) => server.once('listening', resolve).once('error', reject));
        const origin = 'http://127.0.0.1:' + server.address().port;
        async function http(endpoint, data, cookies = '', csrf = '') {
            return fetch(origin + '/api/auth/' + endpoint, {
                method: data ? 'POST' : 'GET',
                headers: { 'X-Device-ID': 'rotation-fixture-device',
                    ...(data ? { 'Content-Type': 'application/json' } : {}), ...(cookies ? { Cookie: cookies } : {}),
                    ...(csrf ? { 'X-CSRF-Token': csrf } : {}) },
                body: data ? JSON.stringify(data) : undefined,
            });
        }
        async function challenge() {
            const result = await http('login', { email, password: verifier });
            check(result.status === 200, 'Password verification did not issue a challenge.');
            const { challengeId, requiresTwoFactor } = await result.json();
            check(requiresTwoFactor && challengeId, 'Two-factor challenge was missing.');
            return challengeId;
        }
        const oldChallenge = await challenge();
        const oldLogin = await http('login/2fa-verify', { challengeId: oldChallenge, code: generateTotpCode(totp) });
        check(oldLogin.status === 200, 'Initial TOTP login did not succeed.');
        const oldCookies = oldLogin.headers.getSetCookie().map(cookie => cookie.split(';')[0]).join('; ');
        check((await http('csrf', undefined, oldCookies)).status === 200, 'Initial authenticated session was missing.');
        const outstanding = await challenge();
        const beforeUser = await prisma.user.findUnique({ where: { id: user.id } });
        const beforeTwoFactor = await prisma.userTwoFactor.findUnique({ where: { userId: user.id } });

        stage = 'cooldown namespace check';
        const { rotateServerSecrets } = require('../lib/secretRotation');
        const proposed = { nextSecrets: next, pepperVersion: 'fixture-v2', atRestGeneration: 'fixture-v2', apply: true };
        const bucket = randomBytes(32).toString('hex');
        const expiry = Date.now() + 60_000;
        await prisma.$executeRaw`INSERT INTO auth_attempts (bucket,count,tier,until_ms,expires_ms,revision)
            VALUES (${bucket}, 1, 1, ${expiry}, ${expiry}, 'fixture')`;
        await assert.rejects(rotateServerSecrets(prisma, { ...proposed, adoptThrottle: true }), /unexpired authentication cooldown namespace/);
        await prisma.$executeRaw`DELETE FROM auth_attempts WHERE bucket = ${bucket}`;
        stage = 'protected share namespace check';
        const share = await prisma.secretShareLink.create({ data: {
            userId: user.id, token: generateSecret(), itemLabel: 'Fixture', encryptedPayload: generateSecret(),
            payloadNonce: generateSecret(), accessCodeHash: 'fixture', expiresAt: new Date(expiry),
        } });
        await assert.rejects(rotateServerSecrets(prisma, { ...proposed, adoptHumanCode: true }), /unexpired code-protected share namespace/);
        await prisma.secretShareLink.delete({ where: { id: share.id } });
        console.log('Dedicated key adoption refused while existing cooldown or share state was live.');

        stage = 'rotation and backup checks';
        const backup = path.join(scratch, 'rehearsal.dump');
        run(executable('pg_dump'), ['--format=custom', '--no-owner', '-f', backup, database]);
        const checksum = createHash('sha256').update(fs.readFileSync(backup)).digest('hex');
        run(executable('pg_restore'), ['--no-owner', '--no-privileges', '--exit-on-error', '-d', restored, backup]);
        const restoredCount = run(executable('psql'), ['-d', restored, '-Atc', 'SELECT count(*) FROM "User"']);
        check(restoredCount.trim() === '1', 'Restored backup user count should match.');

        const script = path.resolve(__dirname, '../scripts/rotate-server-secrets.js');
        const dry = [script, '--expected-host', '127.0.0.1', '--expected-port', String(port), '--expected-database', database];
        const apply = [...dry, '--apply', '--confirm-offline-and-backup-restore', '--backup', backup,
            '--backup-sha256', checksum, '--pg-restore', executable('pg_restore')];
        const planned = JSON.parse(run(process.execPath, dry, { stage: 'dry run' }));
        check(!planned.apply && planned.pendingPasswordVerifiers === 1, 'Expected a dry run with one pending verifier.');
        check(planned.data.breachMonitoredEmail.legacyLookupMatches === 1, 'Expected one legacy email index dependency.');
        check((await prisma.user.findUnique({ where: { id: user.id } })).emailEncrypted === beforeUser.emailEncrypted, 'Dry run modified existing email.');
        const wrongChecksum = apply.map(argument => argument === checksum ? '0'.repeat(64) : argument);
        run(process.execPath, wrongChecksum, { stage: 'backup checksum rejection', status: 1 });

        await prisma.$transaction(async tx => {
            await tx.$executeRawUnsafe('LOCK TABLE "User" IN ROW SHARE MODE');
            run(process.execPath, apply, { stage: 'concurrent connection refusal', status: 1 });
        }, { timeout: 15_000 });
        check((await http('csrf', undefined, oldCookies)).status === 200, 'Concurrent lock refusal invalidated a session.');

        await prisma.userTwoFactor.update({ where: { userId: user.id }, data: { pendingSecretEncrypted: 'damaged fixture ciphertext' } });
        run(process.execPath, apply, { stage: 'transaction rollback', status: 1 });
        check((await prisma.user.findUnique({ where: { id: user.id } })).emailEncrypted === beforeUser.emailEncrypted, 'Partial rotation did not roll back.');
        check((await http('csrf', undefined, oldCookies)).status === 200, 'Rollback invalidated a session.');
        await prisma.userTwoFactor.update({ where: { userId: user.id }, data: { pendingSecretEncrypted: beforeTwoFactor.pendingSecretEncrypted } });
        await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
        server = undefined;

        const result = JSON.parse(run(process.execPath, apply, { stage: 'credential rotation' }));
        check(result.sessionChanges.userSessions === 1 && result.sessionChanges.loginTwoFactorChallenge === 1, 'Expected one revoked session and one expired challenge.');
        const retry = JSON.parse(run(process.execPath, apply, { stage: 'idempotent rotation' }));
        check(Object.values(retry.data).every(row => !row.changedFields) && !retry.sessionChanges.userSessions, 'Re-running rotation changed completed records.');
        for (const name of rotated) process.env[name] = next[name];
        process.env.DATA_AT_REST_KEY_VERSION = 'fixture-v2';
        process.env.AUTH_VERIFIER_PEPPER_VERSION = 'fixture-v2';
        process.env.AUTH_VERIFIER_PEPPER_PREVIOUS_VERSION = 'fixture-v1';
        process.env.AUTH_VERIFIER_LEGACY_PEPPERS = previousPepper;
        process.env.SECRET_LEGACY_UNTIL = new Date(Date.now() + 60_000).toISOString();

        const afterUser = await prisma.user.findUnique({ where: { id: user.id }, include: { kdfMaterial: true, twoFactor: true } });
        const afterItem = await prisma.vaultPassword.findUnique({ where: { id: item.id } });
        const afterOrg = await prisma.organization.findUnique({ where: { id: org.id } });
        const afterLegacyOrg = await prisma.organization.findUnique({ where: { id: legacyOrg.id } });
        check(decryptAtRestVerified(afterLegacyOrg.encryptedPrivateMetadata, 'orgs.organization_private_metadata') === legacyMetadata, 'Legacy organization payload changed.');
        const afterAdmin = await prisma.adminSecretReference.findUnique({ where: { id: 'fixture-secret' } });
        check(afterUser.emailEncrypted !== beforeUser.emailEncrypted && decryptEmail(afterUser.emailEncrypted) === email, 'Email was not re-encrypted correctly.');
        check(afterUser.updatedAt.getTime() === beforeUser.updatedAt.getTime() && afterUser.emailLookupHash === beforeUser.emailLookupHash, 'User timestamp or lookup changed.');
        check(afterUser.kdfMaterial.vaultKeyWrappedByMaster === wrapped && afterItem.siteEncrypted === opaque, 'Client vault encryption material changed.');
        check(afterItem.folder.startsWith('enc:v1:fixture-v2$') && decryptAtRestVerified(afterItem.folder, 'vault.folder') === 'Fixture folder', 'Folder ciphertext could not be opened.');
        check(afterUser.twoFactor.lastUsedStep === beforeTwoFactor.lastUsedStep && decryptTwoFactorSecret(afterUser.twoFactor.secretEncrypted) === totp, 'TOTP replay state or seed changed.');
        const nested = JSON.parse(decryptAtRestVerified(afterOrg.encryptedPrivateMetadata, 'orgs.organization_private_metadata'));
        check(decryptAtRestVerified(nested.adminSecretStore.legacy.encryptedSecret, adminContext) === adminRaw
            && decryptAtRestVerified(afterAdmin.encryptedSecret, adminContext) === adminRaw, 'Nested or table admin secret could not be opened.');

        stage = 'post-rotation authentication';
        server = createApp().listen(Number(new URL(origin).port), '127.0.0.1');
        await new Promise((resolve, reject) => server.once('listening', resolve).once('error', reject));
        check((await http('csrf', undefined, oldCookies)).status === 401, 'Prior session remained valid.');
        check((await http('login/2fa-verify', { challengeId: outstanding, recoveryCode })).status === 400, 'Prior challenge remained valid.');
        const freshChallenge = await challenge();
        const recoveryChallenge = await challenge();
        const now = Date.now();
        const postRotationStep = Math.max(Math.floor(now / 30_000), beforeTwoFactor.lastUsedStep + 1);
        const postRotationCode = generateTotpCode(totp, postRotationStep * 30_000);
        const fresh = await http('login/2fa-verify', { challengeId: freshChallenge, code: postRotationCode });
        check(fresh.status === 200, 'TOTP sign-in using the original enrollment failed after key rotation and restart.');
        const replay = await http('login/2fa-verify', { challengeId: recoveryChallenge, code: postRotationCode });
        check(replay.status === 400 && (await replay.json()).code === 'TOTP_ALREADY_USED', 'TOTP replay was not rejected with a distinct reason.');
        const recoveryLogin = await http('login/2fa-verify', { challengeId: recoveryChallenge, recoveryCode });
        check(recoveryLogin.status === 200, 'Recovery-code login failed after rotation.');
        const recoveryReuse = await http('login/2fa-verify', { challengeId: await challenge(), recoveryCode });
        check(recoveryReuse.status === 400 && (await recoveryReuse.json()).code === 'TWO_FACTOR_CODE_INVALID', 'Recovery-code reuse was not rejected.');
        const prelogin = await http('prelogin', { email });
        check(prelogin.status === 200 && (await prelogin.json()).authSalt, 'Prelogin did not resolve the migrated identity.');
        const accountRecovery = await http('recovery/unlock', { email, recoverySecret: recoveryVerifier });
        check(accountRecovery.status === 200 && (await accountRecovery.json()).recoveryResetChallengeId, 'Account recovery did not resolve the migrated identity.');
        const newCookies = fresh.headers.getSetCookie().map(cookie => cookie.split(';')[0]).join('; ');
        const csrf = await http('csrf', undefined, newCookies);
        check(csrf.status === 200, 'New session and CSRF flow did not work.');
        const { csrfToken } = await csrf.json();
        const oldSessionCookie = newCookies.split('; ').find(entry => entry.startsWith('zk_sid='));
        const renewedCookie = oldSessionCookie + '; zk_csrf=' + encodeURIComponent(csrfToken);
        check((await http('session/status', undefined, renewedCookie)).status === 204, 'The active session was not confirmed.');
        const beforeUpgrade = (await prisma.user.findUnique({ where: { id: user.id } })).passwordHash;
        assert.equal(beforeUpgrade, beforeUser.passwordHash);
        assert.equal((await http('verifier/upgrade', { authSecret: generateSecret() }, renewedCookie, csrfToken)).status, 400);
        assert.equal((await prisma.user.findUnique({ where: { id: user.id } })).passwordHash, beforeUpgrade);
        const upgrades = await Promise.all([
            http('verifier/upgrade', { authSecret: verifier }, renewedCookie, csrfToken),
            http('verifier/upgrade', { authSecret: verifier }, renewedCookie, csrfToken),
        ]);
        assert.ok(upgrades.every(response => response.status === 200));
        const upgradeResults = await Promise.all(upgrades.map(response => response.json()));
        assert.equal(upgradeResults.filter(result => result.upgraded).length, 1);
        assert.ok(upgradeResults.every(result => result.current === true));
        const renewed = await http('session/rotate', {}, renewedCookie, csrfToken);
        check(renewed.status === 200, 'Session renewal did not succeed.');
        const issuedCookies = renewed.headers.getSetCookie().map(cookie => cookie.split(';')[0]).join('; ');
        const csrfBeforeLogout = await http('csrf', undefined, issuedCookies);
        check(csrfBeforeLogout.status === 200, 'Renewed session was invalid.');
        const { csrfToken: logoutToken } = await csrfBeforeLogout.json();
        const issuedSessionCookie = issuedCookies.split('; ').find(entry => entry.startsWith('zk_sid='));
        const logout = await http('logout', {}, issuedSessionCookie + '; zk_csrf=' + encodeURIComponent(logoutToken), logoutToken);
        check(logout.status === 200 && (await http('csrf', undefined, issuedCookies)).status === 401, 'Logout did not revoke the session.');
        const newHash = (await prisma.user.findUnique({ where: { id: user.id } })).passwordHash;
        check(newHash.endsWith('$pver=fixture-v2'), 'The authenticated verifier upgrade did not save the current generation.');
        process.env.SECRET_LEGACY_UNTIL = new Date(Date.now() - 1000).toISOString();
        check(await verifyAuthVerifier(verifier, newHash) && !(await verifyAuthVerifier(verifier, beforeUser.passwordHash)),
            'Expired previous pepper remained usable or the new verifier failed.');

        const final = JSON.parse(run(process.execPath, dry, { stage: 'old material retirement', status: 1 }).trim() || '{}');
        assert.equal(Object.keys(final).length, 0);
        console.log('PostgreSQL backup restore and checksum, read-only preview, concurrent lock refusal, rollback, key rotation, retry, authenticated login, session invalidation, renewal and logout, CSRF, verifier migration, TOTP replay, and recovery passed.');

        stage = 'independent rotation with unresolved email';
        await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
        server = undefined;
        const untouchedUser = await prisma.user.update({
            where: { id: user.id }, data: { emailEncrypted: 'fixture unreadable envelope' },
        });
        const independentKeys = ['JWT_SECRET', 'DATA_AT_REST_KEY', 'TWO_FACTOR_ENCRYPTION_KEY'];
        for (const name of independentKeys) process.env['ROTATION_NEXT_' + name] = generateSecret();
        process.env.ROTATION_NEXT_DATA_AT_REST_KEY_VERSION = 'fixture-v3';
        const args = ['--stage', 'independent'];
        const preview = JSON.parse(run(process.execPath, [...dry, ...args], { stage: 'independent dry run' }));
        assert.equal(preview.emailIntegrity, null);
        assert.ok(!('user' in preview.data));
        const switched = JSON.parse(run(process.execPath, [...apply, ...args], { stage: 'independent apply' }));
        assert.equal(switched.data.userTwoFactor.changedFields, 2);
        assert.equal(switched.data.vaultPassword.changedFields, 1);
        const persisted = await prisma.user.findUnique({ where: { id: user.id } });
        assert.equal(persisted.emailEncrypted, untouchedUser.emailEncrypted);
        assert.equal(persisted.emailLookupHash, untouchedUser.emailLookupHash);
        assert.equal(persisted.passwordHash, untouchedUser.passwordHash);
        for (const name of independentKeys) process.env[name] = process.env['ROTATION_NEXT_' + name];
        process.env.DATA_AT_REST_KEY_VERSION = 'fixture-v3';
        const independentVault = await prisma.vaultPassword.findUnique({ where: { id: item.id } });
        const independentTotp = await prisma.userTwoFactor.findUnique({ where: { userId: user.id } });
        assert.equal(decryptAtRestVerified(independentVault.folder, 'vault.folder'), 'Fixture folder');
        assert.equal(decryptTwoFactorSecret(independentTotp.secretEncrypted), totp);
        assert.equal(independentVault.siteEncrypted, opaque);
        console.log('Independent PostgreSQL rotation passed with deliberately unreadable email left intact.');

        stage = 'identity-only compatibility gate';
        process.env.ROTATION_NEXT_EMAIL_ENCRYPTION_KEY = generateSecret();
        process.env.ROTATION_NEXT_EMAIL_ENCRYPTION_KEY_VERSION = 'fixture-email-v3';
        process.env.ROTATION_NEXT_AUTH_VERIFIER_PEPPER = generateSecret();
        process.env.ROTATION_NEXT_AUTH_VERIFIER_PEPPER_VERSION = 'identity-v3';
        const identity = ['--stage', 'identity'];
        run(process.execPath, [...apply, ...identity], { stage: 'refusing unreadable identity', status: 1 });
        assert.equal((await prisma.user.findUnique({ where: { id: user.id } })).emailEncrypted, untouchedUser.emailEncrypted);
        await prisma.user.update({ where: { id: user.id }, data: { emailEncrypted: afterUser.emailEncrypted } });
        process.env.SECRET_LEGACY_UNTIL = new Date(Date.now() + 60_000).toISOString();
        const identityResult = JSON.parse(run(process.execPath, [...apply, ...identity], { stage: 'isolated identity-only apply' }));
        assert.ok(identityResult.emailIntegrity);
        assert.ok(identityResult.data.user.changedFields === 1);
        const taggedEmail = (await prisma.user.findUnique({ where: { id: user.id } })).emailEncrypted;
        assert.ok(taggedEmail.startsWith('email:v1:fixture-email-v3$'));
        process.env.EMAIL_ENCRYPTION_KEY = process.env.ROTATION_NEXT_EMAIL_ENCRYPTION_KEY;
        process.env.EMAIL_ENCRYPTION_KEY_VERSION = 'fixture-email-v3';
        assert.equal(decryptEmail(taggedEmail), email);
        assert.deepEqual(identityResult.sessionChanges, {});
        assert.equal((await prisma.vaultPassword.findUnique({ where: { id: item.id } })).folder, independentVault.folder);
        assert.equal((await prisma.userTwoFactor.findUnique({ where: { userId: user.id } })).secretEncrypted, independentTotp.secretEncrypted);
        console.log('Identity-only PostgreSQL stage refused unresolved records and preserved already-rotated fields.');
    } finally {
        try {
            if (server) await new Promise(resolve => server.close(resolve));
            if (prisma) await prisma.$disconnect();
        } finally {
            try {
                if (started || fs.existsSync(path.join(data, 'postmaster.pid'))) {
                    run(executable('pg_ctl'), ['-D', data, '-m', 'fast', '-w', 'stop'], { silent: true, stage: 'stopping the disposable cluster' });
                }
            } finally { delete process.env.PGPASSWORD; }
        }
    }
}

main().catch(error => {
    if (error instanceof QualificationBlocked) {
        outcome = { ...outcome, reason: error.reason };
        console.error(error.message);
        process.exitCode = 2;
        return;
    }
    const allowed = /^(?:Provide |Unexpected result from |Initial |Password |Two-factor |Restored |Expected |Dry run |Partial |Rollback |Re-running |Email |User |Client |Folder |TOTP |Nested |Prior |Recovery-code |New |The verified |Expired |Concurrent |Session |Renewed |Logout |Legacy organization |Prelogin |Account recovery |The protected backup account snapshot differs |Account identity registry permissions or constraints )/;
    const safeCode = /^(?:P\d{4}|ERR_ASSERTION)$/.test(error.code || '') ? ' [' + error.code + ']' : '';
    const fixtureLine = /(?:postgresql-account-registry-fixture|account-integrity-check|email-integrity-fixture|secret-rotation-postgresql-check|(?:api-)?m02-[a-z-]+)\.js:\d+/.exec(error.stack || '')?.[0];
    console.error('Secret rotation rehearsal stopped at ' + stage + safeCode + (fixtureLine ? ' (' + fixtureLine + ')' : '') + '. ' + (allowed.test(error.message) ? error.message : 'Check fixture availability and schema.'));
    process.exitCode = 1;
}).finally(() => {
    if (outcome) fs.writeFileSync(path.join(scratch, 'qualification-result.json'), JSON.stringify({ ...outcome, stage,
        status: process.exitCode === 2 ? 'blocked' : process.exitCode ? 'failed' : 'passed' }, null, 2), { flag: 'wx' });
}).catch(() => {
    console.error('Could not preserve the qualification result.');
    process.exitCode = 1;
});
