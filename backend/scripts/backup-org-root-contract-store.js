const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const {
    resolveStoreDirectory,
} = require('../org/v3/keyTransparencyExternalStore');

function sanitizeText(value, maxLength = 2048) {
    return String(value || '').trim().slice(0, maxLength);
}

function parsePositiveInt(value, fallback, min, max) {
    const parsed = Number.parseInt(String(value ?? ''), 10);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.max(min, Math.min(max, parsed));
}

function parseBooleanFlag(value) {
    const safe = sanitizeText(value, 32).toLowerCase();
    return safe === '1' || safe === 'true' || safe === 'yes' || safe === 'on';
}

function toTimestampCompact(isoValue = new Date().toISOString()) {
    return String(isoValue)
        .replace(/[-:]/g, '')
        .replace(/\.\d{3}Z$/, 'Z');
}

function sanitizeOrganizationIdFromFileName(fileName) {
    const safe = sanitizeText(path.basename(fileName), 240);
    if (!safe.endsWith('.ndjson')) return '';
    const orgId = safe.slice(0, -7);
    if (!orgId) return '';
    if (!/^[a-zA-Z0-9_\-:.]+$/.test(orgId)) return '';
    return orgId;
}

function parseArgs(argv) {
    const args = {
        storeDir: '',
        backupDir: sanitizeText(process.env.ORG_KEY_TRANSPARENCY_ROOT_CONTRACT_BACKUP_DIR, 2048)
            || path.resolve(__dirname, '../runtime/backups/org-key-transparency-root-contract'),
        retentionDays: parsePositiveInt(process.env.ORG_KEY_TRANSPARENCY_ROOT_CONTRACT_BACKUP_RETENTION_DAYS, 30, 1, 3650),
        maxBackupsPerOrg: parsePositiveInt(process.env.ORG_KEY_TRANSPARENCY_ROOT_CONTRACT_BACKUP_MAX_PER_ORG, 60, 1, 5000),
        orgId: '',
        dryRun: false,
        noPrune: false,
        pruneOnly: false,
        jsonPath: '',
    };

    for (let index = 0; index < argv.length; index += 1) {
        const value = sanitizeText(argv[index], 256);
        if (!value) continue;

        if (value === '--dry-run') {
            args.dryRun = true;
            continue;
        }
        if (value === '--no-prune') {
            args.noPrune = true;
            continue;
        }
        if (value === '--prune-only') {
            args.pruneOnly = true;
            continue;
        }
        if (value === '--store-dir') {
            const next = sanitizeText(argv[index + 1], 2048);
            if (!next) throw new Error('Missing value for --store-dir');
            args.storeDir = next;
            index += 1;
            continue;
        }
        if (value === '--backup-dir') {
            const next = sanitizeText(argv[index + 1], 2048);
            if (!next) throw new Error('Missing value for --backup-dir');
            args.backupDir = next;
            index += 1;
            continue;
        }
        if (value === '--retention-days') {
            const next = sanitizeText(argv[index + 1], 32);
            if (!next) throw new Error('Missing value for --retention-days');
            args.retentionDays = parsePositiveInt(next, args.retentionDays, 1, 3650);
            index += 1;
            continue;
        }
        if (value === '--max-backups-per-org') {
            const next = sanitizeText(argv[index + 1], 32);
            if (!next) throw new Error('Missing value for --max-backups-per-org');
            args.maxBackupsPerOrg = parsePositiveInt(next, args.maxBackupsPerOrg, 1, 5000);
            index += 1;
            continue;
        }
        if (value === '--org-id') {
            const next = sanitizeText(argv[index + 1], 240);
            if (!next) throw new Error('Missing value for --org-id');
            if (!/^[a-zA-Z0-9_\-:.]+$/.test(next)) {
                throw new Error('Invalid --org-id format');
            }
            args.orgId = next;
            index += 1;
            continue;
        }
        if (value === '--json') {
            const next = sanitizeText(argv[index + 1], 2048);
            if (!next) throw new Error('Missing value for --json');
            args.jsonPath = next;
            index += 1;
            continue;
        }
        if (value === '--prune') {
            const next = sanitizeText(argv[index + 1], 32);
            if (!next) throw new Error('Missing value for --prune');
            args.noPrune = !parseBooleanFlag(next);
            index += 1;
            continue;
        }
        if (value.startsWith('--')) {
            throw new Error(`Unknown flag: ${value}`);
        }
    }

    return args;
}

