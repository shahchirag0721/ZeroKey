const { usesPostgresql, queryStore, executeStore, memberIdMatchesJson } = require('../prisma/storeSql');
const crypto = require('node:crypto');
const { sanitizeText, toObjectOrEmpty } = require('../lib/normalization');

const ADMIN_INCIDENT_METADATA_KEY = 'adminIncidentCases';
const ADMIN_INCIDENT_TABLE_NAME = 'AdminIncidentCase';
const ADMIN_INCIDENT_MAX_CASES = 300;
const ADMIN_INCIDENT_MAX_TIMELINE_EVENTS = 50;
const ADMIN_INCIDENT_TIMELINE_MESSAGE_LIMIT = 500;
const ADMIN_INCIDENT_ALLOWED_STATUSES = new Set([
    'open',
    'investigating',
    'contained',
    'eradicating',
    'recovering',
    'resolved',
    'closed',
]);
const ADMIN_INCIDENT_ALLOWED_SEVERITIES = new Set([
    'low',
    'medium',
    'high',
    'critical',
]);
const ADMIN_INCIDENT_ALLOWED_CATEGORIES = new Set([
    'account_compromise',
    'credential_exposure',
    'data_access_anomaly',
    'integration_abuse',
    'insider_risk',
    'service_disruption',
    'unknown',
]);

