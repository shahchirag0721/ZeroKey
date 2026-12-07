const ADMIN_DELEGATED_PERSONAS = new Set([
    'security_admin',
    'identity_admin',
    'helpdesk_admin',
    'auditor_admin',
    'billing_admin',
    'continuity_admin',
]);

const ADMIN_TAB_IDS = [
    'dashboard',
    'members-admin',
    'groups-admin',
    'policies',
    'approvals-exceptions',
    'identity-integrations',
    'audit-logs',
    'recovery-continuity',
    'billing',
    'integrations',
];

const ROLE_TAB_ACCESS = Object.freeze({
    owner: ADMIN_TAB_IDS,
    admin: ADMIN_TAB_IDS.filter((tabId) => tabId !== 'billing'),
    manager: ADMIN_TAB_IDS.filter((tabId) => tabId !== 'billing'),
    member: [],
    guest: [],
    auditor: ['dashboard', 'policies', 'approvals-exceptions', 'audit-logs', 'recovery-continuity', 'integrations'],
});

const PERSONA_TAB_ACCESS = Object.freeze({
    security_admin: ['dashboard', 'policies', 'approvals-exceptions', 'audit-logs', 'recovery-continuity', 'integrations'],
    identity_admin: ['dashboard', 'members-admin', 'groups-admin', 'identity-integrations'],
    helpdesk_admin: ['dashboard', 'members-admin', 'groups-admin'],
    auditor_admin: ['dashboard', 'approvals-exceptions', 'audit-logs', 'integrations'],
    billing_admin: ['dashboard', 'billing', 'audit-logs'],
    continuity_admin: ['dashboard', 'approvals-exceptions', 'recovery-continuity', 'audit-logs'],
});

const ROLE_ADMIN_CAPABILITY_MATRIX = Object.freeze({
    owner: new Set([
        'policy_read',
        'policy_write',
        'approval_read',
        'approval_write',
        'identity_read',
        'identity_write',
        'integration_read',
        'integration_write',
        'integration_ops',
        'audit_read',
        'continuity_read',
        'continuity_write',
    ]),
    admin: new Set([
        'policy_read',
        'policy_write',
        'approval_read',
        'approval_write',
        'identity_read',
        'identity_write',
        'integration_read',
        'integration_write',
        'integration_ops',
        'audit_read',
        'continuity_read',
        'continuity_write',
    ]),
    manager: new Set([
        'policy_read',
        'approval_read',
        'approval_write',
        'identity_read',
        'integration_read',
        'audit_read',
        'continuity_read',
    ]),
    member: new Set(),
    guest: new Set(),
    auditor: new Set([
        'policy_read',
        'approval_read',
        'identity_read',
        'integration_read',
        'audit_read',
        'continuity_read',
    ]),
});

const PERSONA_ADMIN_CAPABILITY_MATRIX = Object.freeze({
    security_admin: new Set([
        'policy_read',
        'policy_write',
        'approval_read',
        'approval_write',
        'integration_read',
        'integration_write',
        'integration_ops',
        'audit_read',
        'continuity_read',
        'continuity_write',
    ]),
    identity_admin: new Set([
        'identity_read',
        'identity_write',
        'audit_read',
    ]),
    helpdesk_admin: new Set([
        'identity_read',
        'audit_read',
    ]),
    auditor_admin: new Set([
        'policy_read',
        'approval_read',
        'identity_read',
        'integration_read',
        'audit_read',
        'continuity_read',
    ]),
    billing_admin: new Set([
        'audit_read',
    ]),
    continuity_admin: new Set([
        'approval_read',
        'approval_write',
        'audit_read',
        'continuity_read',
        'continuity_write',
    ]),
});

const ADMIN_PERSONA_METADATA_KEY = 'adminDelegatedPersonas';
const ADMIN_PERSONA_ASSIGNMENT_MAX_EXPIRY_DAYS = 365;

function sanitizeText(value, maxLength = 120) {
    return String(value || '').trim().slice(0, maxLength);
}

function toObjectOrEmpty(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return value;
}

function normalizeRole(role) {
    const safe = String(role || '').trim().toLowerCase();
    if (
        safe === 'owner'
        || safe === 'admin'
        || safe === 'manager'
        || safe === 'member'
        || safe === 'guest'
        || safe === 'auditor'
    ) {
        return safe;
    }
    return 'member';
}

