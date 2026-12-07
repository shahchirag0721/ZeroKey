const { usesPostgresql, queryStore, executeStore } = require('../prisma/storeSql');
const ADMIN_DUAL_CONTROL_TABLE_NAME = 'AdminDualControlApproval';
const ADMIN_DUAL_CONTROL_TERMINAL_STATUSES = new Set(['consumed', 'denied', 'expired']);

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

function normalizeDualControlStatus(value) {
    const safe = sanitizeText(value, 40).toLowerCase();
    if (safe === 'pending' || safe === 'approved' || safe === 'denied' || safe === 'consumed' || safe === 'expired') {
        return safe;
    }
    return 'pending';
}

function normalizeDualControlAction(value, allowedActions) {
    const safe = sanitizeText(value, 120).toLowerCase();
    if (!safe) return '';
    const safeAllowed = allowedActions instanceof Set ? allowedActions : null;
    if (safeAllowed && safeAllowed.size > 0 && !safeAllowed.has(safe)) return '';
    return safe;
}

function normalizeDualControlRecord(recordId, value, options = {}) {
    const safeId = sanitizeText(recordId || value?.id, 120);
    if (!safeId) return null;
    const payload = toObjectOrEmpty(value);
    const action = normalizeDualControlAction(payload.action, options.allowedActions);
    if (!action) return null;
    return {
        id: safeId,
        organizationId: sanitizeText(payload.organizationId || options.organizationId, 120),
        action,
        status: normalizeDualControlStatus(payload.status),
        targetType: sanitizeText(payload.targetType, 80),
        targetId: sanitizeText(payload.targetId, 120),
        requestedByMemberId: sanitizeText(payload.requestedByMemberId, 120),
        requestedReason: sanitizeText(payload.requestedReason, 280),
        createdAt: normalizeIsoDateOrEmpty(payload.createdAt) || new Date().toISOString(),
        expiresAt: normalizeIsoDateOrEmpty(payload.expiresAt),
        approvedByMemberId: sanitizeText(payload.approvedByMemberId, 120),
        approvedAt: normalizeIsoDateOrEmpty(payload.approvedAt),
        deniedByMemberId: sanitizeText(payload.deniedByMemberId, 120),
        deniedAt: normalizeIsoDateOrEmpty(payload.deniedAt),
        deniedReason: sanitizeText(payload.deniedReason, 280),
        consumedByMemberId: sanitizeText(payload.consumedByMemberId, 120),
        consumedAt: normalizeIsoDateOrEmpty(payload.consumedAt),
        subjectDigest: sanitizeText(payload.subjectDigest, 160),
    };
}

function normalizeDualControlRecordFromSqlRow(row, options = {}) {
    const safe = toObjectOrEmpty(row);
    return normalizeDualControlRecord(safe.id, {
        id: safe.id,
        organizationId: safe.organizationId,
        action: safe.action,
        status: safe.status,
        targetType: safe.targetType,
        targetId: safe.targetId,
        requestedByMemberId: safe.requestedByMemberId,
        requestedReason: safe.requestedReason,
        createdAt: safe.createdAt,
        expiresAt: safe.expiresAt,
        approvedByMemberId: safe.approvedByMemberId,
        approvedAt: safe.approvedAt,
        deniedByMemberId: safe.deniedByMemberId,
        deniedAt: safe.deniedAt,
        deniedReason: safe.deniedReason,
        consumedByMemberId: safe.consumedByMemberId,
        consumedAt: safe.consumedAt,
        subjectDigest: safe.subjectDigest,
    }, options);
}

function resolveEffectiveStatus(record, nowMs = Date.now()) {
    const safe = toObjectOrEmpty(record);
    const status = normalizeDualControlStatus(safe.status);
    const expiresAt = normalizeIsoDateOrEmpty(safe.expiresAt);
    if (status !== 'pending' || !expiresAt) return status;
    const expiresAtMs = Date.parse(expiresAt);
    if (!Number.isFinite(expiresAtMs)) return status;
    return expiresAtMs <= nowMs ? 'expired' : status;
}