async function listStoreFiles(storeDir, targetOrgId = '') {
    try {
        const entries = await fs.readdir(storeDir, { withFileTypes: true });
        const files = [];
        for (const entry of entries) {
            if (!entry.isFile()) continue;
            const orgId = sanitizeOrganizationIdFromFileName(entry.name);
            if (!orgId) continue;
            if (targetOrgId && orgId !== targetOrgId) continue;
            const absolutePath = path.join(storeDir, entry.name);
            const stat = await fs.stat(absolutePath);
            files.push({
                orgId,
                fileName: entry.name,
                absolutePath,
                sizeBytes: stat.size,
                modifiedAt: stat.mtime.toISOString(),
            });
        }
        return files.sort((a, b) => a.fileName.localeCompare(b.fileName));
    } catch (error) {
        if (error && error.code === 'ENOENT') {
            return [];
        }
        throw error;
    }
}

async function sha256FileBase64Url(filePath) {
    const buffer = await fs.readFile(filePath);
    return crypto.createHash('sha256').update(buffer).digest('base64url');
}

async function ensureDirectory(directoryPath, dryRun) {
    if (dryRun) return;
    await fs.mkdir(directoryPath, { recursive: true });
}

function parseBackupFileName(fileName) {
    const safe = sanitizeText(fileName, 300);
    const match = safe.match(/^([a-zA-Z0-9_\-:.]+)\.(\d{8}T\d{6}Z)\.ndjson$/);
    if (!match) return null;
    return {
        orgId: match[1],
        timestamp: match[2],
    };
}

function parseCompactTimestamp(timestamp) {
    const match = String(timestamp || '').match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/);
    if (!match) return Number.NaN;
    const [, year, month, day, hour, minute, second] = match;
    return Date.parse(`${year}-${month}-${day}T${hour}:${minute}:${second}Z`);
}

async function listBackupFilesForOrg(backupDir, orgId) {
    try {
        const entries = await fs.readdir(backupDir, { withFileTypes: true });
        const backups = [];
        for (const entry of entries) {
            if (!entry.isFile()) continue;
            const parsed = parseBackupFileName(entry.name);
            if (!parsed || parsed.orgId !== orgId) continue;
            const fullPath = path.join(backupDir, entry.name);
            const stat = await fs.stat(fullPath);
            const createdTs = parseCompactTimestamp(parsed.timestamp);
            backups.push({
                orgId,
                fileName: entry.name,
                absolutePath: fullPath,
                sizeBytes: stat.size,
                timestamp: parsed.timestamp,
                createdAtEpochMs: Number.isFinite(createdTs) ? createdTs : stat.mtimeMs,
            });
        }
        backups.sort((a, b) => b.createdAtEpochMs - a.createdAtEpochMs);
        return backups;
    } catch (error) {
        if (error && error.code === 'ENOENT') {
            return [];
        }
        throw error;
    }
}

async function pruneBackupsForOrg({
    backupDir,
    orgId,
    retentionDays,
    maxBackupsPerOrg,
    dryRun,
}) {
    const backups = await listBackupFilesForOrg(backupDir, orgId);
    if (backups.length === 0) {
        return {
            orgId,
            scanned: 0,
            removed: 0,
            removedFiles: [],
            retained: 0,
        };
    }

    const now = Date.now();
    const retentionCutoff = now - (retentionDays * 24 * 60 * 60 * 1000);
    const removedFiles = [];
    let removed = 0;

    for (let index = 0; index < backups.length; index += 1) {
        const backup = backups[index];
        const overMaxCount = index >= maxBackupsPerOrg;
        const olderThanRetention = backup.createdAtEpochMs < retentionCutoff;
        if (!overMaxCount && !olderThanRetention) {
            continue;
        }
        removed += 1;
        removedFiles.push(backup.fileName);
        if (!dryRun) {
            await fs.rm(backup.absolutePath, { force: true });
        }
    }

    return {
        orgId,
        scanned: backups.length,
        removed,
        removedFiles,
        retained: backups.length - removed,
    };
}