function safeJsonParse(value) {
    const raw = String(value || '').trim();
    if (!raw) return null;
    try {
        return JSON.parse(raw);
    } catch {
        return null;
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

function normalizeListOfText(value, maxItems = 20, maxLength = 80) {
    const rows = Array.isArray(value) ? value : [value];
    return Array.from(new Set(
        rows
            .map((entry) => sanitizeText(entry, maxLength))
            .filter(Boolean)
    )).slice(0, maxItems);
}

function normalizeIncidentStatus(value, fallback = 'open') {
    const safe = sanitizeText(value, 40).toLowerCase();
    if (!ADMIN_INCIDENT_ALLOWED_STATUSES.has(safe)) return fallback;
    return safe;
}

function normalizeIncidentSeverity(value, fallback = 'medium') {
    const safe = sanitizeText(value, 40).toLowerCase();
    if (!ADMIN_INCIDENT_ALLOWED_SEVERITIES.has(safe)) return fallback;
    return safe;
}

function normalizeIncidentCategory(value, fallback = 'unknown') {
    const safe = sanitizeText(value, 80).toLowerCase().replace(/[^a-z0-9_]+/g, '_');
    if (!ADMIN_INCIDENT_ALLOWED_CATEGORIES.has(safe)) return fallback;
    return safe;
}

function normalizeIncidentId(value) {
    const safe = sanitizeText(value, 80).toLowerCase();
    const normalized = safe
        .replace(/[^a-z0-9_-]+/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-+|-+$/g, '');
    return normalized || '';
}

function createIncidentId() {
    return `inc_${crypto.randomBytes(10).toString('hex')}`;
}

function sha256Base64Url(value) {
    return crypto.createHash('sha256').update(String(value || ''), 'utf8').digest('base64url');
}

function buildIncidentCorrelationId(organizationId, incidentId) {
    const safeOrganizationId = sanitizeText(organizationId, 120);
    const safeIncidentId = normalizeIncidentId(incidentId);
    if (!safeOrganizationId || !safeIncidentId) return '';
    return `admin_incident_${sha256Base64Url(`${safeOrganizationId}:${safeIncidentId}`).slice(0, 32)}`;
}

function buildIncidentCorrelationPayload(incident, options = {}) {
    const safeIncident = normalizeIncidentRecord(incident);
    const organizationId = sanitizeText(options.organizationId, 120);
    if (!safeIncident || !organizationId) return null;
    const eventType = sanitizeText(options.eventType, 80).toLowerCase() || 'incident_event';
    return {
        v: 1,
        correlationId: buildIncidentCorrelationId(organizationId, safeIncident.id),
        organizationId,
        incidentId: safeIncident.id,
        eventType,
        status: safeIncident.status,
        severity: safeIncident.severity,
        category: safeIncident.category,
        ownerMemberId: safeIncident.ownerMemberId,
        responderMemberIds: safeIncident.responderMemberIds,
        responderCount: safeIncident.responderMemberIds.length,
    };
}

function normalizeIncidentEvent(value, fallback = {}, nowIso = new Date().toISOString()) {
    const payload = toObjectOrEmpty(value);
    const eventType = sanitizeText(payload.type || fallback.type || 'updated', 60).toLowerCase();
    return {
        id: normalizeIncidentId(payload.id || fallback.id || `evt_${crypto.randomBytes(8).toString('hex')}`),
        type: eventType || 'updated',
        at: normalizeIsoDateOrEmpty(payload.at || fallback.at) || nowIso,
        actorMemberId: sanitizeText(payload.actorMemberId || fallback.actorMemberId, 120),
        fromStatus: normalizeIncidentStatus(payload.fromStatus || fallback.fromStatus, ''),
        toStatus: normalizeIncidentStatus(payload.toStatus || fallback.toStatus, ''),
        message: sanitizeText(payload.message || fallback.message, ADMIN_INCIDENT_TIMELINE_MESSAGE_LIMIT),
    };
}

function normalizeIncidentRecord(value, fallback = {}, nowIso = new Date().toISOString()) {
    const payload = toObjectOrEmpty(value);
    const id = normalizeIncidentId(payload.id || fallback.id || createIncidentId());
    if (!id) return null;

    const createdAt = normalizeIsoDateOrEmpty(payload.createdAt || fallback.createdAt) || nowIso;
    const status = normalizeIncidentStatus(payload.status || fallback.status, 'open');
    const updatedAt = normalizeIsoDateOrEmpty(payload.updatedAt || fallback.updatedAt) || createdAt;
    const resolvedAtRaw = normalizeIsoDateOrEmpty(payload.resolvedAt || fallback.resolvedAt);
    const closedAtRaw = normalizeIsoDateOrEmpty(payload.closedAt || fallback.closedAt);
    const timelineInput = Array.isArray(payload.timeline) ? payload.timeline : [];
    const timeline = timelineInput
        .map((event, index) => normalizeIncidentEvent(event, { id: `evt_${id}_${index}` }, createdAt))
        .filter((event) => event && event.id)
        .slice(-ADMIN_INCIDENT_MAX_TIMELINE_EVENTS);

    return {
        id,
        correlationId: sanitizeText(payload.correlationId || fallback.correlationId, 160),
        title: sanitizeText(payload.title || fallback.title, 160),
        summary: sanitizeText(payload.summary || fallback.summary, 1000),
        status,
        severity: normalizeIncidentSeverity(payload.severity || fallback.severity, 'medium'),
        category: normalizeIncidentCategory(payload.category || fallback.category, 'unknown'),
        affectedScopes: normalizeListOfText(payload.affectedScopes || fallback.affectedScopes, 40, 120),
        tags: normalizeListOfText(payload.tags || fallback.tags, 30, 60),
        openedByMemberId: sanitizeText(payload.openedByMemberId || fallback.openedByMemberId, 120),
        ownerMemberId: sanitizeText(payload.ownerMemberId || fallback.ownerMemberId, 120),
        responderMemberIds: normalizeListOfText(payload.responderMemberIds || fallback.responderMemberIds, 50, 120),
        createdAt,
        updatedAt,
        resolvedAt: status === 'resolved' || status === 'closed' ? (resolvedAtRaw || updatedAt) : '',
        closedAt: status === 'closed' ? (closedAtRaw || updatedAt) : '',
        timeline,
    };
}

function resolveIncidentCasesFromMetadata(metadata, options = {}) {
    const includeClosed = Boolean(options.includeClosed);
    const raw = metadata?.[ADMIN_INCIDENT_METADATA_KEY];
    const nowIso = new Date().toISOString();
    const normalized = [];
    const rows = Array.isArray(raw) ? raw : Object.values(toObjectOrEmpty(raw));
    for (const row of rows) {
        const incident = normalizeIncidentRecord(row, {}, nowIso);
        if (!incident || !incident.title) continue;
        if (!includeClosed && incident.status === 'closed') continue;
        normalized.push(incident);
    }
    return normalized
        .sort((left, right) => String(right.updatedAt || '').localeCompare(String(left.updatedAt || '')))
        .slice(0, ADMIN_INCIDENT_MAX_CASES);
}

function serializeIncidentCasesToMetadata(cases) {
    const safeCases = Array.isArray(cases) ? cases : [];
    const encoded = {};
    const nowIso = new Date().toISOString();
    for (const row of safeCases) {
        const incident = normalizeIncidentRecord(row, {}, nowIso);
        if (!incident || !incident.title) continue;
        encoded[incident.id] = incident;
    }
    return encoded;
}

function normalizeIncidentRecordFromSqlRow(row) {
    // Creation defaults must never manufacture an incident from an empty lookup.
    if (!row || !normalizeIncidentId(row.id)) return null;
    const safe = toObjectOrEmpty(row);
    return normalizeIncidentRecord({
        id: safe.id,
        correlationId: safe.correlationId,
        title: safe.title,
        summary: safe.summary,
        status: safe.status,
        severity: safe.severity,
        category: safe.category,
        affectedScopes: safeJsonParse(safe.affectedScopesJson) || [],
        tags: safeJsonParse(safe.tagsJson) || [],
        openedByMemberId: safe.openedByMemberId,
        ownerMemberId: safe.ownerMemberId,
        responderMemberIds: safeJsonParse(safe.responderMemberIdsJson) || [],
        createdAt: safe.createdAt,
        updatedAt: safe.updatedAt,
        resolvedAt: safe.resolvedAt,
        closedAt: safe.closedAt,
        timeline: safeJsonParse(safe.timelineJson) || [],
    });
}

async function ensureAdminIncidentCaseTable(tx) {
    if (usesPostgresql()) return;
    await tx.$executeRawUnsafe(`
CREATE TABLE IF NOT EXISTS "${ADMIN_INCIDENT_TABLE_NAME}" (
  "id" TEXT PRIMARY KEY,
  "organizationId" TEXT NOT NULL,
  "correlationId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "summary" TEXT,
  "status" TEXT NOT NULL DEFAULT 'open',
  "severity" TEXT NOT NULL DEFAULT 'medium',
  "category" TEXT NOT NULL DEFAULT 'unknown',
  "openedByMemberId" TEXT,
  "ownerMemberId" TEXT,
  "responderMemberIdsJson" TEXT,
  "affectedScopesJson" TEXT,
  "tagsJson" TEXT,
  "timelineJson" TEXT,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "resolvedAt" DATETIME,
  "closedAt" DATETIME
)`);
    await tx.$executeRawUnsafe(
        `CREATE UNIQUE INDEX IF NOT EXISTS "idx_AdminIncidentCase_org_correlation" ON "${ADMIN_INCIDENT_TABLE_NAME}" ("organizationId", "correlationId")`
    );
    await tx.$executeRawUnsafe(
        `CREATE INDEX IF NOT EXISTS "idx_AdminIncidentCase_org_status_updated" ON "${ADMIN_INCIDENT_TABLE_NAME}" ("organizationId", "status", "updatedAt")`
    );
    await tx.$executeRawUnsafe(
        `CREATE INDEX IF NOT EXISTS "idx_AdminIncidentCase_org_severity_updated" ON "${ADMIN_INCIDENT_TABLE_NAME}" ("organizationId", "severity", "updatedAt")`
    );
}

async function listAdminIncidentCasesFromStore(tx, organizationId, options = {}) {
    const orgId = sanitizeText(organizationId, 120);
    if (!orgId) return [];
    await ensureAdminIncidentCaseTable(tx);
    const includeClosed = Boolean(options.includeClosed);
    const status = normalizeIncidentStatus(options.status, '');
    const severity = normalizeIncidentSeverity(options.severity, '');
    const category = normalizeIncidentCategory(options.category, '');
    const ownerMemberId = sanitizeText(options.ownerMemberId, 120);
    const responderMemberId = sanitizeText(options.responderMemberId, 120);
    const queryText = sanitizeText(options.query || options.q, 120);
    const limit = Number.isFinite(Number(options.limit))
        ? Math.max(1, Math.min(ADMIN_INCIDENT_MAX_CASES, Number(options.limit)))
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
    if (severity) {
        conditions.push('"severity" = ?');
        params.push(severity);
    }
    if (category) {
        conditions.push('"category" = ?');
        params.push(category);
    }
    if (ownerMemberId) {
        conditions.push('"ownerMemberId" = ?');
        params.push(ownerMemberId);
    }
    if (responderMemberId) {
        conditions.push(memberIdMatchesJson('"responderMemberIdsJson"'));
        params.push(responderMemberId);
    }
    if (queryText) {
        const match = usesPostgresql() ? 'ILIKE' : 'LIKE';
        conditions.push(`("title" ${match} ? ESCAPE '!' OR "summary" ${match} ? ESCAPE '!' OR "tagsJson" ${match} ? ESCAPE '!' OR "affectedScopesJson" ${match} ? ESCAPE '!')`);
        const like = `%${queryText.replace(/[!%_]/g, '!$&')}%`;
        params.push(like, like, like, like);
    }
    params.push(limit);
    const rows = await queryStore(tx,
        `SELECT * FROM "${ADMIN_INCIDENT_TABLE_NAME}"
         WHERE ${conditions.join(' AND ')}
         ORDER BY "updatedAt" DESC, "id" DESC
         LIMIT ?`,
        ...params
    );
    return (Array.isArray(rows) ? rows : [])
        .map((row) => normalizeIncidentRecordFromSqlRow(row))
        .filter(Boolean);
}

async function findAdminIncidentCaseById(tx, organizationId, incidentId) {
    const orgId = sanitizeText(organizationId, 120);
    const safeIncidentId = normalizeIncidentId(incidentId);
    if (!orgId || !safeIncidentId) return null;
    await ensureAdminIncidentCaseTable(tx);
    const rows = await queryStore(tx,
        `SELECT * FROM "${ADMIN_INCIDENT_TABLE_NAME}" WHERE "organizationId" = ? AND "id" = ? LIMIT 1`,
        orgId,
        safeIncidentId
    );
    const first = Array.isArray(rows) ? rows[0] : null;
    return normalizeIncidentRecordFromSqlRow(first);
}

async function upsertAdminIncidentCaseInStore(tx, organizationId, incident) {
    const orgId = sanitizeText(organizationId, 120);
    const normalized = normalizeIncidentRecord(incident);
    if (!orgId || !normalized || !normalized.id || !normalized.title) return null;
    await ensureAdminIncidentCaseTable(tx);
    const correlationId = normalized.correlationId || buildIncidentCorrelationId(orgId, normalized.id);
    await executeStore(tx,
        `INSERT INTO "${ADMIN_INCIDENT_TABLE_NAME}" (
            "id", "organizationId", "correlationId", "title", "summary",
            "status", "severity", "category", "openedByMemberId", "ownerMemberId",
            "responderMemberIdsJson", "affectedScopesJson", "tagsJson", "timelineJson",
            "createdAt", "updatedAt", "resolvedAt", "closedAt"
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT("id") DO UPDATE SET
            "correlationId" = excluded."correlationId",
            "title" = excluded."title",
            "summary" = excluded."summary",
            "status" = excluded."status",
            "severity" = excluded."severity",
            "category" = excluded."category",
            "openedByMemberId" = excluded."openedByMemberId",
            "ownerMemberId" = excluded."ownerMemberId",
            "responderMemberIdsJson" = excluded."responderMemberIdsJson",
            "affectedScopesJson" = excluded."affectedScopesJson",
            "tagsJson" = excluded."tagsJson",
            "timelineJson" = excluded."timelineJson",
            "updatedAt" = excluded."updatedAt",
            "resolvedAt" = excluded."resolvedAt",
            "closedAt" = excluded."closedAt"
        WHERE "${ADMIN_INCIDENT_TABLE_NAME}"."organizationId" = excluded."organizationId"`,
        normalized.id,
        orgId,
        correlationId,
        normalized.title,
        normalized.summary,
        normalized.status,
        normalized.severity,
        normalized.category,
        normalized.openedByMemberId || null,
        normalized.ownerMemberId || null,
        safeJsonString(normalized.responderMemberIds),
        safeJsonString(normalized.affectedScopes),
        safeJsonString(normalized.tags),
        safeJsonString(normalized.timeline),
        normalizeSqlIsoOrNull(normalized.createdAt) || new Date().toISOString(),
        normalizeSqlIsoOrNull(normalized.updatedAt) || new Date().toISOString(),
        normalizeSqlIsoOrNull(normalized.resolvedAt),
        normalizeSqlIsoOrNull(normalized.closedAt)
    );
    return findAdminIncidentCaseById(tx, orgId, normalized.id);
}

async function migrateMetadataIncidentCasesToTable(tx, options = {}) {
    const orgId = sanitizeText(options.organizationId, 120);
    if (!orgId) {
        return { migratedCount: 0, legacyCount: 0 };
    }
    const metadata = toObjectOrEmpty(options.metadata);
    const legacyIncidents = resolveIncidentCasesFromMetadata(metadata, { includeClosed: true });
    if (legacyIncidents.length < 1) {
        return { migratedCount: 0, legacyCount: 0 };
    }
    await ensureAdminIncidentCaseTable(tx);
    let migratedCount = 0;
    for (const incident of legacyIncidents) {
        const saved = await upsertAdminIncidentCaseInStore(tx, orgId, {
            ...incident,
            correlationId: incident.correlationId || buildIncidentCorrelationId(orgId, incident.id),
        });
        if (saved) migratedCount += 1;
    }
    return {
        migratedCount,
        legacyCount: legacyIncidents.length,
    };
}

function createIncidentFromInput(input, options = {}) {
    const payload = toObjectOrEmpty(input);
    const actorMemberId = sanitizeText(options.actorMemberId, 120);
    const nowIso = new Date().toISOString();
    const title = sanitizeText(payload.title, 160);
    if (!title) {
        return {
            ok: false,
            code: 'ADMIN_VALIDATION_FAILED',
            error: 'Incident title is required.',
        };
    }
    const status = normalizeIncidentStatus(payload.status, 'open');
    const incident = normalizeIncidentRecord({
        id: createIncidentId(),
        title,
        summary: payload.summary,
        status,
        severity: payload.severity,
        category: payload.category,
        affectedScopes: payload.affectedScopes,
        tags: payload.tags,
        openedByMemberId: actorMemberId,
        ownerMemberId: sanitizeText(payload.ownerMemberId, 120) || actorMemberId,
        responderMemberIds: payload.responderMemberIds,
        createdAt: nowIso,
        updatedAt: nowIso,
        resolvedAt: status === 'resolved' || status === 'closed' ? nowIso : '',
        closedAt: status === 'closed' ? nowIso : '',
        timeline: [
            {
                id: `evt_${createIncidentId()}`,
                type: 'created',
                at: nowIso,
                actorMemberId,
                toStatus: status,
                message: sanitizeText(payload.reason || payload.summary || 'Incident opened.', 280),
            },
        ],
    }, {}, nowIso);
    if (!incident) {
        return {
            ok: false,
            code: 'ADMIN_VALIDATION_FAILED',
            error: 'Unable to create incident record.',
        };
    }
    return {
        ok: true,
        incident,
    };
}

function applyIncidentStatusUpdate(incident, input, options = {}) {
    const safeIncident = normalizeIncidentRecord(incident);
    if (!safeIncident) {
        return {
            ok: false,
            code: 'ADMIN_VALIDATION_FAILED',
            error: 'Incident not found.',
        };
    }
    const payload = toObjectOrEmpty(input);
    const nextStatus = normalizeIncidentStatus(payload.status, '');
    if (!nextStatus) {
        return {
            ok: false,
            code: 'ADMIN_VALIDATION_FAILED',
            error: 'Valid incident status is required.',
        };
    }
    const actorMemberId = sanitizeText(options.actorMemberId, 120);
    const note = sanitizeText(payload.note || payload.reason, 280);
    const nowIso = new Date().toISOString();
    const timeline = Array.isArray(safeIncident.timeline) ? [...safeIncident.timeline] : [];
    timeline.push(normalizeIncidentEvent({
        type: 'status_changed',
        at: nowIso,
        actorMemberId,
        fromStatus: safeIncident.status,
        toStatus: nextStatus,
        message: note || `Status changed from ${safeIncident.status} to ${nextStatus}.`,
    }, {}, nowIso));

    const updated = normalizeIncidentRecord({
        ...safeIncident,
        status: nextStatus,
        updatedAt: nowIso,
        resolvedAt: nextStatus === 'resolved' || nextStatus === 'closed'
            ? (safeIncident.resolvedAt || nowIso)
            : '',
        closedAt: nextStatus === 'closed' ? nowIso : '',
        timeline: timeline.slice(-ADMIN_INCIDENT_MAX_TIMELINE_EVENTS),
    }, safeIncident, nowIso);
    return {
        ok: true,
        incident: updated,
    };
}

function applyIncidentAssignmentUpdate(incident, input, options = {}) {
    const safeIncident = normalizeIncidentRecord(incident);
    if (!safeIncident) {
        return {
            ok: false,
            code: 'ADMIN_VALIDATION_FAILED',
            error: 'Incident not found.',
        };
    }
    const payload = toObjectOrEmpty(input);
    const nextOwnerMemberId = sanitizeText(payload.ownerMemberId || safeIncident.ownerMemberId, 120);
    const nextResponderMemberIds = Object.prototype.hasOwnProperty.call(payload, 'responderMemberIds')
        ? normalizeListOfText(payload.responderMemberIds, 50, 120)
        : safeIncident.responderMemberIds;
    if (!nextOwnerMemberId && nextResponderMemberIds.length < 1) {
        return {
            ok: false,
            code: 'ADMIN_VALIDATION_FAILED',
            error: 'Incident assignment requires owner or responder.',
        };
    }

    const actorMemberId = sanitizeText(options.actorMemberId, 120);
    const note = sanitizeText(payload.note || payload.reason, 280);
    const nowIso = new Date().toISOString();
    const timeline = Array.isArray(safeIncident.timeline) ? [...safeIncident.timeline] : [];
    timeline.push(normalizeIncidentEvent({
        type: 'assignment_changed',
        at: nowIso,
        actorMemberId,
        message: note || 'Incident assignment updated.',
    }, {}, nowIso));

    const updated = normalizeIncidentRecord({
        ...safeIncident,
        ownerMemberId: nextOwnerMemberId,
        responderMemberIds: nextResponderMemberIds,
        updatedAt: nowIso,
        timeline: timeline.slice(-ADMIN_INCIDENT_MAX_TIMELINE_EVENTS),
    }, safeIncident, nowIso);
    return {
        ok: true,
        incident: updated,
    };
}

function appendIncidentTimelineNote(incident, input, options = {}) {
    const safeIncident = normalizeIncidentRecord(incident);
    if (!safeIncident) {
        return {
            ok: false,
            code: 'ADMIN_VALIDATION_FAILED',
            error: 'Incident not found.',
        };
    }
    const payload = toObjectOrEmpty(input);
    const message = sanitizeText(payload.message || payload.note, ADMIN_INCIDENT_TIMELINE_MESSAGE_LIMIT);
    if (!message) {
        return {
            ok: false,
            code: 'ADMIN_VALIDATION_FAILED',
            error: 'Incident timeline message is required.',
        };
    }
    const actorMemberId = sanitizeText(options.actorMemberId, 120);
    const nowIso = new Date().toISOString();
    const type = sanitizeText(payload.type || 'note_added', 60).toLowerCase() || 'note_added';
    const timeline = Array.isArray(safeIncident.timeline) ? [...safeIncident.timeline] : [];
    timeline.push(normalizeIncidentEvent({
        type,
        at: nowIso,
        actorMemberId,
        message,
    }, {}, nowIso));

    const updated = normalizeIncidentRecord({
        ...safeIncident,
        updatedAt: nowIso,
        timeline: timeline.slice(-ADMIN_INCIDENT_MAX_TIMELINE_EVENTS),
    }, safeIncident, nowIso);
    return {
        ok: true,
        incident: updated,
    };
}

module.exports = {
    ADMIN_INCIDENT_METADATA_KEY,
    ADMIN_INCIDENT_TABLE_NAME,
    ADMIN_INCIDENT_MAX_CASES,
    ADMIN_INCIDENT_ALLOWED_STATUSES,
    ADMIN_INCIDENT_ALLOWED_SEVERITIES,
    ADMIN_INCIDENT_ALLOWED_CATEGORIES,
    sanitizeText,
    normalizeIncidentStatus,
    normalizeIncidentSeverity,
    normalizeIncidentCategory,
    normalizeIncidentRecord,
    buildIncidentCorrelationId,
    buildIncidentCorrelationPayload,
    resolveIncidentCasesFromMetadata,
    serializeIncidentCasesToMetadata,
    normalizeIncidentRecordFromSqlRow,
    ensureAdminIncidentCaseTable,
    listAdminIncidentCasesFromStore,
    findAdminIncidentCaseById,
    upsertAdminIncidentCaseInStore,
    migrateMetadataIncidentCasesToTable,
    createIncidentFromInput,
    applyIncidentStatusUpdate,
    applyIncidentAssignmentUpdate,
    appendIncidentTimelineNote,
};
