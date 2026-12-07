const { usesPostgresql, queryStore, executeStore, memberIdMatchesJson } = require('../prisma/storeSql');
const crypto = require('node:crypto');
const { sanitizeText, toObjectOrEmpty } = require('../lib/normalization');

const ADMIN_ACCESS_REVIEW_TABLE_NAME = 'AdminAccessReview';
const ADMIN_ACCESS_REVIEW_MAX_REVIEWS = 300;
const ADMIN_ACCESS_REVIEW_MAX_SNAPSHOT_ENTRIES = 10000;
const ADMIN_ACCESS_REVIEW_STATUSES = new Set(['open', 'in_review', 'completed', 'closed']);
const ADMIN_ACCESS_REVIEW_DECISIONS = new Set(['approve', 'revoke', 'needs_review', 'exception']);

function safeJsonParse(value, fallback) {
    const raw = String(value || '').trim();
    if (!raw) return fallback;
    try {
        return JSON.parse(raw);
    } catch {
        return fallback;
    }
}

function safeJsonString(value) {
    try {
        return JSON.stringify(value ?? {});
    } catch {
        return '{}';
    }
}

function normalizeIsoDateOrEmpty(value) {
    if (value instanceof Date) return Number.isNaN(value.getTime()) ? '' : value.toISOString();
    const safe = String(value || '').trim();
    if (!safe) return '';
    const date = new Date(safe);
    if (Number.isNaN(date.getTime())) return '';
    return date.toISOString();
}

function normalizeSqlIsoOrNull(value) {
    return normalizeIsoDateOrEmpty(value) || null;
}

function normalizeMemberIdList(value, maxItems = 50) {
    const rows = Array.isArray(value) ? value : [value];
    return Array.from(new Set(
        rows
            .map((entry) => sanitizeText(entry, 120))
            .filter(Boolean)
    )).slice(0, maxItems);
}

function normalizeAccessReviewStatus(value, fallback = 'open') {
    const safe = sanitizeText(value, 40).toLowerCase();
    if (!ADMIN_ACCESS_REVIEW_STATUSES.has(safe)) return fallback;
    return safe;
}

function normalizeAccessReviewDecision(value, fallback = '') {
    const safe = sanitizeText(value, 40).toLowerCase();
    if (!ADMIN_ACCESS_REVIEW_DECISIONS.has(safe)) return fallback;
    return safe;
}

function createAccessReviewId() {
    return `aar_${crypto.randomBytes(10).toString('hex')}`;
}

function normalizeSnapshotEntry(value) {
    const payload = toObjectOrEmpty(value);
    const memberId = sanitizeText(payload.memberId, 120);
    if (!memberId) return null;
    const role = sanitizeText(payload.role, 40).toLowerCase() || 'member';
    const status = sanitizeText(payload.status, 40).toLowerCase() || 'active';
    const delegatedPersonas = normalizeMemberIdList(payload.delegatedPersonas, 12);
    const riskFlags = normalizeMemberIdList(payload.riskFlags, 20);
    return {
        memberId,
        role,
        status,
        joinedAt: normalizeIsoDateOrEmpty(payload.joinedAt),
        lastActiveAt: normalizeIsoDateOrEmpty(payload.lastActiveAt),
        delegatedPersonas,
        personaAssignedAt: normalizeIsoDateOrEmpty(payload.personaAssignedAt),
        personaExpiresAt: normalizeIsoDateOrEmpty(payload.personaExpiresAt),
        personaAssignedByMemberId: sanitizeText(payload.personaAssignedByMemberId, 120),
        personaReason: sanitizeText(payload.personaReason, 280),
        allowedTabs: normalizeMemberIdList(payload.allowedTabs, 30),
        adminCapabilities: normalizeMemberIdList(payload.adminCapabilities, 40),
        riskFlags,
    };
}

function normalizeSnapshot(value) {
    const rows = Array.isArray(value) ? value : [];
    return rows
        .map((entry) => normalizeSnapshotEntry(entry))
        .filter(Boolean)
        .slice(0, ADMIN_ACCESS_REVIEW_MAX_SNAPSHOT_ENTRIES);
}

