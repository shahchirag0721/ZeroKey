import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import contract from '../../backend/tests/browser-qualification-contract.cjs';

const aliases = { smoke: 'release-smoke', browser: 'browser-lifecycle', 'recovery-kit': 'browser-recovery-kit', backup: 'browser-backup' };

export function verifyReceipt(directory, { inventory, readback, mode, engine, seconds, commit }) {
    const name = aliases[mode] ?? mode;
    const workload = contract.selectWorkload({ [name]: seconds });
    assert.ok(workload?.receipt && ['rust', 'esm'].includes(readback));
    if (workload.browser) contract.checkBrowserCapability(workload, engine);
    const result = JSON.parse(readFileSync(join(directory, 'qualification-result.json'), 'utf8'));
    assert.equal(result.status, 'passed');
    assert.equal(result.sourceCommit, commit);
    assert.equal(result.sourceModified, false, 'A patched or unknown checkout cannot qualify the named commit.');
    assert.equal(result.releaseInventorySha256, inventory);
    assert.equal(result.releaseVariant, readback === 'rust' ? 'candidate' : 'rollback');
    assert.equal(result.workload, name);
    assert.equal(result.engine, workload.browser ? engine : null);
    assert.equal(result.requestedSeconds, workload.seconds);
    assert.equal(result.receipt, workload.receipt);
    const bytes = readFileSync(join(directory, workload.receipt));
    assert.equal(result.receiptSha256, createHash('sha256').update(bytes).digest('hex'));
    const report = JSON.parse(bytes.toString('utf8'));
    contract.verifyWorkloadEvidence(workload, report, result);
    if (name === 'release-smoke') assert.equal(report.readbackDocumentCspHeaders, true);
    if (name === 'browser-backup') assert.equal(report.encryptedExportAndDecryption, true);
    if (name === 'browser-lifecycle' || name === 'browser-recovery-kit') {
        assert.equal(report.documentWasmBlocked, true);
        assert.equal(report.websiteReadback, readback);
        assert.deepEqual(report.vaultRestore, { envelopeVersions: [2, 1], decryptedAfterFreshMfa: true });
        assert.equal(report.finalFreshMfaLoginAndDecryption, true);
        if (name === 'browser-recovery-kit') {
            assert.equal(report.recoveredWithOfflineReaderKeys, true);
            assert.equal(report.rejectedWrongKitAndPassphrase, true);
        }
    }
    return result;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
    try {
        const [, , directory, inventory, readback, mode, engine, seconds] = process.argv;
        const commit = execFileSync('git', ['rev-parse', '--verify', 'HEAD'], { encoding: 'utf8' }).trim();
        verifyReceipt(directory, { inventory, readback, mode, engine, seconds, commit });
    } catch {
        console.error('Qualification receipt verification failed. Preserve the original fixture directory for review.');
        process.exitCode = 1;
    }
}
