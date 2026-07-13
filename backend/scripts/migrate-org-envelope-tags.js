require('dotenv').config();

const prisma = require('../prisma/client');
const { decryptAtRest, isBase64 } = require('../lib/security');

const ORG_ITEM_ENVELOPE_V2_KIND = 'organization-item-envelope-v2';
const ORG_ITEM_WRAP_HINT_KIND = 'organization-item-wrap-hint';
const ORG_GRANT_ENVELOPE_SCOPE = 'organization-vault-grant';
const MAX_SAMPLES = 20;

function clampInt(value, min, max, fallback) {
    const parsed = Number.parseInt(String(value ?? ''), 10);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.max(min, Math.min(max, parsed));
}

function sanitizeText(value, maxLength = 120) {
    return String(value || '').trim().slice(0, maxLength);
}

function decodeBase64Utf8(value) {
    const safe = String(value || '').trim();
    if (!safe || !isBase64(safe)) return '';
    try {
        return Buffer.from(safe, 'base64').toString('utf8');
    } catch {
        return '';
    }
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

function inferItemEnvelopeMetadata(rawCiphertext) {
    const parsed = parseBase64JsonObject(rawCiphertext);
    if (!parsed) {
        return {
            ciphertextVersion: 1,
            ciphertextKind: 'legacy-organization-item-envelope',
        };
    }
    if (Number(parsed.v || 0) === 2 && String(parsed.kind || '').trim() === ORG_ITEM_ENVELOPE_V2_KIND) {
        return {
            ciphertextVersion: 2,
            ciphertextKind: ORG_ITEM_ENVELOPE_V2_KIND,
        };
    }
    if (String(parsed.kind || '').trim()) {
        return {
            ciphertextVersion: clampInt(parsed.v, 1, 10000, 1),
            ciphertextKind: sanitizeText(parsed.kind, 120),
        };
    }
    if (String(parsed.type || '').trim() === 'organization-item') {
        return {
            ciphertextVersion: 1,
            ciphertextKind: 'organization-item-v1',
        };
    }
    return {
        ciphertextVersion: 1,
        ciphertextKind: 'legacy-organization-item-envelope',
    };
}

function inferWrapHintMetadata(rawWrappedItemKey) {
    const parsed = parseBase64JsonObject(rawWrappedItemKey);
    if (!parsed) {
        return {
            wrapHintVersion: 1,
            wrapHintKind: 'legacy-wrapped-item-key',
        };
    }
    return {
        wrapHintVersion: clampInt(
            parsed.v,
            1,
            10000,
            String(parsed.kind || '').trim() === ORG_ITEM_WRAP_HINT_KIND ? 2 : 1
        ),
        wrapHintKind: sanitizeText(parsed.kind, 80) || 'legacy-wrapped-item-key',
    };
}

function inferGrantEnvelopeMetadata(rawGrantCiphertext) {
    const parsed = parseBase64JsonObject(rawGrantCiphertext);
    if (!parsed) {
        return {
            grantEnvelopeVersion: 1,
            grantEnvelopeKind: 'legacy-grant-envelope',
            grantEnvelopeScope: ORG_GRANT_ENVELOPE_SCOPE,
        };
    }
    const kind = typeof parsed.kind === 'string' ? parsed.kind : '';
    const scope = typeof parsed.scope === 'string' ? parsed.scope : '';
    return {
        grantEnvelopeVersion: clampInt(parsed.v, 1, 10000, 1),
        grantEnvelopeKind: sanitizeText(kind, 120) || 'legacy-grant-envelope',
        grantEnvelopeScope: sanitizeText(scope, 120) || ORG_GRANT_ENVELOPE_SCOPE,
    };
}

function tagsDiffer(current, next) {
    return Object.keys(next).some((key) => String(current[key] ?? '') !== String(next[key] ?? ''));
}

function maybePushSample(samples, sample) {
    if (samples.length >= MAX_SAMPLES) return;
    samples.push(sample);
}

async function getTableColumns(tableName) {
    const rows = await prisma.$queryRawUnsafe(`PRAGMA table_info(${tableName})`);
    return new Set(
        (Array.isArray(rows) ? rows : [])
            .map((row) => String(row?.name || '').trim())
            .filter(Boolean)
    );
}

async function ensureColumns(tableName, expectedColumns, apply) {
    const columns = await getTableColumns(tableName);
    const missing = expectedColumns.filter((column) => !columns.has(column.name));
    if (missing.length === 0) {
        return {
            tableName,
            missingColumns: [],
            altered: 0,
            columns: await getTableColumns(tableName),
        };
    }
    if (!apply) {
        return {
            tableName,
            missingColumns: missing.map((column) => column.name),
            altered: 0,
            columns,
        };
    }
    for (const column of missing) {
        await prisma.$executeRawUnsafe(
            `ALTER TABLE ${tableName} ADD COLUMN ${column.name} ${column.type} DEFAULT ${column.defaultValue}`
        );
    }
    return {
        tableName,
        missingColumns: [],
        altered: missing.length,
        columns: await getTableColumns(tableName),
    };
}

async function loadTagMap(tableName, columnInfo, columns) {
    const required = columnInfo.map((entry) => entry.name);
    const allPresent = required.every((columnName) => columns.has(columnName));
    if (!allPresent) return new Map();
    const sql = `SELECT id, ${required.join(', ')} FROM ${tableName}`;
    const rows = await prisma.$queryRawUnsafe(sql);
    const map = new Map();
    for (const row of Array.isArray(rows) ? rows : []) {
        map.set(String(row.id), row);
    }
    return map;
}

function normalizeExistingItemTags(row) {
    return {
        ciphertextVersion: clampInt(row?.ciphertextVersion, 1, 10000, 1),
        ciphertextKind: sanitizeText(row?.ciphertextKind, 120),
        wrapHintVersion: clampInt(row?.wrapHintVersion, 1, 10000, 1),
        wrapHintKind: sanitizeText(row?.wrapHintKind, 80),
    };
}

function normalizeExistingGrantTags(row) {
    return {
        grantEnvelopeVersion: clampInt(row?.grantEnvelopeVersion, 1, 10000, 1),
        grantEnvelopeKind: sanitizeText(row?.grantEnvelopeKind, 120),
        grantEnvelopeScope: sanitizeText(row?.grantEnvelopeScope, 120),
    };
}

async function reconcileItemTable({
    modelName,
    tableName,
    rows,
    columns,
    apply,
    existingTagMap,
}) {
    const summary = {
        model: modelName,
        scanned: rows.length,
        needsUpdate: 0,
        updated: 0,
        samples: [],
    };

    for (const row of rows) {
        const rawCiphertext = decryptAtRest(row.ciphertext, 'orgs.item_ciphertext');
        const rawWrapped = decryptAtRest(row.wrappedItemKey, 'orgs.item_wrapped_key');
        const nextTags = {
            ...inferItemEnvelopeMetadata(rawCiphertext),
            ...inferWrapHintMetadata(rawWrapped),
        };
        const existing = normalizeExistingItemTags(existingTagMap.get(String(row.id)));
        if (!tagsDiffer(existing, nextTags)) continue;

        summary.needsUpdate += 1;
        maybePushSample(summary.samples, {
            id: row.id,
            current: existing,
            next: nextTags,
        });

        if (!apply) continue;
        const hasColumns = ['ciphertextVersion', 'ciphertextKind', 'wrapHintVersion', 'wrapHintKind']
            .every((column) => columns.has(column));
        if (!hasColumns) continue;
        await prisma.$executeRawUnsafe(
            `UPDATE ${tableName} SET ciphertextVersion = ?, ciphertextKind = ?, wrapHintVersion = ?, wrapHintKind = ? WHERE id = ?`,
            nextTags.ciphertextVersion,
            nextTags.ciphertextKind,
            nextTags.wrapHintVersion,
            nextTags.wrapHintKind,
            String(row.id)
        );
        summary.updated += 1;
    }

    return summary;
}

async function reconcileGrantTable({ rows, columns, apply, existingTagMap }) {
    const summary = {
        model: 'organizationAccessGrant',
        scanned: rows.length,
        needsUpdate: 0,
        updated: 0,
        samples: [],
    };

    for (const row of rows) {
        const rawCiphertext = decryptAtRest(row.grantCiphertext, 'orgs.access_grant_ciphertext');
        const nextTags = inferGrantEnvelopeMetadata(rawCiphertext);
        const existing = normalizeExistingGrantTags(existingTagMap.get(String(row.id)));
        if (!tagsDiffer(existing, nextTags)) continue;

        summary.needsUpdate += 1;
        maybePushSample(summary.samples, {
            id: row.id,
            current: existing,
            next: nextTags,
        });

        if (!apply) continue;
        const hasColumns = ['grantEnvelopeVersion', 'grantEnvelopeKind', 'grantEnvelopeScope']
            .every((column) => columns.has(column));
        if (!hasColumns) continue;
        await prisma.$executeRawUnsafe(
            'UPDATE OrganizationAccessGrant SET grantEnvelopeVersion = ?, grantEnvelopeKind = ?, grantEnvelopeScope = ? WHERE id = ?',
            nextTags.grantEnvelopeVersion,
            nextTags.grantEnvelopeKind,
            nextTags.grantEnvelopeScope,
            String(row.id)
        );
        summary.updated += 1;
    }

    return summary;
}

async function main() {
    const apply = process.argv.includes('--apply');
    const itemColumnsInfo = [
        { name: 'ciphertextVersion', type: 'INTEGER', defaultValue: 2 },
        { name: 'ciphertextKind', type: 'TEXT', defaultValue: "'organization-item-envelope-v2'" },
        { name: 'wrapHintVersion', type: 'INTEGER', defaultValue: 2 },
        { name: 'wrapHintKind', type: 'TEXT', defaultValue: "'organization-item-wrap-hint'" },
    ];
    const grantColumnsInfo = [
        { name: 'grantEnvelopeVersion', type: 'INTEGER', defaultValue: 2 },
        { name: 'grantEnvelopeKind', type: 'TEXT', defaultValue: "'organization-member-grant-envelope-v2'" },
        { name: 'grantEnvelopeScope', type: 'TEXT', defaultValue: "'organization-vault-grant'" },
    ];

    const [itemSchema, versionSchema, grantSchema] = await Promise.all([
        ensureColumns('OrganizationItem', itemColumnsInfo, apply),
        ensureColumns('OrganizationItemVersion', itemColumnsInfo, apply),
        ensureColumns('OrganizationAccessGrant', grantColumnsInfo, apply),
    ]);

    const [items, itemVersions, grants, itemTagMap, versionTagMap, grantTagMap] = await Promise.all([
        prisma.organizationItem.findMany({
            select: { id: true, ciphertext: true, wrappedItemKey: true },
            orderBy: { createdAt: 'asc' },
        }),
        prisma.organizationItemVersion.findMany({
            select: { id: true, ciphertext: true, wrappedItemKey: true },
            orderBy: { createdAt: 'asc' },
        }),
        prisma.organizationAccessGrant.findMany({
            select: { id: true, grantCiphertext: true },
            orderBy: { createdAt: 'asc' },
        }),
        loadTagMap('OrganizationItem', itemColumnsInfo, itemSchema.columns),
        loadTagMap('OrganizationItemVersion', itemColumnsInfo, versionSchema.columns),
        loadTagMap('OrganizationAccessGrant', grantColumnsInfo, grantSchema.columns),
    ]);

    const [itemSummary, versionSummary, grantSummary] = await Promise.all([
        reconcileItemTable({
            modelName: 'organizationItem',
            tableName: 'OrganizationItem',
            rows: items,
            columns: itemSchema.columns,
            apply,
            existingTagMap: itemTagMap,
        }),
        reconcileItemTable({
            modelName: 'organizationItemVersion',
            tableName: 'OrganizationItemVersion',
            rows: itemVersions,
            columns: versionSchema.columns,
            apply,
            existingTagMap: versionTagMap,
        }),
        reconcileGrantTable({
            rows: grants,
            columns: grantSchema.columns,
            apply,
            existingTagMap: grantTagMap,
        }),
    ]);

    const payload = {
        mode: apply ? 'apply' : 'dry-run',
        generatedAt: new Date().toISOString(),
        schema: {
            organizationItem: {
                missingColumns: itemSchema.missingColumns,
                columnsAdded: itemSchema.altered,
            },
            organizationItemVersion: {
                missingColumns: versionSchema.missingColumns,
                columnsAdded: versionSchema.altered,
            },
            organizationAccessGrant: {
                missingColumns: grantSchema.missingColumns,
                columnsAdded: grantSchema.altered,
            },
        },
        itemSummary,
        versionSummary,
        grantSummary,
    };

    console.log('[org-envelope-tags] completed');
    console.log(JSON.stringify(payload, null, 2));
}

main()
    .catch((error) => {
        console.error('[org-envelope-tags] failed', error);
        process.exitCode = 1;
    })
    .finally(async () => {
        await prisma.$disconnect().catch(() => null);
    });
