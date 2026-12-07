const { usesPostgresql, queryStore, executeStore } = require('../prisma/storeSql');
const crypto = require('node:crypto');

const ADMIN_DELEGATED_PERSONAS = new Set([
    'security_admin',
    'identity_admin',
    'helpdesk_admin',
    'auditor_admin',
    'billing_admin',
    'continuity_admin',
]);

const ADMIN_PERSONA_ASSIGNMENT_TABLE_NAME = 'AdminDelegatedPersonaAssignment';
const ADMIN_PERSONA_TEMPLATE_TABLE_NAME = 'AdminDelegatedPersonaTemplate';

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

function normalizeIsoDateOrNull(value) {
    const iso = normalizeIsoDateOrEmpty(value);
    return iso || null;
}

function safeJsonParseArray(value) {
    const raw = String(value || '').trim();
    if (!raw) return [];
    try {
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

function safeJsonString(value) {
    try {
        return JSON.stringify(value ?? []);
    } catch {
        return '[]';
    }
}

function normalizeAdminDelegatedPersona(value) {
    const safe = String(value || '').trim().toLowerCase();
    if (!ADMIN_DELEGATED_PERSONAS.has(safe)) return '';
    return safe;
}

function normalizeDelegatedPersonaList(value) {
    const rows = Array.isArray(value) ? value : [value];
    return Array.from(new Set(
        rows
            .map((entry) => normalizeAdminDelegatedPersona(entry))
            .filter(Boolean)
    )).slice(0, 6);
}

function createPersonaAssignmentId() {
    return `adpa_${Date.now().toString(36)}_${crypto.randomBytes(8).toString('hex')}`;
}

function createPersonaTemplateRowId() {
    return `adpt_${Date.now().toString(36)}_${crypto.randomBytes(8).toString('hex')}`;
}

function normalizeDelegatedPersonaAssignmentRecord(value, options = {}) {
    const payload = toObjectOrEmpty(value);
    const organizationId = sanitizeText(payload.organizationId || options.organizationId, 120);
    const memberId = sanitizeText(payload.memberId || options.memberId, 120);
    if (!organizationId || !memberId) return null;
    const personas = normalizeDelegatedPersonaList(payload.personas);
    if (personas.length < 1) return null;
    return {
        id: sanitizeText(payload.id, 120) || createPersonaAssignmentId(),
        organizationId,
        memberId,
        personas,
        reason: sanitizeText(payload.reason, 280),
        assignedAt: normalizeIsoDateOrEmpty(payload.assignedAt) || new Date().toISOString(),
        assignedByMemberId: sanitizeText(payload.assignedByMemberId, 120),
        expiresAt: normalizeIsoDateOrEmpty(payload.expiresAt),
        createdAt: normalizeIsoDateOrEmpty(payload.createdAt),
        updatedAt: normalizeIsoDateOrEmpty(payload.updatedAt),
    };
}

function normalizeDelegatedPersonaTemplateRecord(value, options = {}) {
    const payload = toObjectOrEmpty(value);
    const organizationId = sanitizeText(payload.organizationId || options.organizationId, 120);
    const templateId = sanitizeText(payload.templateId || options.templateId, 120);
    if (!organizationId || !templateId) return null;
    const personas = normalizeDelegatedPersonaList(payload.personas);
    if (personas.length < 1) return null;
    return {
        id: sanitizeText(payload.id, 120) || createPersonaTemplateRowId(),
        organizationId,
        templateId,
        name: sanitizeText(payload.name, 80),
        description: sanitizeText(payload.description, 240),
        personas,
        createdAt: normalizeIsoDateOrEmpty(payload.createdAt),
        updatedAt: normalizeIsoDateOrEmpty(payload.updatedAt),
    };
}

function normalizeDelegatedPersonaAssignmentFromSqlRow(row) {
    const safe = toObjectOrEmpty(row);
    return normalizeDelegatedPersonaAssignmentRecord({
        id: safe.id,
        organizationId: safe.organizationId,
        memberId: safe.memberId,
        personas: safeJsonParseArray(safe.personasJson),
        reason: safe.reason,
        assignedAt: safe.assignedAt,
        assignedByMemberId: safe.assignedByMemberId,
        expiresAt: safe.expiresAt,
        createdAt: safe.createdAt,
        updatedAt: safe.updatedAt,
    });
}

function normalizeDelegatedPersonaTemplateFromSqlRow(row) {
    const safe = toObjectOrEmpty(row);
    return normalizeDelegatedPersonaTemplateRecord({
        id: safe.id,
        organizationId: safe.organizationId,
        templateId: safe.templateId,
        name: safe.name,
        description: safe.description,
        personas: safeJsonParseArray(safe.personasJson),
        createdAt: safe.createdAt,
        updatedAt: safe.updatedAt,
    });
}

function isExpired(expiresAt, nowMs = Date.now()) {
    const iso = normalizeIsoDateOrEmpty(expiresAt);
    if (!iso) return false;
    const expiresAtMs = Date.parse(iso);
    return Number.isFinite(expiresAtMs) && expiresAtMs <= nowMs;
}

async function ensureAdminPersonaTables(tx) {
    if (usesPostgresql()) return;
    await tx.$executeRawUnsafe(`
CREATE TABLE IF NOT EXISTS "${ADMIN_PERSONA_ASSIGNMENT_TABLE_NAME}" (
  "id" TEXT PRIMARY KEY,
  "organizationId" TEXT NOT NULL,
  "memberId" TEXT NOT NULL,
  "personasJson" TEXT NOT NULL,
  "reason" TEXT,
  "assignedAt" DATETIME NOT NULL,
  "assignedByMemberId" TEXT,
  "expiresAt" DATETIME,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
)`);
    await tx.$executeRawUnsafe(`
CREATE TABLE IF NOT EXISTS "${ADMIN_PERSONA_TEMPLATE_TABLE_NAME}" (
  "id" TEXT PRIMARY KEY,
  "organizationId" TEXT NOT NULL,
  "templateId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "personasJson" TEXT NOT NULL,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
)`);
    await tx.$executeRawUnsafe(
        `CREATE UNIQUE INDEX IF NOT EXISTS "idx_AdminDelegatedPersonaAssignment_org_member" ON "${ADMIN_PERSONA_ASSIGNMENT_TABLE_NAME}" ("organizationId", "memberId")`
    );
    await tx.$executeRawUnsafe(
        `CREATE INDEX IF NOT EXISTS "idx_AdminDelegatedPersonaAssignment_org_expires" ON "${ADMIN_PERSONA_ASSIGNMENT_TABLE_NAME}" ("organizationId", "expiresAt", "assignedAt")`
    );
    await tx.$executeRawUnsafe(
        `CREATE UNIQUE INDEX IF NOT EXISTS "idx_AdminDelegatedPersonaTemplate_org_template" ON "${ADMIN_PERSONA_TEMPLATE_TABLE_NAME}" ("organizationId", "templateId")`
    );
    await tx.$executeRawUnsafe(
        `CREATE INDEX IF NOT EXISTS "idx_AdminDelegatedPersonaTemplate_org_updatedAt" ON "${ADMIN_PERSONA_TEMPLATE_TABLE_NAME}" ("organizationId", "updatedAt")`
    );
}

async function listDelegatedPersonaAssignmentsFromStore(tx, organizationId, options = {}) {
    const orgId = sanitizeText(organizationId, 120);
    if (!orgId) return [];
    await ensureAdminPersonaTables(tx);
    const limit = Math.max(1, Math.min(10000, Number.parseInt(String(options.limit), 10) || 1000));
    const rows = await queryStore(tx,
        `SELECT * FROM "${ADMIN_PERSONA_ASSIGNMENT_TABLE_NAME}" WHERE "organizationId" = ? ORDER BY "assignedAt" DESC, "id" DESC LIMIT ?`,
        orgId,
        limit
    );
    const includeExpired = Boolean(options.includeExpired);
    const nowMs = Date.now();
    return (Array.isArray(rows) ? rows : [])
        .map((row) => normalizeDelegatedPersonaAssignmentFromSqlRow(row))
        .filter(Boolean)
        .filter((row) => includeExpired || !isExpired(row.expiresAt, nowMs));
}

async function getDelegatedPersonaAssignmentByMemberFromStore(tx, organizationId, memberId, options = {}) {
    const orgId = sanitizeText(organizationId, 120);
    const safeMemberId = sanitizeText(memberId, 120);
    if (!orgId || !safeMemberId) return null;
    await ensureAdminPersonaTables(tx);
    const rows = await queryStore(tx,
        `SELECT * FROM "${ADMIN_PERSONA_ASSIGNMENT_TABLE_NAME}" WHERE "organizationId" = ? AND "memberId" = ? LIMIT 1`,
        orgId,
        safeMemberId
    );
    const record = normalizeDelegatedPersonaAssignmentFromSqlRow(Array.isArray(rows) ? rows[0] : null);
    if (!record) return null;
    if (!Boolean(options.includeExpired) && isExpired(record.expiresAt, Date.now())) return null;
    return record;
}

async function upsertDelegatedPersonaAssignmentInStore(tx, options = {}) {
    const record = normalizeDelegatedPersonaAssignmentRecord(options, {
        organizationId: options.organizationId,
        memberId: options.memberId,
    });
    if (!record) return null;
    await ensureAdminPersonaTables(tx);
    const nowIso = normalizeIsoDateOrEmpty(options.nowIso) || new Date().toISOString();
    await executeStore(tx,
        `INSERT INTO "${ADMIN_PERSONA_ASSIGNMENT_TABLE_NAME}" (
            "id", "organizationId", "memberId", "personasJson", "reason",
            "assignedAt", "assignedByMemberId", "expiresAt", "createdAt", "updatedAt"
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT("organizationId", "memberId") DO UPDATE SET
            "personasJson" = excluded."personasJson",
            "reason" = excluded."reason",
            "assignedAt" = excluded."assignedAt",
            "assignedByMemberId" = excluded."assignedByMemberId",
            "expiresAt" = excluded."expiresAt",
            "updatedAt" = excluded."updatedAt"`,
        record.id,
        record.organizationId,
        record.memberId,
        safeJsonString(record.personas),
        record.reason || null,
        normalizeIsoDateOrNull(record.assignedAt) || nowIso,
        record.assignedByMemberId || null,
        normalizeIsoDateOrNull(record.expiresAt),
        normalizeIsoDateOrNull(record.createdAt) || nowIso,
        nowIso
    );
    return getDelegatedPersonaAssignmentByMemberFromStore(tx, record.organizationId, record.memberId, {
        includeExpired: true,
    });
}

async function deleteDelegatedPersonaAssignmentInStore(tx, organizationId, memberId) {
    const orgId = sanitizeText(organizationId, 120);
    const safeMemberId = sanitizeText(memberId, 120);
    if (!orgId || !safeMemberId) return false;
    await ensureAdminPersonaTables(tx);
    await executeStore(tx,
        `DELETE FROM "${ADMIN_PERSONA_ASSIGNMENT_TABLE_NAME}" WHERE "organizationId" = ? AND "memberId" = ?`,
        orgId,
        safeMemberId
    );
    return true;
}

async function listDelegatedPersonaTemplatesFromStore(tx, organizationId, options = {}) {
    const orgId = sanitizeText(organizationId, 120);
    if (!orgId) return [];
    await ensureAdminPersonaTables(tx);
    const limit = Math.max(1, Math.min(200, Number.parseInt(String(options.limit), 10) || 40));
    const rows = await queryStore(tx,
        `SELECT * FROM "${ADMIN_PERSONA_TEMPLATE_TABLE_NAME}" WHERE "organizationId" = ? ORDER BY "updatedAt" DESC, "id" DESC LIMIT ?`,
        orgId,
        limit
    );
    return (Array.isArray(rows) ? rows : [])
        .map((row) => normalizeDelegatedPersonaTemplateFromSqlRow(row))
        .filter(Boolean);
}

async function getDelegatedPersonaTemplateByIdFromStore(tx, organizationId, templateId) {
    const orgId = sanitizeText(organizationId, 120);
    const safeTemplateId = sanitizeText(templateId, 120);
    if (!orgId || !safeTemplateId) return null;
    await ensureAdminPersonaTables(tx);
    const rows = await queryStore(tx,
        `SELECT * FROM "${ADMIN_PERSONA_TEMPLATE_TABLE_NAME}" WHERE "organizationId" = ? AND "templateId" = ? LIMIT 1`,
        orgId,
        safeTemplateId
    );
    return normalizeDelegatedPersonaTemplateFromSqlRow(Array.isArray(rows) ? rows[0] : null);
}

async function upsertDelegatedPersonaTemplateInStore(tx, options = {}) {
    const record = normalizeDelegatedPersonaTemplateRecord(options, {
        organizationId: options.organizationId,
        templateId: options.templateId,
    });
    if (!record) return null;
    await ensureAdminPersonaTables(tx);
    const nowIso = normalizeIsoDateOrEmpty(options.nowIso) || new Date().toISOString();
    await executeStore(tx,
        `INSERT INTO "${ADMIN_PERSONA_TEMPLATE_TABLE_NAME}" (
            "id", "organizationId", "templateId", "name", "description", "personasJson", "createdAt", "updatedAt"
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT("organizationId", "templateId") DO UPDATE SET
            "name" = excluded."name",
            "description" = excluded."description",
            "personasJson" = excluded."personasJson",
            "updatedAt" = excluded."updatedAt"`,
        record.id,
        record.organizationId,
        record.templateId,
        record.name,
        record.description || null,
        safeJsonString(record.personas),
        normalizeIsoDateOrNull(record.createdAt) || nowIso,
        nowIso
    );
    return getDelegatedPersonaTemplateByIdFromStore(tx, record.organizationId, record.templateId);
}

async function deleteDelegatedPersonaTemplateInStore(tx, organizationId, templateId) {
    const orgId = sanitizeText(organizationId, 120);
    const safeTemplateId = sanitizeText(templateId, 120);
    if (!orgId || !safeTemplateId) return false;
    await ensureAdminPersonaTables(tx);
    await executeStore(tx,
        `DELETE FROM "${ADMIN_PERSONA_TEMPLATE_TABLE_NAME}" WHERE "organizationId" = ? AND "templateId" = ?`,
        orgId,
        safeTemplateId
    );
    return true;
}

async function migrateMetadataPersonaAssignmentsToStore(tx, options = {}) {
    const orgId = sanitizeText(options.organizationId, 120);
    const records = toObjectOrEmpty(options.records);
    if (!orgId || Object.keys(records).length < 1) {
        return { migratedCount: 0, legacyCount: 0 };
    }
    await ensureAdminPersonaTables(tx);
    let migratedCount = 0;
    for (const [memberId, row] of Object.entries(records)) {
        const saved = await upsertDelegatedPersonaAssignmentInStore(tx, {
            organizationId: orgId,
            memberId,
            personas: row?.personas,
            reason: row?.reason,
            assignedAt: row?.assignedAt,
            assignedByMemberId: row?.assignedByMemberId,
            expiresAt: row?.expiresAt,
            nowIso: options.nowIso,
        });
        if (saved) migratedCount += 1;
    }
    return {
        migratedCount,
        legacyCount: Object.keys(records).length,
    };
}

async function migrateMetadataPersonaTemplatesToStore(tx, options = {}) {
    const orgId = sanitizeText(options.organizationId, 120);
    const templates = Array.isArray(options.templates) ? options.templates : [];
    if (!orgId || templates.length < 1) {
        return { migratedCount: 0, legacyCount: 0 };
    }
    await ensureAdminPersonaTables(tx);
    let migratedCount = 0;
    for (const row of templates) {
        const saved = await upsertDelegatedPersonaTemplateInStore(tx, {
            organizationId: orgId,
            templateId: row?.id || row?.templateId,
            name: row?.name,
            description: row?.description,
            personas: row?.personas,
            createdAt: row?.createdAt,
            updatedAt: row?.updatedAt,
            nowIso: options.nowIso,
        });
        if (saved) migratedCount += 1;
    }
    return {
        migratedCount,
        legacyCount: templates.length,
    };
}

module.exports = {
    ADMIN_DELEGATED_PERSONAS,
    ADMIN_PERSONA_ASSIGNMENT_TABLE_NAME,
    ADMIN_PERSONA_TEMPLATE_TABLE_NAME,
    normalizeAdminDelegatedPersona,
    normalizeDelegatedPersonaList,
    normalizeDelegatedPersonaAssignmentRecord,
    normalizeDelegatedPersonaTemplateRecord,
    ensureAdminPersonaTables,
    listDelegatedPersonaAssignmentsFromStore,
    getDelegatedPersonaAssignmentByMemberFromStore,
    upsertDelegatedPersonaAssignmentInStore,
    deleteDelegatedPersonaAssignmentInStore,
    listDelegatedPersonaTemplatesFromStore,
    getDelegatedPersonaTemplateByIdFromStore,
    upsertDelegatedPersonaTemplateInStore,
    deleteDelegatedPersonaTemplateInStore,
    migrateMetadataPersonaAssignmentsToStore,
    migrateMetadataPersonaTemplatesToStore,
};
