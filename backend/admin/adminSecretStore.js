const { usesPostgresql, queryStore, executeStore } = require('../prisma/storeSql');
const crypto = require('node:crypto');

const ADMIN_SECRET_STORE_METADATA_KEY = 'adminSecretStore';
const ADMIN_SECRET_REFERENCE_TABLE_NAME = 'AdminSecretReference';
const ADMIN_SECRET_STORE_ALLOWED_PURPOSES = new Set([
    'scim_token',
    'oidc_client_secret',
    'saml_private_key',
    'siem_webhook_secret',
    'billing_provider_api_key',
    'billing_webhook_secret',
    'support_integration_token',
]);

function sanitizeText(value, maxLength = 120) {
    return String(value || '').trim().slice(0, maxLength);
}

function toObjectOrEmpty(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return value;
}

function normalizeIsoDateOrEmpty(value) {
    if (value instanceof Date) return Number.isNaN(value.getTime()) ? '' : value.toISOString();
    const safe = String(value || '').trim();
    if (!safe) return '';
    const date = new Date(safe);
    if (Number.isNaN(date.getTime())) return '';
    return date.toISOString();
}

function normalizeAdminSecretPurpose(value) {
    const safe = sanitizeText(value, 80).toLowerCase();
    if (!ADMIN_SECRET_STORE_ALLOWED_PURPOSES.has(safe)) return '';
    return safe;
}

function normalizeAdminSecretPlaintext(value) {
    const safe = String(value || '').trim();
    if (!safe) return '';
    if (safe.length < 8 || safe.length > 8192) return '';
    return safe;
}

function createAdminSecretId() {
    return `asr_${crypto.randomBytes(10).toString('hex')}`;
}

function createSecretDigest(secretPlaintext) {
    return crypto.createHash('sha256').update(String(secretPlaintext || ''), 'utf8').digest('hex');
}

function maskSecret(secretPlaintext) {
    const safe = String(secretPlaintext || '');
    if (!safe) return '';
    const visible = safe.slice(-4);
    if (safe.length <= 4) {
        return `${'*'.repeat(Math.max(4, safe.length))}`;
    }
    return `${'*'.repeat(Math.min(24, Math.max(8, safe.length - 4)))}${visible}`;
}

function normalizeAdminSecretRecord(recordId, value, nowIso = new Date().toISOString()) {
    const payload = toObjectOrEmpty(value);
    const id = sanitizeText(recordId || payload.id, 120);
    if (!id) return null;
    const purpose = normalizeAdminSecretPurpose(payload.purpose);
    if (!purpose) return null;
    const encryptedSecret = sanitizeText(payload.encryptedSecret, 20000);
    if (!encryptedSecret) return null;
    const keyId = sanitizeText(payload.keyId, 120);
    const version = Number.parseInt(String(payload.version ?? ''), 10);
    const normalizedVersion = Number.isFinite(version) && version >= 1 ? Math.min(version, 1000000) : 1;
    return {
        id,
        purpose,
        encryptedSecret,
        secretDigest: sanitizeText(payload.secretDigest, 200),
        maskedPreview: sanitizeText(payload.maskedPreview, 80),
        createdByMemberId: sanitizeText(payload.createdByMemberId, 120),
        createdAt: normalizeIsoDateOrEmpty(payload.createdAt) || nowIso,
        rotatedAt: normalizeIsoDateOrEmpty(payload.rotatedAt),
        lastUsedAt: normalizeIsoDateOrEmpty(payload.lastUsedAt),
        revokedAt: normalizeIsoDateOrEmpty(payload.revokedAt),
        keyId,
        version: normalizedVersion,
    };
}

function normalizeSqlIsoOrNull(value) {
    const normalized = normalizeIsoDateOrEmpty(value);
    return normalized || null;
}

function resolveAdminSecretStoreFromMetadata(metadata, options = {}) {
    const includeRevoked = Boolean(options.includeRevoked);
    const raw = toObjectOrEmpty(metadata?.[ADMIN_SECRET_STORE_METADATA_KEY]);
    const nowIso = new Date().toISOString();
    const records = [];
    for (const [recordId, rawRecord] of Object.entries(raw)) {
        const normalized = normalizeAdminSecretRecord(recordId, rawRecord, nowIso);
        if (!normalized) continue;
        if (!includeRevoked && normalized.revokedAt) continue;
        records.push(normalized);
    }
    return records.sort((left, right) => String(right.createdAt || '').localeCompare(String(left.createdAt || '')));
}

