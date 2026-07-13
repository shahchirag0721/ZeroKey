const prisma = require('../prisma/client');

const STEP_UP_WINDOW_MS = Number(process.env.STEP_UP_WINDOW_MS || 10 * 60 * 1000);

function requireStepUp(action = 'sensitive_action') {
    return async (req, res, next) => {
        try {
            const sessionId = String(req.user?.sessionId || '').trim();
            if (!sessionId) {
                return res.status(401).json({ error: 'Session required.' });
            }

            const session = await prisma.userSession.findUnique({
                where: { id: sessionId },
                select: {
                    id: true,
                    stepUpAt: true,
                    stepUpMethod: true,
                    revokedAt: true,
                    expiresAt: true,
                },
            });

            if (!session || session.revokedAt || session.expiresAt.getTime() <= Date.now()) {
                return res.status(401).json({ error: 'Session expired. Please login again.' });
            }

            if (!session.stepUpAt || (Date.now() - session.stepUpAt.getTime()) > STEP_UP_WINDOW_MS) {
                return res.status(403).json({
                    error: 'Step-up authentication required.',
                    stepUpRequired: true,
                    action,
                });
            }

            req.stepUp = {
                at: session.stepUpAt,
                method: session.stepUpMethod || 'unknown',
            };
            return next();
        } catch (error) {
            return res.status(500).json({ error: 'Server error' });
        }
    };
}

module.exports = {
    requireStepUp,
    STEP_UP_WINDOW_MS,
};