async function ensureAdminDualControlTable(tx) {
    if (usesPostgresql()) return;
    await tx.$executeRawUnsafe(`
CREATE TABLE IF NOT EXISTS "${ADMIN_DUAL_CONTROL_TABLE_NAME}" (
  "id" TEXT PRIMARY KEY,
  "organizationId" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "targetType" TEXT,
  "targetId" TEXT,
  "requestedByMemberId" TEXT,
  "requestedReason" TEXT,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" DATETIME,
  "approvedByMemberId" TEXT,
  "approvedAt" DATETIME,
  "deniedByMemberId" TEXT,
  "deniedAt" DATETIME,
  "deniedReason" TEXT,
  "consumedByMemberId" TEXT,
  "consumedAt" DATETIME,
  "subjectDigest" TEXT
)`);
    await tx.$executeRawUnsafe(
        `CREATE INDEX IF NOT EXISTS "idx_AdminDualControlApproval_org_createdAt" ON "${ADMIN_DUAL_CONTROL_TABLE_NAME}" ("organizationId", "createdAt")`
    );
    await tx.$executeRawUnsafe(
        `CREATE INDEX IF NOT EXISTS "idx_AdminDualControlApproval_org_status_createdAt" ON "${ADMIN_DUAL_CONTROL_TABLE_NAME}" ("organizationId", "status", "createdAt")`
    );
    await tx.$executeRawUnsafe(
        `CREATE INDEX IF NOT EXISTS "idx_AdminDualControlApproval_org_action_createdAt" ON "${ADMIN_DUAL_CONTROL_TABLE_NAME}" ("organizationId", "action", "createdAt")`
    );
}

async function pruneAdminDualControlRecords(tx, organizationId, maxRecords = 300) {
    const orgId = sanitizeText(organizationId, 120);
    const safeMax = Math.max(50, Math.min(5000, Number.parseInt(String(maxRecords), 10) || 300));
    if (!orgId) return;
    await ensureAdminDualControlTable(tx);
    await executeStore(tx,
        `DELETE FROM "${ADMIN_DUAL_CONTROL_TABLE_NAME}" WHERE "organizationId" = ? AND "id" NOT IN (
            SELECT "id" FROM "${ADMIN_DUAL_CONTROL_TABLE_NAME}" WHERE "organizationId" = ? ORDER BY "createdAt" DESC, "id" DESC LIMIT ?
        )`,
        orgId,
        orgId,
        safeMax
    );
}

async function listAdminDualControlApprovalsFromStore(tx, organizationId, options = {}) {
    const orgId = sanitizeText(organizationId, 120);
    if (!orgId) return [];
    await ensureAdminDualControlTable(tx);
    const includeTerminal = Boolean(options.includeTerminal);
    const safeLimit = Math.max(1, Math.min(5000, Number.parseInt(String(options.limit), 10) || 300));
    const rows = await queryStore(tx,
        `SELECT * FROM "${ADMIN_DUAL_CONTROL_TABLE_NAME}" WHERE "organizationId" = ? ORDER BY "createdAt" DESC, "id" DESC LIMIT ?`,
        orgId,
        safeLimit
    );
    const nowMs = Date.now();
    const records = (Array.isArray(rows) ? rows : [])
        .map((row) => normalizeDualControlRecordFromSqlRow(row, {
            allowedActions: options.allowedActions,
            organizationId: orgId,
        }))
        .filter(Boolean)
        .map((record) => ({
            ...record,
            status: resolveEffectiveStatus(record, nowMs),
        }))
        .filter((record) => includeTerminal || !ADMIN_DUAL_CONTROL_TERMINAL_STATUSES.has(record.status));
    return records;
}