function normalizeReviewDecisionEntry(value, fallback = {}) {
    const payload = toObjectOrEmpty(value);
    const memberId = sanitizeText(payload.memberId || fallback.memberId, 120);
    const decision = normalizeAccessReviewDecision(payload.decision || fallback.decision, '');
    if (!memberId || !decision) return null;
    return {
        memberId,
        decision,
        reason: sanitizeText(payload.reason || fallback.reason, 400),
        decidedByMemberId: sanitizeText(payload.decidedByMemberId || fallback.decidedByMemberId, 120),
        decidedAt: normalizeIsoDateOrEmpty(payload.decidedAt || fallback.decidedAt) || new Date().toISOString(),
    };
}

function normalizeReviewDecisions(value) {
    const rows = Array.isArray(value) ? value : [];
    const byMemberId = new Map();
    for (const row of rows) {
        const decision = normalizeReviewDecisionEntry(row);
        if (decision) byMemberId.set(decision.memberId, decision);
    }
    return Array.from(byMemberId.values());
}

function buildAccessReviewSummary(record) {
    const safeRecord = toObjectOrEmpty(record);
    const snapshot = normalizeSnapshot(safeRecord.snapshot);
    const decisions = normalizeReviewDecisions(safeRecord.decisions);
    const decisionByMemberId = new Map(decisions.map((decision) => [decision.memberId, decision]));
    const decisionCounts = {
        approve: 0,
        revoke: 0,
        needs_review: 0,
        exception: 0,
    };
    for (const decision of decisions) {
        if (Object.prototype.hasOwnProperty.call(decisionCounts, decision.decision)) {
            decisionCounts[decision.decision] += 1;
        }
    }
    return {
        snapshotCount: snapshot.length,
        delegatedPersonaCount: snapshot.filter((entry) => entry.delegatedPersonas.length > 0).length,
        privilegedRoleCount: snapshot.filter((entry) => entry.role === 'owner' || entry.role === 'admin').length,
        criticalPersonaCount: snapshot.filter((entry) => (
            entry.delegatedPersonas.includes('security_admin')
            || entry.delegatedPersonas.includes('continuity_admin')
        )).length,
        staleMemberCount: snapshot.filter((entry) => entry.riskFlags.includes('stale_member')).length,
        expiredPersonaCount: snapshot.filter((entry) => entry.riskFlags.includes('expired_persona')).length,
        expiringPersonaCount: snapshot.filter((entry) => entry.riskFlags.includes('expiring_persona')).length,
        decisionCount: decisions.length,
        pendingCount: snapshot.filter((entry) => !decisionByMemberId.has(entry.memberId)).length,
        decisions: decisionCounts,
    };
}

function normalizeAccessReviewRecord(value, fallback = {}, nowIso = new Date().toISOString()) {
    const payload = toObjectOrEmpty(value);
    const organizationId = sanitizeText(payload.organizationId || fallback.organizationId, 120);
    const id = sanitizeText(payload.id || fallback.id, 120) || createAccessReviewId();
    if (!organizationId || !id) return null;
    const snapshot = normalizeSnapshot(payload.snapshot || fallback.snapshot);
    const decisions = normalizeReviewDecisions(payload.decisions || fallback.decisions);
    const baseRecord = {
        id,
        organizationId,
        title: sanitizeText(payload.title || fallback.title, 160) || 'Admin access review',
        status: normalizeAccessReviewStatus(payload.status || fallback.status, 'open'),
        scope: toObjectOrEmpty(payload.scope || fallback.scope),
        reviewerMemberIds: normalizeMemberIdList(payload.reviewerMemberIds || fallback.reviewerMemberIds, 50),
        createdByMemberId: sanitizeText(payload.createdByMemberId || fallback.createdByMemberId, 120),
        createdAt: normalizeIsoDateOrEmpty(payload.createdAt || fallback.createdAt) || nowIso,
        dueAt: normalizeIsoDateOrEmpty(payload.dueAt || fallback.dueAt),
        completedAt: normalizeIsoDateOrEmpty(payload.completedAt || fallback.completedAt),
        updatedAt: normalizeIsoDateOrEmpty(payload.updatedAt || fallback.updatedAt) || nowIso,
        snapshot,
        decisions,
    };
    return {
        ...baseRecord,
        summary: buildAccessReviewSummary(baseRecord),
    };
}

