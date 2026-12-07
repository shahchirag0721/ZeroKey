const fs = require('node:fs');
const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const prisma = require('../prisma/client');
const {
    DEFAULT_ACCOUNT_DELETION_PURGE_MAX_USERS,
    DEFAULT_ACCOUNT_DELETION_PURGE_SCAN_LIMIT,
    purgeDueAccountDeletions,
} = require('../lib/accountDeletion');

function parsePositiveInt(value, fallback) {
    const parsed = Number.parseInt(String(value ?? ''), 10);
    if (!Number.isFinite(parsed) || parsed < 1) return fallback;
    return parsed;
}

function parseArgs(argv) {
    const options = {
        apply: false,
        includeOrganizationUsers: false,
        maxUsers: DEFAULT_ACCOUNT_DELETION_PURGE_MAX_USERS,
        scanLimit: DEFAULT_ACCOUNT_DELETION_PURGE_SCAN_LIMIT,
        jsonPath: '',
    };

    for (let index = 0; index < argv.length; index += 1) {
        const value = String(argv[index] || '').trim();
        if (!value) continue;

        if (value === '--apply') {
            options.apply = true;
            continue;
        }

        if (value === '--include-org-users') {
            options.includeOrganizationUsers = true;
            continue;
        }

        if (value === '--max-users') {
            options.maxUsers = parsePositiveInt(argv[index + 1], options.maxUsers);
            index += 1;
            continue;
        }

        if (value === '--scan-limit') {
            options.scanLimit = parsePositiveInt(argv[index + 1], options.scanLimit);
            index += 1;
            continue;
        }

        if (value === '--json') {
            const next = String(argv[index + 1] || '').trim();
            if (!next) {
                throw new Error('Missing value for --json');
            }
            options.jsonPath = next;
            index += 1;
            continue;
        }

        if (value.startsWith('--')) {
            throw new Error(`Unknown flag: ${value}`);
        }
    }

    return options;
}

function serializeCandidate(candidate) {
    return {
        userId: candidate.userId,
        notificationId: candidate.notificationId,
        requestedAt: candidate.requestedAt instanceof Date ? candidate.requestedAt.toISOString() : candidate.requestedAt,
        scheduledAt: candidate.scheduledAt instanceof Date ? candidate.scheduledAt.toISOString() : candidate.scheduledAt,
        blockers: candidate.blockers || [],
        error: candidate.error || null,
    };
}

function writeJsonReport(outputPath, payload) {
    const resolved = path.resolve(outputPath);
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
    fs.writeFileSync(resolved, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
    return resolved;
}

async function run() {
    const options = parseArgs(process.argv.slice(2));
    const result = await purgeDueAccountDeletions(prisma, {
        dryRun: !options.apply,
        includeOrganizationUsers: options.includeOrganizationUsers,
        maxUsers: options.maxUsers,
        scanLimit: options.scanLimit,
    });

    const summary = {
        generatedAt: new Date().toISOString(),
        mode: result.dryRun ? 'dry-run' : 'apply',
        includeOrganizationUsers: result.includeOrganizationUsers,
        scannedCandidates: result.scannedCandidates,
        consideredCandidates: result.consideredCandidates,
        remainingCandidates: result.remainingCandidates,
        purgedCount: result.purged.length,
        skippedCount: result.skipped.length,
        failedCount: result.failed.length,
        purged: result.purged.map(serializeCandidate),
        skipped: result.skipped.map(serializeCandidate),
        failed: result.failed.map(serializeCandidate),
    };

    if (options.jsonPath) {
        const reportPath = writeJsonReport(options.jsonPath, summary);
        console.log(`JSON_REPORT=${reportPath}`);
    }

    console.log(
        `ACCOUNT_DELETION_PURGE mode=${summary.mode} scanned=${summary.scannedCandidates} considered=${summary.consideredCandidates} purged=${summary.purgedCount} skipped=${summary.skippedCount} failed=${summary.failedCount}`
    );

    for (const skipped of summary.skipped) {
        console.log(`SKIP user=${skipped.userId} reason=${skipped.blockers.join(',') || 'unknown'}`);
    }
    for (const failed of summary.failed) {
        console.error(`FAIL user=${failed.userId} error=${failed.error || 'unknown'}`);
    }

    if (summary.failedCount > 0) {
        process.exitCode = 1;
    }
}

run()
    .catch((error) => {
        console.error(`FAIL: ${error.message}`);
        process.exitCode = 1;
    })
    .finally(async () => {
        await prisma.$disconnect().catch(() => null);
    });
