const { describeApiGuard } = require('../lib/apiGuardMetadata');

function requireOrganizationSession(authenticate, prisma) {
    return describeApiGuard((req, res, next) => authenticate(req, res, async () => {
        const organizationId = String(req.params?.orgId || '').trim();
        if (!organizationId) return next();

        try {
            const membership = await prisma.organizationMember.findFirst({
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
            const session = await prisma.organizationSession.findUnique({ where: { id } })
                || await prisma.organizationSession.upsert({
                    where: { id },
                    update: {},
                    create: {
                        id,
                        organizationId,
                        organizationMemberId: membership.id,
                        sessionId,
                        deviceId: req.user.sessionDeviceId || null,
                        status: 'active',
                    },
                });
            if (session.status !== 'active') {
                return res.status(403).json({ error: 'Organization session was revoked.', code: 'ORG_SESSION_REVOKED' });
            }

            req.organizationMembership = membership;
            return next();
        } catch (_error) {
            return res.status(500).json({ error: 'Unable to verify organization session.', code: 'ORG_SESSION_CHECK_FAILED' });
        }
    }), 'organizationSession');
}

module.exports = { requireOrganizationSession };