function normalizeAccessReviewRecordFromSqlRow(row) {
    const safe = toObjectOrEmpty(row);
    return normalizeAccessReviewRecord({
        id: safe.id,
        organizationId: safe.organizationId,
        title: safe.title,
        status: safe.status,
        scope: safeJsonParse(safe.scopeJson, {}),
        reviewerMemberIds: safeJsonParse(safe.reviewerMemberIdsJson, []),
        createdByMemberId: safe.createdByMemberId,
        createdAt: safe.createdAt,
        dueAt: safe.dueAt,
        completedAt: safe.completedAt,
        updatedAt: safe.updatedAt,
        snapshot: safeJsonParse(safe.snapshotJson, []),
        decisions: safeJsonParse(safe.decisionsJson, []),
    });
}

async function ensureAdminAccessReviewTable(tx) {
    if (usesPostgresql()) return;
    await tx.$executeRawUnsafe(`
CREATE TABLE IF NOT EXISTS "${ADMIN_ACCESS_REVIEW_TABLE_NAME}" (
  "id" TEXT PRIMARY KEY,
  "organizationId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'open',
  "scopeJson" TEXT,
  "reviewerMemberIdsJson" TEXT,
  "createdByMemberId" TEXT,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "dueAt" DATETIME,
  "completedAt" DATETIME,
  "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "snapshotJson" TEXT,
  "decisionsJson" TEXT,
  "summaryJson" TEXT
)`);
    await tx.$executeRawUnsafe(
        `CREATE INDEX IF NOT EXISTS "idx_AdminAccessReview_org_status_updated" ON "${ADMIN_ACCESS_REVIEW_TABLE_NAME}" ("organizationId", "status", "updatedAt")`
    );
    await tx.$executeRawUnsafe(
        `CREATE INDEX IF NOT EXISTS "idx_AdminAccessReview_org_due" ON "${ADMIN_ACCESS_REVIEW_TABLE_NAME}" ("organizationId", "dueAt")`
    );
}

async function listAdminAccessReviewsFromStore(tx, organizationId, options = {}) {
    const orgId = sanitizeText(organizationId, 120);
    if (!orgId) return [];
    await ensureAdminAccessReviewTable(tx);
    const includeClosed = Boolean(options.includeClosed);
    const status = normalizeAccessReviewStatus(options.status, '');
    const reviewerMemberId = sanitizeText(options.reviewerMemberId, 120);
    const limit = Number.isFinite(Number(options.limit))
        ? Math.max(1, Math.min(ADMIN_ACCESS_REVIEW_MAX_REVIEWS, Number(options.limit)))
        : 50;
    const conditions = ['"organizationId" = ?'];
    const params = [orgId];
    if (!includeClosed) {
        conditions.push('"status" != ?');
        params.push('closed');
    }
    if (status) {
        conditions.push('"status" = ?');
        params.push(status);
    }
    if (reviewerMemberId) {
        conditions.push(memberIdMatchesJson('"reviewerMemberIdsJson"'));
        params.push(reviewerMemberId);
    }
    params.push(limit);
    const rows = await queryStore(tx,
        `SELECT * FROM "${ADMIN_ACCESS_REVIEW_TABLE_NAME}"
         WHERE ${conditions.join(' AND ')}
         ORDER BY "updatedAt" DESC, "id" DESC
         LIMIT ?`,
        ...params
    );
    return (Array.isArray(rows) ? rows : [])
        .map((row) => normalizeAccessReviewRecordFromSqlRow(row))
        .filter(Boolean);
}

async function findAdminAccessReviewById(tx, organizationId, reviewId) {
    const orgId = sanitizeText(organizationId, 120);
    const safeReviewId = sanitizeText(reviewId, 120);
    if (!orgId || !safeReviewId) return null;
    await ensureAdminAccessReviewTable(tx);
    const rows = await queryStore(tx,
        `SELECT *, CAST("updatedAt" AS TEXT) AS "revision" FROM "${ADMIN_ACCESS_REVIEW_TABLE_NAME}"
         WHERE "organizationId" = ? AND "id" = ? LIMIT 1`,
        orgId,
        safeReviewId
    );
    const row = rows[0];
    const review = normalizeAccessReviewRecordFromSqlRow(row);
    if (review) Object.defineProperty(review, 'storeRevision', { value: row.revision });
    return review;
}

