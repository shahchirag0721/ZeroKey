// CLI failures must happen before the fixture creates a database or a working directory.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { existsSync } = require('node:fs');
const { join, resolve } = require('node:path');
const { spawnSync } = require('node:child_process');
const test = require('node:test');

const root = resolve(__dirname, '../..');
const launcher = join(__dirname, 'secret-rotation-postgresql-check.js');
const scratch = join(root, 'runtime', 'm02-local-smoke-' + randomUUID());
const tools = join(root, 'runtime', 'm02-aligned-example');
const args = ['--pg-bin', join(scratch, 'missing-pg'), '--schema-dir', join(root, 'database/postgresql'),
    '--scratch', scratch, '--aligned-tools', tools];
function shouldReject(flags) {
    const result = spawnSync(process.execPath, [launcher, ...args, ...flags], {
        cwd: root, encoding: 'utf8', timeout: 15000, windowsHide: true,
    });
    assert.ifError(result.error);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /stopped at setup \[ERR_ASSERTION\]/);
    assert.equal(existsSync(scratch), false);
}
test('aligned preview requires HTTP smoke and rejects duplicate tools', () => {
    shouldReject(['--browser-lifecycle']);
    shouldReject(['--release-smoke', '--aligned-tools', tools]);
});
test('aligned smoke cannot select additional database-only workloads', () => {
    for (const mode of ['stores', 'registry', 'profile', 'profile-race', 'profile-repeat']) {
        shouldReject(['--release-smoke', '--' + mode + '-only']);
    }
});

test('aligned HTTP evidence binds the requested variant to the served entry point', () => {
    const { verifyWorkloadEvidence } = require('./browser-qualification-contract.cjs');
    const { graphs } = require('../../docs/security/zerokey-v2-milestone-02/ALIGNED_RESULTS.json');
    const expected = { releaseVariant: 'rollback', entryHtmlSha256: 'a'.repeat(64) };
    const report = { ...expected, previewSource: 'aligned-tools', readbackDocumentCspHeaders: true,
        runtimeLockSha256: graphs['runtime-backend'].lockSHA256, previewLockSha256: graphs.frontend.lockSHA256, htmlRoutes: 5,
        protectedRoutes: 6, missingAssetStatus: 404, verifiedModuleHashes: 11 };
    const check = change => verifyWorkloadEvidence({ name: 'release-smoke' }, { ...report, ...change }, expected);
    check({});
    for (const change of [{ releaseVariant: 'candidate' }, { entryHtmlSha256: 'd'.repeat(64) },
        { previewSource: undefined }, { entryHtmlSha256: undefined }, { readbackDocumentCspHeaders: false },
        { runtimeLockSha256: undefined }, { previewLockSha256: undefined },
        { runtimeLockSha256: 'b'.repeat(64) }, { previewLockSha256: 'c'.repeat(64) }]) {
        assert.throws(() => check(change), { code: 'ERR_ASSERTION' });
    }
});
