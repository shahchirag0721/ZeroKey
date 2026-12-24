const { describeApiGuard } = require('../lib/apiGuardMetadata');
const { queryStore, usesPostgresql } = require('../prisma/storeSql');
const { lockAccountCryptography, VaultCryptographicConflict } = require('../lib/vaultRootProfiles');

// A session can be retired between authentication and its first organization visit.
// Serialize creation with logout, rotation and device removal. Existing rows stay read-only.
async function openOrganizationSession(tx, principal, organizationId, memberId, id) {
    const { sessionId, sessionDeviceId: deviceId, user: { id: userId } } = principal;
    if (!deviceId) return null;
    await lockAccountCryptography(tx, userId);
    const active = await tx.userSession.findFirst({
        where: { id: sessionId, userId, deviceId, revokedAt: null, expiresAt: { gt: new Date() } },
        select: { id: true },
    });
    if (!active || !await tx.userDevice.findFirst({ where: { id: deviceId, userId }, select: { id: true } })) {
        return null;
    }
    // Membership changes lock the organization before scanning its active sessions.
    // Take a shared row lock before the fresh read so suspension cannot miss our insert.
    // SQLite already holds its writer lock from the account operation above.
    if (usesPostgresql()) {
        const rows = await queryStore(tx, 'SELECT id FROM "Organization" WHERE id = ? FOR SHARE', organizationId);
        if (rows.length !== 1) return { membership: null };
    }
    const membership = await tx.organizationMember.findFirst({
        where: { organizationId, userId, id: memberId },
    });
    if (membership?.status !== 'active') return { membership };
    const session = await tx.organizationSession.upsert({
        where: { id },
        update: {},
        create: { id, organizationId, organizationMemberId: memberId, sessionId, deviceId, status: 'active' },
    });
    return { membership, session };
}

function requireOrganizationSession(authenticate, prisma) {
    return describeApiGuard((req, res, next) => authenticate(req, res, async () => {
        const organizationId = String(req.params?.orgId || '').trim();
        if (!organizationId) return next();

        try {
            let membership = await prisma.organizationMember.findFirst({
                where: { organizationId, userId: req.user.user.id },
            });
            if (!membership) {
                return res.status(404).json({ error: 'Organization membership not found.', code: 'ORG_NOT_FOUND' });
            }
            if (membership.status !== 'active') {
                return res.status(403).json({ error: 'Membership is not active.', code: 'ORG_MEMBER_REVOKED' });
            }

            const sessionId = req.user.sessionId;
            if (!sessionId) {
                return res.status(401).json({ error: 'Session required.' });
            }
            const id = `${organizationId}:${membership.id}:${sessionId}`;
            let session = await prisma.organizationSession.findUnique({ where: { id } });
            if (!session) {
                const opened = await prisma.$transaction(tx =>
                    openOrganizationSession(tx, req.user, organizationId, membership.id, id));
                if (!opened) return res.status(401).json({ error: 'Session expired. Please login again.' });
                if (!opened.membership) {
                    return res.status(404).json({ error: 'Organization membership not found.', code: 'ORG_NOT_FOUND' });
                }
                if (opened.membership.status !== 'active') {
                    return res.status(403).json({ error: 'Membership is not active.', code: 'ORG_MEMBER_REVOKED' });
                }
                ({ membership, session } = opened);
            }
            if (session.status !== 'active') {
                return res.status(403).json({ error: 'Organization session was revoked.', code: 'ORG_SESSION_REVOKED' });
            }

            req.organizationMembership = membership;
            return next();
        } catch (error) {
            if (error instanceof VaultCryptographicConflict) {
                return res.status(401).json({ error: 'Session expired. Please login again.' });
            }
            return res.status(500).json({ error: 'Unable to verify organization session.', code: 'ORG_SESSION_CHECK_FAILED' });
        }
    }), 'organizationSession');
}

module.exports = { requireOrganizationSession };
