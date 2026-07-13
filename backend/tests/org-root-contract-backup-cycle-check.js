const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

async function pathExists(targetPath) {
    try {
        await fs.access(targetPath);
        return true;
    } catch (_error) {
        return false;
    }
}

async function runNodeScript(scriptPath, args, options = {}) {
    const cwd = options.cwd || process.cwd();
    const env = { ...process.env, ...(options.env || {}) };
    return await new Promise((resolve, reject) => {
        const child = spawn(process.execPath, [scriptPath, ...args], {
            cwd,
            env,
            stdio: ['ignore', 'pipe', 'pipe'],
        });
        const stdoutChunks = [];
        const stderrChunks = [];
        child.stdout.on('data', (chunk) => stdoutChunks.push(chunk));
        child.stderr.on('data', (chunk) => stderrChunks.push(chunk));
        child.on('error', reject);
        child.on('exit', (code) => {
            resolve({
                code: Number(code || 0),
                stdout: Buffer.concat(stdoutChunks).toString('utf8'),
                stderr: Buffer.concat(stderrChunks).toString('utf8'),
            });
        });
    });
}

async function run() {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'org-root-contract-backup-check-'));
    const storeDir = path.join(tmpRoot, 'store');
    const backupDir = path.join(tmpRoot, 'backups');
    const reportPath = path.join(tmpRoot, 'report.json');
    const orgId = 'org_backup_cycle_test';
    const storeFilePath = path.join(storeDir, `${orgId}.ndjson`);

    try {
        await fs.mkdir(storeDir, { recursive: true });
        await fs.mkdir(backupDir, { recursive: true });

        const sampleRecord = JSON.stringify({
            v: 1,
            kind: 'zerokey-org-key-transparency-root-anchor-record-v1',
            organizationId: orgId,
            recordId: 'record-1',
            writtenAt: '2026-05-21T00:00:00.000Z',
            anchor: {
                index: 1,
                rootHash: 'root_hash_1',
                previousRootHash: '',
                previousAnchorHash: '',
                source: 'external_anchor',
                memberId: 'member_1',
                actorMemberId: 'actor_1',
                keyPurpose: 'encryption',
                reason: 'test',
                logLength: 1,
                createdAt: '2026-05-21T00:00:00.000Z',
                anchorHash: 'anchor_hash_1',
            },
        });
        await fs.writeFile(storeFilePath, `${sampleRecord}\n`, 'utf8');

        const oldBackupA = path.join(backupDir, `${orgId}.20000101T000000Z.ndjson`);
        const oldBackupB = path.join(backupDir, `${orgId}.20000101T010000Z.ndjson`);
        const oldBackupC = path.join(backupDir, `${orgId}.20000101T020000Z.ndjson`);
        await fs.writeFile(oldBackupA, 'old-a\n', 'utf8');
        await fs.writeFile(oldBackupB, 'old-b\n', 'utf8');
        await fs.writeFile(oldBackupC, 'old-c\n', 'utf8');

        const scriptPath = path.resolve(__dirname, '../scripts/backup-org-root-contract-store.js');
        const result = await runNodeScript(scriptPath, [
            '--store-dir', storeDir,
            '--backup-dir', backupDir,
            '--retention-days', '1',
            '--max-backups-per-org', '2',
            '--json', reportPath,
        ]);

        assert.equal(result.code, 0, `backup script should pass.\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}`);
        assert.ok(result.stdout.includes('PASS: org root-contract backup completed'), 'backup script should print PASS summary');

        const reportRaw = await fs.readFile(reportPath, 'utf8');
        const report = JSON.parse(reportRaw);
        assert.ok(Number(report.copiedFileCount || 0) >= 1, 'report should indicate copied backup files');
        assert.ok(Array.isArray(report.prune), 'report should include prune outcome');
        assert.ok(report.prune.some((entry) => Number(entry.removed || 0) >= 1), 'prune outcome should remove old snapshots');

        const oldAExists = await pathExists(oldBackupA);
        const oldBExists = await pathExists(oldBackupB);
        const oldCExists = await pathExists(oldBackupC);
        assert.equal(oldAExists || oldBExists || oldCExists, false, 'old retention-expired backup snapshots should be pruned');

        const backupEntries = await fs.readdir(backupDir, { withFileTypes: true });
        const newSnapshots = backupEntries
            .filter((entry) => entry.isFile() && entry.name.startsWith(`${orgId}.`) && entry.name.endsWith('.ndjson'));
        assert.ok(newSnapshots.length >= 1, 'backup directory should contain at least one fresh snapshot');

        const manifestEntries = backupEntries
            .filter((entry) => entry.isFile() && entry.name.startsWith('manifest-') && entry.name.endsWith('.json'));
        assert.ok(manifestEntries.length >= 1, 'backup script should generate a manifest file');

        console.log('PASS: org root-contract backup first-cycle validation checks');
    } finally {
        await fs.rm(tmpRoot, { recursive: true, force: true }).catch(() => null);
    }
}

run().catch((error) => {
    console.error(`FAIL: ${error.stack || error.message}`);
    process.exitCode = 1;
});