async function createAdminAccessReviewInStore(tx, record) {
    const normalized = normalizeAccessReviewRecord(record);
    if (!normalized) return null;
    await ensureAdminAccessReviewTable(tx);
    await executeStore(tx,
        `INSERT INTO "${ADMIN_ACCESS_REVIEW_TABLE_NAME}" (
            "id", "organizationId", "title", "status", "scopeJson", "reviewerMemberIdsJson",
            "createdByMemberId", "createdAt", "dueAt", "completedAt", "updatedAt",
            "snapshotJson", "decisionsJson", "summaryJson"
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        normalized.id,
        normalized.organizationId,
        normalized.title,
        normalized.status,
        safeJsonString(normalized.scope),
        safeJsonString(normalized.reviewerMemberIds),
        normalized.createdByMemberId || null,
        normalizeSqlIsoOrNull(normalized.createdAt) || new Date().toISOString(),
        normalizeSqlIsoOrNull(normalized.dueAt),
        normalizeSqlIsoOrNull(normalized.completedAt),
        normalizeSqlIsoOrNull(normalized.updatedAt) || new Date().toISOString(),
        safeJsonString(normalized.snapshot),
        safeJsonString(normalized.decisions),
        safeJsonString(normalized.summary)
    );
    return findAdminAccessReviewById(tx, normalized.organizationId, normalized.id);
}

async function updateAdminAccessReviewInStore(tx, prior, record) {
    const next = normalizeAccessReviewRecord(record);
    if (!next || !prior?.storeRevision || next.id !== prior.id || next.organizationId !== prior.organizationId) return null;
    const updatedAt = new Date(Math.max(Date.parse(next.updatedAt), Date.parse(prior.updatedAt) + 1)).toISOString();
    const count = await executeStore(tx,
        `UPDATE "${ADMIN_ACCESS_REVIEW_TABLE_NAME}"
         SET "status" = ?, "completedAt" = ?, "updatedAt" = ?, "decisionsJson" = ?, "summaryJson" = ?
         WHERE "id" = ? AND "organizationId" = ? AND CAST("updatedAt" AS TEXT) = ?`,
        next.status, normalizeSqlIsoOrNull(next.completedAt), updatedAt, safeJsonString(next.decisions),
        safeJsonString(next.summary), prior.id, prior.organizationId, prior.storeRevision,
    );
    return count === 1 ? findAdminAccessReviewById(tx, prior.organizationId, prior.id) : null;
}

function createAccessReviewFromInput(input, options = {}) {
    const payload = toObjectOrEmpty(input);
    const nowIso = new Date().toISOString();
    const dueAt = normalizeIsoDateOrEmpty(payload.dueAt)
        || new Date(Date.now() + (14 * 24 * 60 * 60 * 1000)).toISOString();
    const snapshot = normalizeSnapshot(options.snapshot);
    if (snapshot.length < 1) {
        return {
            ok: false,
            code: 'ADMIN_VALIDATION_FAILED',
            error: 'Access review snapshot is empty.',
        };
    }
    return {
        ok: true,
        review: normalizeAccessReviewRecord({
            id: createAccessReviewId(),
            organizationId: options.organizationId,
            title: sanitizeText(payload.title, 160) || 'Quarterly admin access review',
            status: 'open',
            scope: {
                kind: sanitizeText(payload.scope?.kind || payload.kind, 80) || 'admin_access_review',
                includeDelegatedPersonas: payload.scope?.includeDelegatedPersonas !== false,
                includePrivilegedRoles: payload.scope?.includePrivilegedRoles !== false,
            },
            reviewerMemberIds: normalizeMemberIdList(payload.reviewerMemberIds || options.reviewerMemberIds, 50),
            createdByMemberId: options.createdByMemberId,
            createdAt: nowIso,
            dueAt,
            updatedAt: nowIso,
            snapshot,
            decisions: [],
        }, {}, nowIso),
    };
}

function applyAccessReviewDecision(review, input, options = {}) {
    const safeReview = normalizeAccessReviewRecord(review);
    if (!safeReview) {
        return {
            ok: false,
            statusCode: 404,
            code: 'ADMIN_ACCESS_REVIEW_NOT_FOUND',
            error: 'Access review not found.',
        };
    }
    if (safeReview.status === 'closed' || safeReview.status === 'completed') {
        return {
            ok: false,
            statusCode: 409,
            code: 'ADMIN_ACCESS_REVIEW_CLOSED',
            error: 'Access review is already closed.',
        };
    }
    const payload = toObjectOrEmpty(input);
    const memberId = sanitizeText(payload.memberId || payload.targetMemberId, 120);
    const decision = normalizeAccessReviewDecision(payload.decision, '');
    const reason = sanitizeText(payload.reason, 400);
    if (!memberId || !decision) {
        return {
            ok: false,
            statusCode: 400,
            code: 'ADMIN_VALIDATION_FAILED',
            error: 'memberId and valid decision are required.',
        };
    }
    const reviewerMemberId = sanitizeText(options.decidedByMemberId, 120);
    if (!reviewerMemberId || reviewerMemberId === memberId) {
        return {
            ok: false,
            statusCode: 403,
            code: 'ADMIN_ACCESS_REVIEW_INDEPENDENT_REVIEWER_REQUIRED',
            error: 'An independent reviewer is required for this decision.',
        };
    }
    if (reason.length < 8) {
        return {
            ok: false,
            statusCode: 400,
            code: 'ADMIN_VALIDATION_FAILED',
            error: 'Access review decision reason is required.',
        };
    }
    const snapshotMemberIds = new Set(safeReview.snapshot.map((entry) => entry.memberId));
    if (!snapshotMemberIds.has(memberId)) {
        return {
            ok: false,
            statusCode: 404,
            code: 'ADMIN_ACCESS_REVIEW_MEMBER_NOT_FOUND',
            error: 'Reviewed member is not part of this access review snapshot.',
        };
    }
    const nowIso = new Date().toISOString();
    const nextDecision = normalizeReviewDecisionEntry({
        memberId,
        decision,
        reason,
        decidedByMemberId: reviewerMemberId,
        decidedAt: nowIso,
    });
    const decisions = [
        ...safeReview.decisions.filter((entry) => entry.memberId !== memberId),
        nextDecision,
    ].filter(Boolean);
    const nextStatus = safeReview.status === 'open' ? 'in_review' : safeReview.status;
    const nextReview = normalizeAccessReviewRecord({
        ...safeReview,
        status: nextStatus,
        decisions,
        updatedAt: nowIso,
    }, safeReview, nowIso);
    return {
        ok: true,
        review: nextReview,
        decision: nextDecision,
    };
}

function closeAccessReview(review, input, options = {}) {
    const safeReview = normalizeAccessReviewRecord(review);
    if (!safeReview) {
        return {
            ok: false,
            statusCode: 404,
            code: 'ADMIN_ACCESS_REVIEW_NOT_FOUND',
            error: 'Access review not found.',
        };
    }
    if (safeReview.status === 'closed' || safeReview.status === 'completed') {
        return {
            ok: false,
            statusCode: 409,
            code: 'ADMIN_ACCESS_REVIEW_CLOSED',
            error: 'Access review is already closed.',
        };
    }
    if (safeReview.summary.pendingCount || safeReview.summary.decisions.needs_review) {
        return {
            ok: false,
            statusCode: 409,
            code: 'ADMIN_ACCESS_REVIEW_DECISIONS_PENDING',
            error: 'Complete the outstanding review decisions before closing.',
        };
    }
    const nowIso = new Date().toISOString();
    const payload = toObjectOrEmpty(input);
    const status = sanitizeText(payload.status, 40).toLowerCase() === 'closed' ? 'closed' : 'completed';
    return {
        ok: true,
        review: normalizeAccessReviewRecord({
            ...safeReview,
            status,
            completedAt: nowIso,
            updatedAt: nowIso,
            closedByMemberId: sanitizeText(options.closedByMemberId, 120),
        }, safeReview, nowIso),
    };
}

module.exports = {
    ADMIN_ACCESS_REVIEW_TABLE_NAME,
    ADMIN_ACCESS_REVIEW_MAX_REVIEWS,
    ADMIN_ACCESS_REVIEW_MAX_SNAPSHOT_ENTRIES,
    ADMIN_ACCESS_REVIEW_STATUSES,
    ADMIN_ACCESS_REVIEW_DECISIONS,
    normalizeAccessReviewStatus,
    normalizeAccessReviewDecision,
    normalizeSnapshot,
    normalizeAccessReviewRecord,
    ensureAdminAccessReviewTable,
    listAdminAccessReviewsFromStore,
    findAdminAccessReviewById,
    createAdminAccessReviewInStore,
    updateAdminAccessReviewInStore,
    createAccessReviewFromInput,
    applyAccessReviewDecision,
    closeAccessReview,
};
