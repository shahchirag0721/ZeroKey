const { decryptAtRest, encryptAtRest, isBase64 } = require('../lib/security');

const ORG_ITEM_ENVELOPE_V2_KIND = 'organization-item-envelope-v2';
const FIELD_ALIASES = {
    title: ['title', 'name'],
    username: ['username', 'user'],
    password: ['password', 'secret'],
    url: ['url', 'site'],
    notes: ['notes', 'note'],
    totpSeed: ['totpSeed', 'totp'],
};
const MAX_SAMPLES = 30;

function decodeBase64Utf8(value) {
    const safe = String(value || '').trim();
    if (!safe || !isBase64(safe)) return '';
    try {
        return Buffer.from(safe, 'base64').toString('utf8');
    } catch {
        return '';
    }
}

function encodeBase64Utf8(value) {
    return Buffer.from(String(value || ''), 'utf8').toString('base64');
}

function parseBase64JsonObject(value) {
    const decoded = decodeBase64Utf8(value);
    if (!decoded) return null;
    try {
        const parsed = JSON.parse(decoded);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            return parsed;
        }
    } catch {
        return null;
    }
    return null;
}

function toObject(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    return value;
}

function normalizeEncryptedField(value) {
    const input = toObject(value);
    if (!input) return null;

    const ciphertextCandidates = [
        input.ciphertext,
        input.ct,
        input.value,
    ];
    const nonceCandidates = [
        input.nonce,
        input.iv,
    ];

    const ciphertext = ciphertextCandidates.map((entry) => String(entry || '').trim()).find((entry) => entry && isBase64(entry)) || '';
    const nonce = nonceCandidates.map((entry) => String(entry || '').trim()).find((entry) => entry && isBase64(entry)) || '';

    if (!ciphertext || !nonce) return null;
    return {
        ciphertext,
        nonce,
    };
}

function extractFromCipherNoncePair(container, alias) {
    if (!container) return null;
    const safeAlias = String(alias || '').trim();
    if (!safeAlias) return null;
    const ciphertext = String(container[`${safeAlias}Ciphertext`] || '').trim();
    const nonce = String(container[`${safeAlias}Nonce`] || '').trim();
    if (!ciphertext || !nonce) return null;
    if (!isBase64(ciphertext) || !isBase64(nonce)) return null;
    return {
        ciphertext,
        nonce,
    };
}

function extractFieldEnvelope(parsed, canonicalField, collector) {
    const aliases = FIELD_ALIASES[canonicalField] || [canonicalField];
    const containers = [
        { label: 'root', value: parsed },
        { label: 'fields', value: toObject(parsed.fields) },
        { label: 'encryptedFields', value: toObject(parsed.encryptedFields) },
        { label: 'payload', value: toObject(parsed.payload) },
        { label: 'payload.fields', value: toObject(toObject(parsed.payload)?.fields) },
    ].filter((entry) => entry.value);

    for (const alias of aliases) {
        for (const container of containers) {
            const direct = container.value[alias];
            const normalized = normalizeEncryptedField(direct);
            if (normalized) return normalized;
            const pair = extractFromCipherNoncePair(container.value, alias);
            if (pair) return pair;
            if (typeof direct === 'string' && String(direct).trim()) {
                collector.plainFieldDetected = true;
            }
        }
    }

    return null;
}

function classifyAndMaybeConvert(rawCiphertext, createdAt) {
    const safeCiphertext = String(rawCiphertext || '').trim();
    if (!safeCiphertext) {
        return { status: 'empty_payload', convertedCiphertext: '' };
    }
    if (!isBase64(safeCiphertext)) {
        return { status: 'non_base64_payload', convertedCiphertext: '' };
    }

    const parsed = parseBase64JsonObject(safeCiphertext);
    if (!parsed) {
        return { status: 'base64_non_json_payload', convertedCiphertext: '' };
    }

    if (
        Number(parsed.v || 0) === 2
        && String(parsed.kind || '').trim() === ORG_ITEM_ENVELOPE_V2_KIND
        && String(parsed.scope || '').trim() === 'organization-item'
        && String(parsed.alg || '').trim() === 'AES-256-GCM'
        && toObject(parsed.fields)
    ) {
        return { status: 'already_v2', convertedCiphertext: safeCiphertext };
    }

    const kind = String(parsed.kind || '').trim();
    if (
        (Object.hasOwn(parsed, 'v') && parsed.v !== 1 && parsed.v !== '1')
        || /-v(?:[2-9]|[1-9][0-9]+)$/.test(kind)
    ) {
        return { status: 'preserved_versioned_payload', convertedCiphertext: '' };
    }

    const collector = { plainFieldDetected: false };
    const fields = {};
    for (const canonicalField of Object.keys(FIELD_ALIASES)) {
        const envelope = extractFieldEnvelope(parsed, canonicalField, collector);
        if (!envelope) {
            if (collector.plainFieldDetected) {
                return {
                    status: 'requires_client_reencrypt_plain_fields',
                    convertedCiphertext: '',
                };
            }
            return {
                status: 'missing_encrypted_field_envelopes',
                convertedCiphertext: '',
            };
        }
        fields[canonicalField] = envelope;
    }

    const createdAtIso = (() => {
        const source = String(parsed.createdAt || createdAt || '').trim();
        if (!source) return new Date().toISOString();
        const date = new Date(source);
        if (Number.isNaN(date.getTime())) return new Date().toISOString();
        return date.toISOString();
    })();

    const converted = {
        v: 2,
        kind: ORG_ITEM_ENVELOPE_V2_KIND,
        scope: 'organization-item',
        alg: 'AES-256-GCM',
        fields,
        createdAt: createdAtIso,
        migratedFrom: {
            v: Number(parsed.v || 1),
            kind: String(parsed.kind || parsed.type || 'legacy-organization-item').trim(),
            migratedAt: new Date().toISOString(),
        },
    };

    return {
        status: 'converted_to_v2',
        convertedCiphertext: encodeBase64Utf8(JSON.stringify(converted)),
    };
}

