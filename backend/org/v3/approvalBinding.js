const crypto = require('node:crypto');
const { stableCanonicalize } = require('./signatureAdapter');

function toObjectOrEmpty(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return value;
}

function sanitizeText(value, maxLength = 512) {
    return String(value || '').trim().slice(0, maxLength);
}

function normalizeDecision(value, fallback = 'pending') {
    const safe = String(value || '').trim().toLowerCase();
    if (safe === 'approve' || safe === 'deny') return safe;
    return fallback;
}

function normalizeStatus(value, fallback = 'pending') {
    const safe = String(value || '').trim().toLowerCase();
    if (['pending', 'pending_owner', 'ready', 'approved', 'denied', 'expired'].includes(safe)) return safe;
    return fallback;
}

function normalizeApprovalBindingRecord(input, requestKey) {
    const raw = toObjectOrEmpty(input);
    const normalizedApprovals = (Array.isArray(raw.approvals) ? raw.approvals : [])
        .map((entry) => {
            const row = toObjectOrEmpty(entry);
            return {
                actorMemberId: sanitizeText(row.actorMemberId, 120),
                actorRole: sanitizeText(row.actorRole, 40).toLowerCase(),
                decision: normalizeDecision(row.decision),
                reason: sanitizeText(row.reason, 300),
                decidedAt: sanitizeText(row.decidedAt, 64),
            };
        })
        .filter((entry) => entry.actorMemberId && entry.actorRole && entry.decidedAt)
        .sort((left, right) => {
            if (left.actorMemberId !== right.actorMemberId) {
                return left.actorMemberId.localeCompare(right.actorMemberId);
            }
            if (left.decidedAt !== right.decidedAt) {
                return left.decidedAt.localeCompare(right.decidedAt);
            }
            return left.decision.localeCompare(right.decision);
        });

    return {
        requestKey: sanitizeText(requestKey || raw.requestKey, 240),
        memberId: sanitizeText(raw.memberId, 120),
        vaultId: sanitizeText(raw.vaultId, 120),
        riskLevel: sanitizeText(raw.riskLevel, 32).toLowerCase(),
        requiredApprovals: Number.parseInt(String(raw.requiredApprovals || 0), 10) || 0,
        status: normalizeStatus(raw.status, 'pending'),
        createdAt: sanitizeText(raw.createdAt, 64),
        updatedAt: sanitizeText(raw.updatedAt, 64),
        escalateAt: sanitizeText(raw.escalateAt, 64),
        approvals: normalizedApprovals,
    };
}

function buildApprovalBindingDigest(input = {}, requestKey = '') {
    const normalized = normalizeApprovalBindingRecord(input, requestKey);
    const canonical = stableCanonicalize(normalized);
    return crypto.createHash('sha256').update(canonical, 'utf8').digest('base64url');
}

function isApprovalBindingReady(input = {}) {
    const normalized = normalizeApprovalBindingRecord(input, input?.requestKey || '');
    const hasDenied = normalized.approvals.some((entry) => entry.decision === 'deny');
    if (hasDenied) return false;
    return normalized.status === 'ready' || normalized.status === 'approved';
}

module.exports = {
    normalizeApprovalBindingRecord,
    buildApprovalBindingDigest,
    isApprovalBindingReady,
};