async function writeJsonReport(jsonPath, payload) {
    const resolved = path.resolve(jsonPath);
    const directory = path.dirname(resolved);
    await fs.mkdir(directory, { recursive: true });
    await fs.writeFile(resolved, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
    return resolved;
}

async function run() {
    const args = parseArgs(process.argv.slice(2));
    const storeDir = resolveStoreDirectory({ storeDir: args.storeDir });
    const backupDir = path.resolve(args.backupDir);
    const nowIso = new Date().toISOString();
    const snapshotId = toTimestampCompact(nowIso);

    const result = {
        generatedAt: nowIso,
        snapshotId,
        dryRun: args.dryRun,
        pruneOnly: args.pruneOnly,
        noPrune: args.noPrune,
        storeDir,
        backupDir,
        retentionDays: args.retentionDays,
        maxBackupsPerOrg: args.maxBackupsPerOrg,
        orgId: args.orgId || null,
        copiedFileCount: 0,
        copiedTotalBytes: 0,
        copied: [],
        prune: [],
        manifestPath: '',
        jsonReportPath: '',
    };

    await ensureDirectory(backupDir, args.dryRun);
    const storeFiles = await listStoreFiles(storeDir, args.orgId);

    if (!args.pruneOnly) {
        for (const file of storeFiles) {
            const backupFileName = `${file.orgId}.${snapshotId}.ndjson`;
            const backupPath = path.join(backupDir, backupFileName);
            const sha256 = await sha256FileBase64Url(file.absolutePath);

            if (!args.dryRun) {
                await fs.copyFile(file.absolutePath, backupPath);
            }

            result.copied.push({
                orgId: file.orgId,
                sourceFile: file.fileName,
                backupFile: backupFileName,
                sizeBytes: file.sizeBytes,
                sha256,
            });
            result.copiedFileCount += 1;
            result.copiedTotalBytes += Number(file.sizeBytes || 0);
        }
    }

    const orgIdsForPrune = new Set();
    for (const copied of result.copied) {
        orgIdsForPrune.add(copied.orgId);
    }
    if (args.orgId) {
        orgIdsForPrune.add(args.orgId);
    }
    if (orgIdsForPrune.size === 0 && !args.noPrune) {
        const backupEntries = await fs.readdir(backupDir, { withFileTypes: true }).catch(() => []);
        for (const entry of backupEntries) {
            if (!entry.isFile()) continue;
            const parsed = parseBackupFileName(entry.name);
            if (parsed && parsed.orgId) {
                orgIdsForPrune.add(parsed.orgId);
            }
        }
    }

    if (!args.noPrune) {
        const sortedOrgIds = Array.from(orgIdsForPrune).sort();
        for (const orgId of sortedOrgIds) {
            const pruneOutcome = await pruneBackupsForOrg({
                backupDir,
                orgId,
                retentionDays: args.retentionDays,
                maxBackupsPerOrg: args.maxBackupsPerOrg,
                dryRun: args.dryRun,
            });
            result.prune.push(pruneOutcome);
        }
    }

    if (!args.dryRun) {
        const manifestPath = path.join(backupDir, `manifest-${snapshotId}.json`);
        const manifestPayload = {
            generatedAt: nowIso,
            snapshotId,
            storeDir,
            backupDir,
            copied: result.copied,
            prune: result.prune,
        };
        await fs.writeFile(manifestPath, `${JSON.stringify(manifestPayload, null, 2)}\n`, 'utf8');
        result.manifestPath = manifestPath;
    }

    if (args.jsonPath) {
        result.jsonReportPath = await writeJsonReport(args.jsonPath, result);
    }

    console.log(
        `PASS: org root-contract backup completed copied=${result.copiedFileCount} copiedBytes=${result.copiedTotalBytes} pruneOps=${result.prune.length} dryRun=${args.dryRun}`
    );
    if (result.manifestPath) {
        console.log(`MANIFEST=${result.manifestPath}`);
    }
    if (result.jsonReportPath) {
        console.log(`JSON_REPORT=${result.jsonReportPath}`);
    }
}

run().catch((error) => {
    console.error(`FAIL: ${error.stack || error.message}`);
    process.exit(1);
});
