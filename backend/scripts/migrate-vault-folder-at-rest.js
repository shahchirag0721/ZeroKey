const { logFailure } = require('../lib/secretSecurity');
require('dotenv').config();

const prisma = require('../prisma/client');
const { encryptAtRest } = require('../lib/security');

const AT_REST_PREFIX = 'enc:v1:';
const FOLDER_ENVELOPE_PREFIX = 'zkf2:';

function normalizeFolder(value) {
    return typeof value === 'string' ? value.trim() : '';
}

function shouldEncryptFolder(value) {
    const normalized = normalizeFolder(value);
    if (!normalized) return false;
    return !normalized.startsWith(AT_REST_PREFIX) && !normalized.startsWith(FOLDER_ENVELOPE_PREFIX);
}

async function main() {
    const rows = await prisma.vaultPassword.findMany({
        select: {
            id: true,
            folder: true,
        },
    });

    let updated = 0;
    for (const row of rows) {
        if (!shouldEncryptFolder(row.folder)) continue;
        await prisma.vaultPassword.update({
            where: { id: row.id },
            data: {
                folder: encryptAtRest(normalizeFolder(row.folder), 'vault.folder'),
            },
        });
        updated += 1;
    }

    console.log('[vault-folder-at-rest-migration] completed');
    console.log(`- scanned=${rows.length}`);
    console.log(`- updated=${updated}`);
}

main()
    .catch((error) => {
        logFailure('[vault-folder-at-rest-migration] failed');
        process.exitCode = 1;
    })
    .finally(async () => {
        await prisma.$disconnect().catch(() => null);
    });