function maybePushSample(samples, entry) {
    if (samples.length >= MAX_SAMPLES) return;
    samples.push(entry);
}

function bump(counter, key) {
    counter[key] = Number(counter[key] || 0) + 1;
}

async function tableColumns(client, tableName) {
    const rows = await client.$queryRawUnsafe(`PRAGMA table_info(${tableName})`);
    return new Set(
        (Array.isArray(rows) ? rows : [])
            .map((row) => String(row?.name || '').trim())
            .filter(Boolean)
    );
}

async function syncV2TagsIfSupported(client, tableName, columns, rowId) {
    const hasCipher = columns.has('ciphertextVersion') && columns.has('ciphertextKind');
    if (!hasCipher) return;
    const hasWrap = columns.has('wrapHintVersion') && columns.has('wrapHintKind');
    if (hasWrap) {
        await client.$executeRawUnsafe(
            `UPDATE ${tableName} SET ciphertextVersion = 2, ciphertextKind = ?, wrapHintVersion = COALESCE(wrapHintVersion, 2), wrapHintKind = COALESCE(NULLIF(wrapHintKind, ''), ?) WHERE id = ?`,
            ORG_ITEM_ENVELOPE_V2_KIND,
            'organization-item-wrap-hint',
            String(rowId)
        );
        return;
    }
    await client.$executeRawUnsafe(
        `UPDATE ${tableName} SET ciphertextVersion = 2, ciphertextKind = ? WHERE id = ?`,
        ORG_ITEM_ENVELOPE_V2_KIND,
        String(rowId)
    );
}

async function migrateModel({
    client,
    modelName,
    tableName,
    rows,
    apply,
}) {
    const summary = {
        model: modelName,
        scanned: rows.length,
        statusCounts: {},
        updated: 0,
        samples: [],
    };
    const columns = apply ? await tableColumns(client, tableName) : new Set();

    for (const row of rows) {
        const rawCiphertext = decryptAtRest(row.ciphertext, 'orgs.item_ciphertext');
        const result = classifyAndMaybeConvert(rawCiphertext, row.createdAt);
        bump(summary.statusCounts, result.status);

        if (result.status !== 'already_v2' && result.status !== 'converted_to_v2') {
            maybePushSample(summary.samples, {
                id: row.id,
                status: result.status,
            });
        }

        if (result.status !== 'converted_to_v2') continue;

        maybePushSample(summary.samples, {
            id: row.id,
            status: 'converted_to_v2',
        });

        if (!apply) continue;

        const encryptedAtRest = encryptAtRest(result.convertedCiphertext, 'orgs.item_ciphertext');
        const updated = await client.$transaction(async (tx) => {
            const result = await tx[modelName].updateMany({
                where: { id: row.id, ciphertext: row.ciphertext },
                data: { ciphertext: encryptedAtRest },
            });
            if (result.count !== 1) return false;
            await syncV2TagsIfSupported(tx, tableName, columns, row.id);
            return true;
        });
        if (!updated) {
            bump(summary.statusCounts, 'skipped_changed_since_scan');
            continue;
        }
        summary.updated += 1;
    }

    return summary;
}

async function main(prisma) {
    const apply = process.argv.includes('--apply');
    const [items, versions] = await Promise.all([
        prisma.organizationItem.findMany({
            select: { id: true, ciphertext: true, createdAt: true },
            orderBy: { createdAt: 'asc' },
        }),
        prisma.organizationItemVersion.findMany({
            select: { id: true, ciphertext: true, createdAt: true },
            orderBy: { createdAt: 'asc' },
        }),
    ]);

    const itemSummary = await migrateModel({
        client: prisma,
        modelName: 'organizationItem',
        tableName: 'OrganizationItem',
        rows: items,
        apply,
    });
    const versionSummary = await migrateModel({
        client: prisma,
        modelName: 'organizationItemVersion',
        tableName: 'OrganizationItemVersion',
        rows: versions,
        apply,
    });

    const output = {
        mode: apply ? 'apply' : 'dry-run',
        generatedAt: new Date().toISOString(),
        itemSummary,
        versionSummary,
    };

    console.log('[org-item-envelope-v2-migration] completed');
    console.log(JSON.stringify(output, null, 2));
}

if (require.main === module) {
    require('dotenv').config();
    const prisma = require('../prisma/client');
    main(prisma)
        .catch(() => {
            console.error('[org-item-envelope-v2-migration] failed');
            process.exitCode = 1;
        })
        .finally(async () => {
            await prisma.$disconnect().catch(() => null);
        });
}

module.exports = { classifyAndMaybeConvert };
