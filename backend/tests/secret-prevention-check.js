const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { generateSecret, redactSensitiveText } = require('../lib/secretSecurity');

const root = path.resolve(__dirname, '../..');
const guard = path.join(root, 'scripts', 'secret-guard.cjs');
const value = generateSecret();
const env = { ...process.env, AUTH_VERIFIER_PEPPER: value };
const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'zerokey-secret-guard-'));

function run(binary, args, expected) {
    const result = spawnSync(binary, args, { cwd: directory, env, encoding: 'utf8', windowsHide: true });
    const operation = binary === 'git' ? 'git ' + args[0] : 'scanner';
    assert.equal(result.status, expected, operation + ' did not return the expected status.');
    assert.ok(!(result.stdout + result.stderr).includes(value), 'Guard output contained the canary.');
}

try {
    // The guard also reads its own checkout's dotenv files. Exercise every
    // mode from a disposable checkout so this fixture never reads owner configuration.
    fs.mkdirSync(path.join(directory, 'scripts'));
    fs.mkdirSync(path.join(directory, 'backend', 'lib'), { recursive: true });
    fs.mkdirSync(path.join(directory, 'frontend'));
    fs.copyFileSync(guard, path.join(directory, 'scripts', 'secret-guard.cjs'));
    for (const file of ['secretSecurity.js', 'securityAlertSigning.js']) {
        fs.copyFileSync(path.join(root, 'backend', 'lib', file), path.join(directory, 'backend', 'lib', file));
    }

    const previous = process.env.AUTH_VERIFIER_PEPPER;
    process.env.AUTH_VERIFIER_PEPPER = value;
    try {
        const masked = redactSensitiveText('failure ' + value + ' at account-test@example.test with Bearer some-value');
        assert.ok(!masked.includes(value) && !masked.includes('account-test@example.test') && !masked.includes('some-value'));
        assert.equal(redactSensitiveText({ password: value }), '[redacted]');
    } finally {
        if (previous === undefined) delete process.env.AUTH_VERIFIER_PEPPER;
        else process.env.AUTH_VERIFIER_PEPPER = previous;
    }
    run(process.execPath, ['scripts/secret-guard.cjs', 'bundle', directory], 0);
    fs.writeFileSync(path.join(directory, 'bundle.js'), 'export const value = ' + JSON.stringify(value));
    run(process.execPath, ['scripts/secret-guard.cjs', 'bundle', directory], 1);
    fs.writeFileSync(path.join(directory, 'bundle.js'), 'export const value = 1;');
    fs.writeFileSync(path.join(directory, 'bundle.js.map'), '{}');
    run(process.execPath, ['scripts/secret-guard.cjs', 'bundle', directory], 1);
    fs.unlinkSync(path.join(directory, 'bundle.js.map'));

    run('git', ['init', '--quiet'], 0);
    fs.writeFileSync(path.join(directory, 'bundle.js'), 'export const value = ' + JSON.stringify(value));
    run('git', ['add', 'bundle.js'], 0);
    fs.writeFileSync(path.join(directory, 'bundle.js'), 'export const value = 1;');
    run(process.execPath, ['scripts/secret-guard.cjs', 'staged'], 1);
    run('git', ['add', 'bundle.js'], 0);
    run(process.execPath, ['scripts/secret-guard.cjs', 'staged'], 0);
    console.log('Secret guard canaries passed for staged blobs, compiled assets, source maps, and redaction.');
} finally {
    if (path.dirname(directory) === os.tmpdir() && path.basename(directory).startsWith('zerokey-secret-guard-')) {
        fs.rmSync(directory, { recursive: true, force: true });
    }
}