async function findAdminDualControlApprovalById(tx, organizationId, approvalId, options = {}) {
    const orgId = sanitizeText(organizationId, 120);
    const safeApprovalId = sanitizeText(approvalId, 120);
    if (!orgId || !safeApprovalId) return null;
    await ensureAdminDualControlTable(tx);
    const rows = await queryStore(tx,
        `SELECT * FROM "${ADMIN_DUAL_CONTROL_TABLE_NAME}" WHERE "organizationId" = ? AND "id" = ? LIMIT 1`,
        orgId,
        safeApprovalId
    );
    const record = normalizeDualControlRecordFromSqlRow(Array.isArray(rows) ? rows[0] : null, {
        allowedActions: options.allowedActions,
        organizationId: orgId,
    });
    if (!record) return null;
    return {
        ...record,
        status: resolveEffectiveStatus(record, Date.now()),
    };
}

async function migrateMetadataApprovalsToStore(tx, options = {}) {
    const orgId = sanitizeText(options.organizationId, 120);
    if (!orgId) return { migratedCount: 0, legacyCount: 0 };
    const rawApprovals = toObjectOrEmpty(options.approvals);
    const records = Object.values(rawApprovals)
        .map((row) => normalizeDualControlRecord(row?.id, row, {
            allowedActions: options.allowedActions,
            organizationId: orgId,
        }))
        .filter(Boolean);
    if (records.length < 1) return { migratedCount: 0, legacyCount: 0 };
    await ensureAdminDualControlTable(tx);
    let migratedCount = 0;
    for (const row of records) {
        await executeStore(tx,
            `INSERT INTO "${ADMIN_DUAL_CONTROL_TABLE_NAME}" (
                "id", "organizationId", "action", "status", "targetType", "targetId",
                "requestedByMemberId", "requestedReason", "createdAt", "expiresAt",
                "approvedByMemberId", "approvedAt", "deniedByMemberId", "deniedAt",
                "deniedReason", "consumedByMemberId", "consumedAt", "subjectDigest"
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
            row.id,
            orgId,
            row.action,
            row.status,
            row.targetType || null,
            row.targetId || null,
            row.requestedByMemberId || null,
            row.requestedReason || null,
            normalizeIsoDateOrNull(row.createdAt) || new Date().toISOString(),
            normalizeIsoDateOrNull(row.expiresAt),
            row.approvedByMemberId || null,
            normalizeIsoDateOrNull(row.approvedAt),
            row.deniedByMemberId || null,
            normalizeIsoDateOrNull(row.deniedAt),
            row.deniedReason || null,
            row.consumedByMemberId || null,
            normalizeIsoDateOrNull(row.consumedAt),
            row.subjectDigest || null
        );
        const persisted = await findAdminDualControlApprovalById(tx, orgId, row.id, {
            allowedActions: options.allowedActions,
        });
        if (persisted) migratedCount += 1;
    }
    await pruneAdminDualControlRecords(tx, orgId, options.maxRecords || 300);
    return {
        migratedCount,
        legacyCount: records.length,
    };
}

async function createAdminDualControlApprovalInStore(tx, options = {}) {
    const orgId = sanitizeText(options.organizationId, 120);
    const record = normalizeDualControlRecord(options.record?.id, options.record, {
        allowedActions: options.allowedActions,
        organizationId: orgId,
    });
    if (!orgId || !record) return null;
    await ensureAdminDualControlTable(tx);
    await executeStore(tx,
        `INSERT INTO "${ADMIN_DUAL_CONTROL_TABLE_NAME}" (
            "id", "organizationId", "action", "status", "targetType", "targetId",
            "requestedByMemberId", "requestedReason", "createdAt", "expiresAt",
            "approvedByMemberId", "approvedAt", "deniedByMemberId", "deniedAt",
            "deniedReason", "consumedByMemberId", "consumedAt", "subjectDigest"
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        record.id,
        orgId,
        record.action,
        record.status,
        record.targetType || null,
        record.targetId || null,
        record.requestedByMemberId || null,
        record.requestedReason || null,
        normalizeIsoDateOrNull(record.createdAt) || new Date().toISOString(),
        normalizeIsoDateOrNull(record.expiresAt),
        record.approvedByMemberId || null,
        normalizeIsoDateOrNull(record.approvedAt),
        record.deniedByMemberId || null,
        normalizeIsoDateOrNull(record.deniedAt),
        record.deniedReason || null,
        record.consumedByMemberId || null,
        normalizeIsoDateOrNull(record.consumedAt),
        record.subjectDigest || null
    );
    await pruneAdminDualControlRecords(tx, orgId, options.maxRecords || 300);
    return findAdminDualControlApprovalById(tx, orgId, record.id, {
        allowedActions: options.allowedActions,
    });
}

async function approveAdminDualControlApprovalInStore(tx, options = {}) {
    const orgId = sanitizeText(options.organizationId, 120);
    const approvalId = sanitizeText(options.approvalId, 120);
    const actorMemberId = sanitizeText(options.actorMemberId, 120);
    const decisionReason = sanitizeText(options.decisionReason, 280);
    const nowIso = normalizeIsoDateOrEmpty(options.nowIso) || new Date().toISOString();
    if (!orgId || !approvalId || !actorMemberId) {
        return {
            ok: false,
            statusCode: 400,
            code: 'ADMIN_VALIDATION_FAILED',
            error: 'orgId, approvalId and actorMemberId are required.',
        };
    }
    const current = await findAdminDualControlApprovalById(tx, orgId, approvalId, {
        allowedActions: options.allowedActions,
    });
    if (!current) {
        return {
            ok: false,
            statusCode: 404,
            code: 'ORG_NOT_FOUND',
            error: 'Dual-control approval not found.',
        };
    }
    if (current.status !== 'pending') {
        return {
            ok: false,
            statusCode: 409,
            code: 'ADMIN_APPROVAL_CONFLICT',
            error: 'Dual-control approval is not pending.',
        };
    }
    if (current.requestedByMemberId === actorMemberId) {
        return {
            ok: false,
            statusCode: 403,
            code: 'ADMIN_FORBIDDEN',
            error: 'Requester cannot self-approve dual-control action.',
        };
    }
    if (current.expiresAt) {
        const expiresAtMs = Date.parse(current.expiresAt);
        if (Number.isFinite(expiresAtMs) && expiresAtMs <= Date.now()) {
            await tx.adminDualControlApproval.updateMany({
                where: { id: approvalId, organizationId: orgId, status: 'pending', expiresAt: { lte: new Date() } },
                data: { status: 'expired' },
            });
            return {
                ok: false,
                statusCode: 409,
                code: 'ADMIN_APPROVAL_CONFLICT',
                error: 'Dual-control approval is expired.',
            };
        }
    }
    const approved = await tx.adminDualControlApproval.updateMany({
        where: {
            id: approvalId, organizationId: orgId, action: current.action, status: 'pending',
            AND: [
                { OR: [{ requestedByMemberId: null }, { requestedByMemberId: { not: actorMemberId } }] },
                { OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
            ],
        },
        data: {
            status: 'approved', approvedByMemberId: actorMemberId, approvedAt: new Date(nowIso),
            deniedByMemberId: null, deniedAt: null, deniedReason: null,
        },
    });
    if (approved.count !== 1) {
        return { ok: false, statusCode: 409, code: 'ADMIN_APPROVAL_CONFLICT', error: 'Dual-control approval is no longer pending.' };
    }
    await pruneAdminDualControlRecords(tx, orgId, options.maxRecords || 300);
    const approval = await findAdminDualControlApprovalById(tx, orgId, approvalId, {
        allowedActions: options.allowedActions,
    });
    if (!approval) {
        return {
            ok: false,
            statusCode: 404,
            code: 'ORG_NOT_FOUND',
            error: 'Dual-control approval not found.',
        };
    }
    return {
        ok: true,
        approval: {
            ...approval,
            decisionReason,
        },
    };
}

async function consumeAdminDualControlApprovalInStore(tx, options = {}) {
    const orgId = sanitizeText(options.organizationId, 120);
    const approvalId = sanitizeText(options.approvalId, 120);
    const actorMemberId = sanitizeText(options.actorMemberId, 120);
    const action = normalizeDualControlAction(options.action, options.allowedActions);
    const subjectDigest = sanitizeText(options.subjectDigest, 160);
    if (!orgId || !approvalId || !actorMemberId || !action || !subjectDigest) {
        return {
            ok: false,
            statusCode: 403,
            code: 'ADMIN_APPROVAL_REQUIRED',
            error: 'Dual-control approval is required for this action.',
            approvalRequired: true,
        };
    }
    const current = await findAdminDualControlApprovalById(tx, orgId, approvalId, {
        allowedActions: options.allowedActions,
    });
    if (!current) {
        return {
            ok: false,
            statusCode: 403,
            code: 'ADMIN_APPROVAL_REQUIRED',
            error: 'Valid dual-control approval is required for this action.',
            approvalRequired: true,
        };
    }
    if (current.action !== action) {
        return {
            ok: false,
            statusCode: 403,
            code: 'ADMIN_APPROVAL_REQUIRED',
            error: 'Dual-control approval action mismatch.',
            approvalRequired: true,
        };
    }
    if (current.requestedByMemberId !== actorMemberId) {
        return {
            ok: false,
            statusCode: 403,
            code: 'ADMIN_APPROVAL_FORBIDDEN',
            error: 'Dual-control approval requester mismatch.',
            approvalRequired: true,
        };
    }
    if (current.subjectDigest !== subjectDigest) {
        return {
            ok: false,
            statusCode: 403,
            code: 'ADMIN_APPROVAL_REQUIRED',
            error: 'Dual-control approval scope mismatch.',
            approvalRequired: true,
        };
    }
    if (current.status !== 'approved') {
        return {
            ok: false,
            statusCode: 403,
            code: 'ADMIN_APPROVAL_REQUIRED',
            error: 'Dual-control approval is not approved.',
            approvalRequired: true,
        };
    }
    if (!current.approvedByMemberId || current.approvedByMemberId === actorMemberId) {
        return {
            ok: false,
            statusCode: 403,
            code: 'ADMIN_APPROVAL_FORBIDDEN',
            error: 'Dual-control approval requires a separate approver.',
            approvalRequired: true,
        };
    }
    if (current.expiresAt) {
        const expiresAtMs = Date.parse(current.expiresAt);
        if (Number.isFinite(expiresAtMs) && expiresAtMs <= Date.now()) {
            await tx.adminDualControlApproval.updateMany({
                where: { id: approvalId, organizationId: orgId, status: 'approved', expiresAt: { lte: new Date() } },
                data: { status: 'expired' },
            });
            return {
                ok: false,
                statusCode: 403,
                code: 'ADMIN_APPROVAL_REQUIRED',
                error: 'Dual-control approval is expired.',
                approvalRequired: true,
            };
        }
    }
    const now = new Date();
    const consumed = await tx.adminDualControlApproval.updateMany({
        where: {
            id: approvalId, organizationId: orgId, action, subjectDigest, status: 'approved',
            requestedByMemberId: actorMemberId, approvedByMemberId: current.approvedByMemberId,
            OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
        },
        data: { status: 'consumed', consumedByMemberId: actorMemberId, consumedAt: now },
    });
    if (consumed.count !== 1) {
        return { ok: false, statusCode: 403, code: 'ADMIN_APPROVAL_REQUIRED', error: 'Dual-control approval is no longer available.', approvalRequired: true };
    }
    await pruneAdminDualControlRecords(tx, orgId, options.maxRecords || 300);
    const consumedApproval = await findAdminDualControlApprovalById(tx, orgId, approvalId, {
        allowedActions: options.allowedActions,
    });
    return {
        ok: true,
        consumedApproval,
    };
}

module.exports = {
    ADMIN_DUAL_CONTROL_TABLE_NAME,
    ADMIN_DUAL_CONTROL_TERMINAL_STATUSES,
    normalizeDualControlStatus,
    ensureAdminDualControlTable,
    pruneAdminDualControlRecords,
    listAdminDualControlApprovalsFromStore,
    findAdminDualControlApprovalById,
    migrateMetadataApprovalsToStore,
    createAdminDualControlApprovalInStore,
    approveAdminDualControlApprovalInStore,
    consumeAdminDualControlApprovalInStore,
};