function serializeAdminSecretStoreToMetadata(records) {
    const rows = Array.isArray(records) ? records : [];
    const encoded = {};
    for (const row of rows) {
        const normalized = normalizeAdminSecretRecord(row?.id, row);
        if (!normalized) continue;
        encoded[normalized.id] = {
            purpose: normalized.purpose,
            encryptedSecret: normalized.encryptedSecret,
            secretDigest: normalized.secretDigest,
            maskedPreview: normalized.maskedPreview,
            createdByMemberId: normalized.createdByMemberId,
            createdAt: normalized.createdAt,
            rotatedAt: normalized.rotatedAt,
            lastUsedAt: normalized.lastUsedAt,
            revokedAt: normalized.revokedAt,
            keyId: normalized.keyId,
            version: normalized.version,
        };
    }
    return encoded;
}

function findActiveSecretByPurpose(records, purpose) {
    const safePurpose = normalizeAdminSecretPurpose(purpose);
    if (!safePurpose) return null;
    const rows = Array.isArray(records) ? records : [];
    return rows.find((row) => row.purpose === safePurpose && !row.revokedAt) || null;
}

function normalizeAdminSecretRecordFromSqlRow(row) {
    const safe = toObjectOrEmpty(row);
    return normalizeAdminSecretRecord(safe.id, {
        id: safe.id,
        purpose: safe.purpose,
        encryptedSecret: safe.encryptedSecret,
        secretDigest: safe.secretDigest,
        maskedPreview: safe.maskedPreview,
        createdByMemberId: safe.createdByMemberId,
        createdAt: safe.createdAt,
        rotatedAt: safe.rotatedAt,
        lastUsedAt: safe.lastUsedAt,
        revokedAt: safe.revokedAt,
        keyId: safe.keyId,
        version: safe.version,
    });
}

async function ensureAdminSecretReferenceTable(tx) {
    if (usesPostgresql()) return;
    await tx.$executeRawUnsafe(`
CREATE TABLE IF NOT EXISTS "${ADMIN_SECRET_REFERENCE_TABLE_NAME}" (
  "id" TEXT PRIMARY KEY,
  "organizationId" TEXT NOT NULL,
  "purpose" TEXT NOT NULL,
  "encryptedSecret" TEXT NOT NULL,
  "secretDigest" TEXT,
  "maskedPreview" TEXT,
  "createdByMemberId" TEXT,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "rotatedAt" DATETIME,
  "lastUsedAt" DATETIME,
  "revokedAt" DATETIME,
  "keyId" TEXT,
  "version" INTEGER NOT NULL DEFAULT 1
)`);
    await tx.$executeRawUnsafe(
        `CREATE INDEX IF NOT EXISTS "idx_AdminSecretReference_org_createdAt" ON "${ADMIN_SECRET_REFERENCE_TABLE_NAME}" ("organizationId", "createdAt")`
    );
    await tx.$executeRawUnsafe(
        `CREATE INDEX IF NOT EXISTS "idx_AdminSecretReference_org_purpose_revoked" ON "${ADMIN_SECRET_REFERENCE_TABLE_NAME}" ("organizationId", "purpose", "revokedAt")`
    );
    await tx.$executeRawUnsafe(
        `CREATE INDEX IF NOT EXISTS "idx_AdminSecretReference_org_revoked_createdAt" ON "${ADMIN_SECRET_REFERENCE_TABLE_NAME}" ("organizationId", "revokedAt", "createdAt")`
    );
}

function activeSecretCondition() {
    return usesPostgresql()
        ? '"revokedAt" IS NULL'
        : '("revokedAt" IS NULL OR TRIM("revokedAt") = \'\')';
}

async function listAdminSecretReferencesFromStore(tx, organizationId, options = {}) {
    const orgId = sanitizeText(organizationId, 120);
    if (!orgId) return [];
    await ensureAdminSecretReferenceTable(tx);
    const includeRevoked = Boolean(options.includeRevoked);
    const limit = Number.isFinite(Number(options.limit))
        ? Math.max(1, Math.min(1000, Number(options.limit)))
        : 300;
    const query = includeRevoked
        ? `SELECT * FROM "${ADMIN_SECRET_REFERENCE_TABLE_NAME}" WHERE "organizationId" = ? ORDER BY "createdAt" DESC, "id" DESC LIMIT ?`
        : `SELECT * FROM "${ADMIN_SECRET_REFERENCE_TABLE_NAME}" WHERE "organizationId" = ? AND ${activeSecretCondition()} ORDER BY "createdAt" DESC, "id" DESC LIMIT ?`;
    const rows = await queryStore(tx, query, orgId, limit);
    return (Array.isArray(rows) ? rows : [])
        .map((row) => normalizeAdminSecretRecordFromSqlRow(row))
        .filter(Boolean)
        .sort((left, right) => String(right.createdAt || '').localeCompare(String(left.createdAt || '')));
}