function normalizeAdminTabId(value) {
    const safe = String(value || '').trim().toLowerCase();
    if (!ADMIN_TAB_IDS.includes(safe)) return '';
    return safe;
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

function normalizeIsoDateOrEmpty(value) {
    const safe = String(value || '').trim();
    if (!safe) return '';
    const date = new Date(safe);
    if (Number.isNaN(date.getTime())) return '';
    return date.toISOString();
}

function normalizeDelegatedPersonaAssignmentRecord(memberId, value, nowIso = new Date().toISOString()) {
    const safeMemberId = sanitizeText(memberId, 120);
    if (!safeMemberId) return null;

    const payload = (value && typeof value === 'object' && !Array.isArray(value))
        ? value
        : { personas: value };

    const personas = normalizeDelegatedPersonaList(payload.personas);
    if (personas.length < 1) return null;

    const reason = sanitizeText(payload.reason, 280);
    const assignedByMemberId = sanitizeText(payload.assignedByMemberId, 120);
    const assignedAt = normalizeIsoDateOrEmpty(payload.assignedAt) || nowIso;
    const expiresAt = normalizeIsoDateOrEmpty(payload.expiresAt);
    return {
        memberId: safeMemberId,
        personas,
        reason,
        assignedAt,
        assignedByMemberId,
        expiresAt,
    };
}

function resolveDelegatedPersonaAssignmentRecordsFromMetadata(metadata, options = {}) {
    const raw = toObjectOrEmpty(metadata?.[ADMIN_PERSONA_METADATA_KEY]);
    const includeExpired = Boolean(options.includeExpired);
    const nowMs = Date.now();
    const assignments = {};
    const nowIso = new Date(nowMs).toISOString();
    for (const [memberIdRaw, assignmentRaw] of Object.entries(raw)) {
        const memberId = sanitizeText(memberIdRaw, 120);
        if (!memberId) continue;
        const normalized = normalizeDelegatedPersonaAssignmentRecord(memberId, assignmentRaw, nowIso);
        if (!normalized) continue;
        if (!includeExpired && normalized.expiresAt) {
            const expiresAtMs = Date.parse(normalized.expiresAt);
            if (Number.isFinite(expiresAtMs) && expiresAtMs <= nowMs) {
                continue;
            }
        }
        assignments[memberId] = normalized;
    }
    return assignments;
}

function resolveDelegatedPersonaAssignmentsFromMetadata(metadata, options = {}) {
    const records = resolveDelegatedPersonaAssignmentRecordsFromMetadata(metadata, options);
    const assignments = {};
    for (const [memberId, record] of Object.entries(records)) {
        assignments[memberId] = normalizeDelegatedPersonaList(record.personas);
    }
    return assignments;
}

function resolveMemberDelegatedPersonas(metadata, memberId) {
    const safeMemberId = sanitizeText(memberId, 120);
    if (!safeMemberId) return [];
    const assignments = resolveDelegatedPersonaAssignmentsFromMetadata(metadata, { includeExpired: false });
    return normalizeDelegatedPersonaList(assignments[safeMemberId] || []);
}

function resolveMemberDelegatedPersonaAssignment(metadata, memberId, options = {}) {
    const safeMemberId = sanitizeText(memberId, 120);
    if (!safeMemberId) return null;
    const assignments = resolveDelegatedPersonaAssignmentRecordsFromMetadata(metadata, options);
    return assignments[safeMemberId] || null;
}

function appendAccessSource(sourceMap, key, source) {
    const safeKey = sanitizeText(key, 120);
    const safeSource = sanitizeText(source, 120);
    if (!safeKey || !safeSource) return;
    if (!sourceMap[safeKey]) {
        sourceMap[safeKey] = new Set();
    }
    sourceMap[safeKey].add(safeSource);
}

function mergeAccessSourceMaps(...sourceMaps) {
    const merged = {};
    for (const sourceMap of sourceMaps) {
        const safeMap = toObjectOrEmpty(sourceMap);
        for (const [key, sources] of Object.entries(safeMap)) {
            const sourceRows = Array.isArray(sources) ? sources : Array.from(sources || []);
            for (const source of sourceRows) {
                appendAccessSource(merged, key, source);
            }
        }
    }
    const encoded = {};
    for (const [key, sourceSet] of Object.entries(merged)) {
        const rows = Array.from(sourceSet || [])
            .map((entry) => sanitizeText(entry, 120))
            .filter(Boolean)
            .sort();
        if (rows.length > 0) {
            encoded[key] = rows;
        }
    }
    return encoded;
}

function resolveRoleAllowedTabs(role) {
    const safeRole = normalizeRole(role);
    const roleSource = `role:${safeRole}`;
    const sourceMap = {};
    const tabs = (ROLE_TAB_ACCESS[safeRole] || [])
        .map((tabId) => normalizeAdminTabId(tabId))
        .filter(Boolean)
        .filter((tabId, index, list) => list.indexOf(tabId) === index);
    for (const tabId of tabs) {
        appendAccessSource(sourceMap, tabId, roleSource);
    }
    return {
        tabs,
        sourceMap: mergeAccessSourceMaps(sourceMap),
    };
}

function resolvePersonaAllowedTabs(personas) {
    const safePersonas = normalizeDelegatedPersonaList(personas);
    const tabs = new Set();
    const sourceMap = {};
    for (const persona of safePersonas) {
        const personaTabs = PERSONA_TAB_ACCESS[persona] || [];
        for (const tabId of personaTabs) {
            const safeTab = normalizeAdminTabId(tabId);
            if (!safeTab) continue;
            tabs.add(safeTab);
            appendAccessSource(sourceMap, safeTab, `persona:${persona}`);
        }
    }
    return {
        tabs: Array.from(tabs),
        sourceMap: mergeAccessSourceMaps(sourceMap),
    };
}

function resolveEffectiveAdminTabs(role, personas) {
    const roleTabs = resolveRoleAllowedTabs(role);
    const personaTabs = resolvePersonaAllowedTabs(personas);
    const sourceMap = mergeAccessSourceMaps(roleTabs.sourceMap, personaTabs.sourceMap);
    const orderedTabs = ADMIN_TAB_IDS.filter((tabId) => Array.isArray(sourceMap[tabId]) && sourceMap[tabId].length > 0);
    return {
        tabs: orderedTabs,
        sourceMap,
    };
}

function resolveRoleAdminCapabilities(role) {
    const safeRole = normalizeRole(role);
    const sourceMap = {};
    const capabilities = Array.from(ROLE_ADMIN_CAPABILITY_MATRIX[safeRole] || []);
    for (const capability of capabilities) {
        appendAccessSource(sourceMap, capability, `role:${safeRole}`);
    }
    return {
        capabilities,
        sourceMap: mergeAccessSourceMaps(sourceMap),
    };
}

function resolvePersonaAdminCapabilities(personas) {
    const safePersonas = normalizeDelegatedPersonaList(personas);
    const capabilities = new Set();
    const sourceMap = {};
    for (const persona of safePersonas) {
        const personaCapabilities = PERSONA_ADMIN_CAPABILITY_MATRIX[persona] || new Set();
        for (const capability of personaCapabilities) {
            const safeCapability = sanitizeText(capability, 80);
            if (!safeCapability) continue;
            capabilities.add(safeCapability);
            appendAccessSource(sourceMap, safeCapability, `persona:${persona}`);
        }
    }
    return {
        capabilities: Array.from(capabilities),
        sourceMap: mergeAccessSourceMaps(sourceMap),
    };
}

function resolveEffectiveAdminCapabilities(role, personas) {
    const roleCapabilities = resolveRoleAdminCapabilities(role);
    const personaCapabilities = resolvePersonaAdminCapabilities(personas);
    const sourceMap = mergeAccessSourceMaps(roleCapabilities.sourceMap, personaCapabilities.sourceMap);
    const capabilities = Object.keys(sourceMap).sort();
    return {
        capabilities,
        sourceMap,
    };
}

function resolveEffectiveAdminAccessContext(role, personas) {
    const delegatedPersonas = normalizeDelegatedPersonaList(personas);
    const tabsState = resolveEffectiveAdminTabs(role, delegatedPersonas);
    const capabilitiesState = resolveEffectiveAdminCapabilities(role, delegatedPersonas);
    return {
        role: normalizeRole(role),
        delegatedPersonas,
        allowedTabs: tabsState.tabs,
        allowedTabSources: tabsState.sourceMap,
        adminCapabilities: capabilitiesState.capabilities,
        adminCapabilitySources: capabilitiesState.sourceMap,
    };
}

function canManageDelegatedPersonas(role, personas) {
    const safeRole = normalizeRole(role);
    if (safeRole === 'owner' || safeRole === 'admin') return true;
    return normalizeDelegatedPersonaList(personas).includes('identity_admin');
}

const OWNER_ONLY_PERSONAS = new Set(['security_admin', 'billing_admin', 'continuity_admin']);

function canDelegatePersonaSet(actor, personas) {
    const role = normalizeRole(actor?.role);
    if (!canManageDelegatedPersonas(role, actor?.delegatedPersonas)) return false;
    const normalized = normalizeDelegatedPersonaList(personas);
    if (role === 'owner') return true;
    if (role === 'admin') return normalized.every((persona) => !OWNER_ONLY_PERSONAS.has(persona));
    return normalized.every((persona) => persona === 'helpdesk_admin');
}

function canChangeDelegatedPersonaAssignment(actor, target, { currentPersonas, nextPersonas, expiresAt }, now = Date.now()) {
    if (!actor?.memberId || !target?.id || target.id === actor.memberId || target.role === 'owner') return false;
    if (actor.role !== 'owner' && target.role === 'admin') return false;
    if (!canDelegatePersonaSet(actor, currentPersonas) || !canDelegatePersonaSet(actor, nextPersonas)) return false;
    if (normalizeDelegatedPersonaList(nextPersonas).length === 0) return true;
    if (target.status !== 'active') return false;
    if (actor.role === 'owner' || actor.role === 'admin') return true;
    const nextExpiry = Date.parse(expiresAt);
    const actorExpiry = actor.delegatedPersonaExpiresAt ? Date.parse(actor.delegatedPersonaExpiresAt) : Infinity;
    return nextExpiry > now && nextExpiry <= actorExpiry;
}

async function resolveActiveDelegatedPersonaAssignment(prisma, organizationId, memberId, metadata, now = Date.now()) {
    const stored = await adminPersonaStore.getDelegatedPersonaAssignmentByMemberFromStore(
        prisma, organizationId, memberId, { includeExpired: true }
    );
    const assignment = stored || resolveMemberDelegatedPersonaAssignment(metadata, memberId, { includeExpired: true });
    if (assignment?.expiresAt && !(Date.parse(assignment.expiresAt) > now)) return null;
    return assignment;
}

function hasBillingReadAccess(membership) {
    return Array.isArray(membership?.allowedTabs) && membership.allowedTabs.includes('billing');
}

function hasBillingWriteAccess(membership) {
    return normalizeRole(membership?.role) === 'owner';
}

async function resolveAdminMembership({
    prisma,
    parseOrganizationPrivateMetadata,
    orgId,
    userId,
}) {
    if (!prisma || typeof parseOrganizationPrivateMetadata !== 'function') return null;
    if (!orgId || !userId) return null;

    const membership = await prisma.organizationMember.findFirst({
        where: {
            organizationId: String(orgId),
            userId: String(userId),
            status: 'active',
        },
        select: {
            id: true,
            role: true,
            status: true,
            organization: {
                select: {
                    id: true,
                    name: true,
                    slug: true,
                    status: true,
                    createdAt: true,
                    updatedAt: true,
                    encryptedPrivateMetadata: true,
                },
            },
        },
    });

    if (!membership) return null;
    const role = normalizeRole(membership.role);
    const metadata = parseOrganizationPrivateMetadata(membership.organization?.encryptedPrivateMetadata);
    const assignment = await resolveActiveDelegatedPersonaAssignment(
        prisma,
        membership.organization.id,
        membership.id,
        metadata
    );
    const accessContext = resolveEffectiveAdminAccessContext(role, assignment?.personas || []);
    if (accessContext.allowedTabs.length < 1) return null;

    return {
        memberId: membership.id,
        role,
        memberStatus: membership.status,
        delegatedPersonas: accessContext.delegatedPersonas,
        delegatedPersonaExpiresAt: assignment?.expiresAt || '',
        allowedTabs: accessContext.allowedTabs,
        allowedTabSources: accessContext.allowedTabSources,
        adminCapabilities: accessContext.adminCapabilities,
        adminCapabilitySources: accessContext.adminCapabilitySources,
        organization: {
            id: membership.organization.id,
            name: membership.organization.name,
            slug: membership.organization.slug,
            status: membership.organization.status,
            createdAt: membership.organization.createdAt,
            updatedAt: membership.organization.updatedAt,
        },
    };
}

module.exports = {
    ADMIN_DELEGATED_PERSONAS,
    ADMIN_TAB_IDS,
    ROLE_TAB_ACCESS,
    PERSONA_TAB_ACCESS,
    ROLE_ADMIN_CAPABILITY_MATRIX,
    PERSONA_ADMIN_CAPABILITY_MATRIX,
    normalizeRole,
    normalizeAdminTabId,
    normalizeAdminDelegatedPersona,
    normalizeDelegatedPersonaList,
    normalizeIsoDateOrEmpty,
    normalizeDelegatedPersonaAssignmentRecord,
    ADMIN_PERSONA_ASSIGNMENT_MAX_EXPIRY_DAYS,
    resolveDelegatedPersonaAssignmentRecordsFromMetadata,
    resolveDelegatedPersonaAssignmentsFromMetadata,
    resolveMemberDelegatedPersonas,
    resolveMemberDelegatedPersonaAssignment,
    resolveRoleAllowedTabs,
    resolvePersonaAllowedTabs,
    resolveEffectiveAdminTabs,
    resolveRoleAdminCapabilities,
    resolvePersonaAdminCapabilities,
    resolveEffectiveAdminCapabilities,
    resolveEffectiveAdminAccessContext,
    canManageDelegatedPersonas,
    canDelegatePersonaSet,
    canChangeDelegatedPersonaAssignment,
    resolveActiveDelegatedPersonaAssignment,
    hasBillingReadAccess,
    hasBillingWriteAccess,
    resolveAdminMembership,
};
const adminPersonaStore = require('./adminPersonaStore');