async function findActiveAdminSecretReferenceByPurpose(tx, organizationId, purpose) {
    const orgId = sanitizeText(organizationId, 120);
    const safePurpose = normalizeAdminSecretPurpose(purpose);
    if (!orgId || !safePurpose) return null;
    await ensureAdminSecretReferenceTable(tx);
    const rows = await queryStore(tx,
        `SELECT * FROM "${ADMIN_SECRET_REFERENCE_TABLE_NAME}" WHERE "organizationId" = ? AND "purpose" = ? AND ${activeSecretCondition()} ORDER BY "createdAt" DESC, "id" DESC LIMIT 1`,
        orgId,
        safePurpose
    );
    const first = Array.isArray(rows) ? rows[0] : null;
    return normalizeAdminSecretRecordFromSqlRow(first);
}

async function findAdminSecretReferenceById(tx, organizationId, secretId) {
    const orgId = sanitizeText(organizationId, 120);
    const safeSecretId = sanitizeText(secretId, 120);
    if (!orgId || !safeSecretId) return null;
    await ensureAdminSecretReferenceTable(tx);
    const rows = await queryStore(tx,
        `SELECT * FROM "${ADMIN_SECRET_REFERENCE_TABLE_NAME}" WHERE "organizationId" = ? AND "id" = ? LIMIT 1`,
        orgId,
        safeSecretId
    );
    const first = Array.isArray(rows) ? rows[0] : null;
    return normalizeAdminSecretRecordFromSqlRow(first);
}

async function migrateMetadataSecretStoreToTable(tx, options = {}) {
    const orgId = sanitizeText(options.organizationId, 120);
    if (!orgId) {
        return { migratedCount: 0, legacyCount: 0 };
    }
    const metadata = toObjectOrEmpty(options.metadata);
    const legacyRecords = resolveAdminSecretStoreFromMetadata(metadata, { includeRevoked: true });
    if (legacyRecords.length < 1) {
        return { migratedCount: 0, legacyCount: 0 };
    }
    await ensureAdminSecretReferenceTable(tx);
    let migratedCount = 0;
    for (const row of legacyRecords) {
        if (!row) continue;
        const id = sanitizeText(row.id, 120);
        if (!id) continue;
        await executeStore(tx,
            `INSERT INTO "${ADMIN_SECRET_REFERENCE_TABLE_NAME}" (
                "id", "organizationId", "purpose", "encryptedSecret", "secretDigest",
                "maskedPreview", "createdByMemberId", "createdAt", "rotatedAt",
                "lastUsedAt", "revokedAt", "keyId", "version"
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
            id,
            orgId,
            normalizeAdminSecretPurpose(row.purpose),
            sanitizeText(row.encryptedSecret, 20000),
            sanitizeText(row.secretDigest, 200),
            sanitizeText(row.maskedPreview, 80),
            sanitizeText(row.createdByMemberId, 120),
            normalizeSqlIsoOrNull(row.createdAt) || new Date().toISOString(),
            normalizeSqlIsoOrNull(row.rotatedAt),
            normalizeSqlIsoOrNull(row.lastUsedAt),
            normalizeSqlIsoOrNull(row.revokedAt),
            sanitizeText(row.keyId, 120),
            Math.max(1, Number.parseInt(String(row.version ?? ''), 10) || 1)
        );
        const inserted = await findAdminSecretReferenceById(tx, orgId, id);
        if (inserted) migratedCount += 1;
    }
    return {
        migratedCount,
        legacyCount: legacyRecords.length,
    };
}

async function upsertAdminSecretReferenceInStore(tx, options = {}) {
    const orgId = sanitizeText(options.organizationId, 120);
    const purpose = normalizeAdminSecretPurpose(options.purpose);
    const encryptedSecret = sanitizeText(options.encryptedSecret, 20000);
    const secretDigest = sanitizeText(options.secretDigest, 200);
    const maskedPreview = sanitizeText(options.maskedPreview, 80);
    const createdByMemberId = sanitizeText(options.createdByMemberId, 120);
    const keyId = sanitizeText(options.keyId, 120);
    const nowIso = normalizeIsoDateOrEmpty(options.nowIso) || new Date().toISOString();
    if (!orgId || !purpose || !encryptedSecret) return null;
    await ensureAdminSecretReferenceTable(tx);

    const existing = await findActiveAdminSecretReferenceByPurpose(tx, orgId, purpose);
    if (existing) {
        const nextVersion = Math.max(1, Number.parseInt(String(existing.version ?? ''), 10) || 1) + 1;
        await executeStore(tx,
            `UPDATE "${ADMIN_SECRET_REFERENCE_TABLE_NAME}"
             SET "encryptedSecret" = ?, "secretDigest" = ?, "maskedPreview" = ?,
                 "createdByMemberId" = ?, "rotatedAt" = ?, "lastUsedAt" = ?,
                 "revokedAt" = NULL, "keyId" = ?, "version" = ?
             WHERE "organizationId" = ? AND "id" = ?`,
            encryptedSecret,
            secretDigest,
            maskedPreview,
            createdByMemberId,
            nowIso,
            nowIso,
            keyId,
            nextVersion,
            orgId,
            existing.id
        );
        const targetRecord = await findAdminSecretReferenceById(tx, orgId, existing.id);
        return {
            targetRecord,
            replacedSecretId: existing.id,
            created: false,
        };
    }

    const secretId = sanitizeText(options.secretId, 120) || createAdminSecretId();
    await executeStore(tx,
        `INSERT INTO "${ADMIN_SECRET_REFERENCE_TABLE_NAME}" (
            "id", "organizationId", "purpose", "encryptedSecret", "secretDigest",
            "maskedPreview", "createdByMemberId", "createdAt", "rotatedAt",
            "lastUsedAt", "revokedAt", "keyId", "version"
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        secretId,
        orgId,
        purpose,
        encryptedSecret,
        secretDigest,
        maskedPreview,
        createdByMemberId,
        nowIso,
        null,
        nowIso,
        null,
        keyId,
        1
    );
    const targetRecord = await findAdminSecretReferenceById(tx, orgId, secretId);
    return {
        targetRecord,
        replacedSecretId: '',
        created: true,
    };
}

async function revokeAdminSecretReferenceInStore(tx, options = {}) {
    const orgId = sanitizeText(options.organizationId, 120);
    const secretId = sanitizeText(options.secretId, 120);
    const nowIso = normalizeIsoDateOrEmpty(options.nowIso) || new Date().toISOString();
    if (!orgId || !secretId) return null;
    await ensureAdminSecretReferenceTable(tx);
    // Keep unreadable rows untouched. The write itself still decides which
    // transaction may record the revocation when two requests overlap.
    const current = await findAdminSecretReferenceById(tx, orgId, secretId);
    if (!current) return null;
    if (current.revokedAt) return { record: current, changed: false };
    const changed = await executeStore(tx,
        `UPDATE "${ADMIN_SECRET_REFERENCE_TABLE_NAME}"
         SET "revokedAt" = ?
         WHERE "organizationId" = ? AND "id" = ? AND ${activeSecretCondition()}`,
        nowIso,
        orgId,
        secretId
    );
    const record = await findAdminSecretReferenceById(tx, orgId, secretId);
    if (!record?.revokedAt) throw new Error('Unable to confirm secret revocation.');
    return { record, changed: changed === 1 };
}

function toAdminSecretReference(record) {
    return {
        id: sanitizeText(record?.id, 120),
        purpose: normalizeAdminSecretPurpose(record?.purpose),
        maskedPreview: sanitizeText(record?.maskedPreview, 80),
        createdByMemberId: sanitizeText(record?.createdByMemberId, 120),
        createdAt: normalizeIsoDateOrEmpty(record?.createdAt),
        rotatedAt: normalizeIsoDateOrEmpty(record?.rotatedAt),
        lastUsedAt: normalizeIsoDateOrEmpty(record?.lastUsedAt),
        revokedAt: normalizeIsoDateOrEmpty(record?.revokedAt),
        keyId: sanitizeText(record?.keyId, 120),
        version: Number.parseInt(String(record?.version ?? ''), 10) || 1,
    };
}

module.exports = {
    ADMIN_SECRET_STORE_METADATA_KEY,
    ADMIN_SECRET_REFERENCE_TABLE_NAME,
    ADMIN_SECRET_STORE_ALLOWED_PURPOSES,
    normalizeAdminSecretPurpose,
    normalizeAdminSecretPlaintext,
    createAdminSecretId,
    createSecretDigest,
    maskSecret,
    resolveAdminSecretStoreFromMetadata,
    serializeAdminSecretStoreToMetadata,
    findActiveSecretByPurpose,
    ensureAdminSecretReferenceTable,
    listAdminSecretReferencesFromStore,
    findActiveAdminSecretReferenceByPurpose,
    findAdminSecretReferenceById,
    migrateMetadataSecretStoreToTable,
    upsertAdminSecretReferenceInStore,
    revokeAdminSecretReferenceInStore,
    toAdminSecretReference,
};
