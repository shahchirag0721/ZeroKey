const express = require('express');
const prisma = require('../prisma/client');
const auth = require('../middleware/auth');
const {
    normalizeEmail,
    hashEmailLookup,
    encryptEmail,
    decryptEmail,
} = require('../lib/security');
const { getPublicBreachArchive, scanEmailForBreaches } = require('../lib/breachIntel');
const { logActivityEvent } = require('../lib/activityLogger');

const router = express.Router();

function isValidEmail(email) {
    if (typeof email !== 'string') return false;
    const normalized = normalizeEmail(email);
    if (!normalized) return false;
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized);
}

function maskEmail(email) {
    const normalized = normalizeEmail(email);
    const [user, domain] = normalized.split('@');
    if (!user || !domain) return 'hidden-email';
    if (user.length <= 2) return `${user[0] || '*'}*@${domain}`;
    return `${user.slice(0, 2)}***@${domain}`;
}

function resolveStoredEmail(rawEmail) {
    const decrypted = decryptEmail(rawEmail);
    if (!isValidEmail(decrypted)) return null;
    return normalizeEmail(decrypted);
}

function parseLeakedFields(jsonValue) {
    if (typeof jsonValue !== 'string' || jsonValue.trim().length === 0) {
        return [];
    }
    try {
        const parsed = JSON.parse(jsonValue);
        if (!Array.isArray(parsed)) return [];
        return parsed.map((entry) => String(entry)).filter(Boolean);
    } catch {
        return [];
    }
}

function parseMetadataObject(jsonValue) {
    if (typeof jsonValue !== 'string' || jsonValue.trim().length === 0) {
        return null;
    }
    try {
        const parsed = JSON.parse(jsonValue);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            return null;
        }
        return parsed;
    } catch {
        return null;
    }
}

function serializeMonitoredEmail(monitored) {
    const resolvedEmail = resolveStoredEmail(monitored.email) || '';
    return {
        id: monitored.id,
        email: resolvedEmail,
        breaches: monitored.breachesCount,
        status: monitored.status,
        lastCheckedAt: monitored.lastCheckedAt,
        createdAt: monitored.createdAt,
    };
}

function serializeIncident(incident) {
    const resolvedEmail = resolveStoredEmail(incident.monitoredEmail?.email || '') || null;
    return {
        id: incident.id,
        email: resolvedEmail,
        breach: incident.sourceName,
        sourceDomain: incident.sourceDomain,
        breachDate: incident.sourceDate,
        severity: incident.severity,
        leakedData: parseLeakedFields(incident.leakedFieldsJson),
        action: incident.action,
        isResolved: incident.isResolved,
        createdAt: incident.createdAt,
    };
}

async function upsertScanResult(monitoredEmail, scanResult) {
    const incidents = Array.isArray(scanResult?.incidents) ? scanResult.incidents : [];
    const now = new Date();

    await prisma.$transaction(async (tx) => {
        await tx.breachIncident.deleteMany({
            where: {
                monitoredEmailId: monitoredEmail.id,
                isResolved: false,
            },
        });

        for (const incident of incidents.slice(0, 25)) {
            const leakedData = Array.isArray(incident.leakedData)
                ? incident.leakedData.map((entry) => String(entry)).filter(Boolean)
                : [];

            await tx.breachIncident.create({
                data: {
                    userId: monitoredEmail.userId,
                    monitoredEmailId: monitoredEmail.id,
                    emailLookupHash: monitoredEmail.emailLookupHash,
                    sourceName: String(incident.sourceName || 'Unknown Breach'),
                    sourceDomain: incident.sourceDomain ? String(incident.sourceDomain) : null,
                    sourceDate: incident.sourceDate ? String(incident.sourceDate) : null,
                    severity: incident.severity ? String(incident.severity).toLowerCase() : 'medium',
                    leakedFieldsJson: JSON.stringify(leakedData),
                    action: incident.action ? String(incident.action) : 'monitor',
                    isResolved: false,
                },
            });
        }

        await tx.breachMonitoredEmail.update({
            where: { id: monitoredEmail.id },
            data: {
                lastCheckedAt: now,
                breachesCount: incidents.length,
                status: incidents.length > 0 ? 'at_risk' : 'safe',
            },
        });
    });
}

async function loadSummary(userId) {
    let [monitoredEmails, incidents, latestProviderEvent] = await Promise.all([
        prisma.breachMonitoredEmail.findMany({
            where: { userId },
            orderBy: [{ breachesCount: 'desc' }, { createdAt: 'asc' }],
        }),
        prisma.breachIncident.findMany({
            where: {
                userId,
                isResolved: false,
            },
            include: {
                monitoredEmail: true,
            },
            orderBy: [{ createdAt: 'desc' }],
        }),
        prisma.activityEvent.findFirst({
            where: {
                userId,
                category: 'breach',
                action: { in: ['breach_scan_completed', 'breach_monitor_added'] },
            },
            orderBy: { createdAt: 'desc' },
            select: {
                metadataJson: true,
            },
        }),
    ]);

    const legacyPlainEmails = monitoredEmails.filter((entry) => isValidEmail(entry.email));
    if (legacyPlainEmails.length > 0) {
        await prisma.$transaction(
            legacyPlainEmails.map((entry) => prisma.breachMonitoredEmail.update({
                where: { id: entry.id },
                data: { email: encryptEmail(normalizeEmail(entry.email)) },
            }))
        );

        monitoredEmails = await prisma.breachMonitoredEmail.findMany({
            where: { userId },
            orderBy: [{ breachesCount: 'desc' }, { createdAt: 'asc' }],
        });
    }

    const latestProviderMetadata = parseMetadataObject(latestProviderEvent?.metadataJson);
    const provider = typeof latestProviderMetadata?.provider === 'string'
        ? latestProviderMetadata.provider
        : 'unknown';

    return {
        monitoredEmails: monitoredEmails.map(serializeMonitoredEmail),
        detectedBreaches: incidents.map(serializeIncident),
        breachDatabase: getPublicBreachArchive(),
        provider,
        stats: {
            monitoredIds: monitoredEmails.length,
            activeLeaks: monitoredEmails.reduce((sum, entry) => sum + entry.breachesCount, 0),
            safeAccounts: monitoredEmails.filter((entry) => entry.breachesCount === 0).length,
            atRisk: monitoredEmails.filter((entry) => entry.breachesCount > 0).length,
        },
    };
}

router.get('/summary', auth, async (req, res) => {
    try {
        const userId = req.user.user.id;
        const summary = await loadSummary(userId);
        return res.json(summary);
    } catch (error) {
        console.error(`[breach] summary failed: ${error.message}`);
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/monitor', auth, async (req, res) => {
    try {
        const userId = req.user.user.id;
        const email = req.body?.email;
        if (!isValidEmail(email)) {
            return res.status(400).json({ error: 'Valid email is required.' });
        }

        const normalized = normalizeEmail(email);
        const emailLookupHash = hashEmailLookup(normalized);
        const emailEncrypted = encryptEmail(normalized);

        const monitored = await prisma.breachMonitoredEmail.upsert({
            where: {
                userId_emailLookupHash: {
                    userId,
                    emailLookupHash,
                },
            },
            update: {
                email: emailEncrypted,
            },
            create: {
                userId,
                email: emailEncrypted,
                emailLookupHash,
            },
        });

        const scanResult = await scanEmailForBreaches(normalized);
        await upsertScanResult(monitored, scanResult);

        const summary = await loadSummary(userId);
        await logActivityEvent({
            userId,
            category: 'breach',
            action: 'breach_monitor_added',
            status: summary.stats?.activeLeaks > 0 ? 'warning' : 'success',
            targetType: 'email',
            targetId: monitored.id,
            targetLabel: maskEmail(normalized),
            req,
            metadata: {
                provider: scanResult.provider,
                breaches: monitored.breachesCount,
            },
        });
        return res.status(201).json({
            message: 'Email added to monitoring.',
            provider: scanResult.provider,
            ...summary,
        });
    } catch (error) {
        console.error(`[breach] monitor failed: ${error.message}`);
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/scan', auth, async (req, res) => {
    try {
        const userId = req.user.user.id;
        const emailId = typeof req.body?.emailId === 'string' ? req.body.emailId : null;

        const targets = await prisma.breachMonitoredEmail.findMany({
            where: {
                userId,
                ...(emailId ? { id: emailId } : {}),
            },
            orderBy: { createdAt: 'asc' },
        });

        if (!targets.length) {
            return res.status(400).json({ error: 'No monitored emails found to scan.' });
        }

        let provider = 'local-fallback';
        let scannedCount = 0;
        for (const monitoredEmail of targets) {
            const resolvedEmail = resolveStoredEmail(monitoredEmail.email);
            if (!resolvedEmail) {
                continue;
            }
            const scanResult = await scanEmailForBreaches(resolvedEmail);
            if (scanResult.provider === 'hibp') {
                provider = 'hibp';
            }
            await upsertScanResult(monitoredEmail, scanResult);
            scannedCount += 1;
        }

        if (scannedCount === 0) {
            return res.status(400).json({ error: 'No valid monitored emails available to scan.' });
        }

        const summary = await loadSummary(userId);
        await logActivityEvent({
            userId,
            category: 'breach',
            action: 'breach_scan_completed',
            status: summary.stats?.activeLeaks > 0 ? 'warning' : 'success',
            req,
            metadata: {
                provider,
                scannedEmails: scannedCount,
                activeLeaks: summary.stats?.activeLeaks || 0,
            },
        });
        return res.json({
            message: `Scanned ${scannedCount} monitored email(s).`,
            provider,
            ...summary,
        });
    } catch (error) {
        console.error(`[breach] scan failed: ${error.message}`);
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/incidents/:id/resolve', auth, async (req, res) => {
    try {
        const userId = req.user.user.id;
        const incident = await prisma.breachIncident.findUnique({
            where: { id: req.params.id },
        });

        if (!incident) {
            return res.status(404).json({ error: 'Incident not found.' });
        }
        if (incident.userId !== userId) {
            return res.status(401).json({ error: 'Not authorized' });
        }

        await prisma.$transaction(async (tx) => {
            await tx.breachIncident.update({
                where: { id: incident.id },
                data: { isResolved: true },
            });

            const activeIncidents = await tx.breachIncident.count({
                where: {
                    monitoredEmailId: incident.monitoredEmailId,
                    isResolved: false,
                },
            });

            await tx.breachMonitoredEmail.update({
                where: { id: incident.monitoredEmailId },
                data: {
                    breachesCount: activeIncidents,
                    status: activeIncidents > 0 ? 'at_risk' : 'safe',
                },
            });
        });

        const summary = await loadSummary(userId);
        await logActivityEvent({
            userId,
            category: 'breach',
            action: 'breach_incident_resolved',
            status: 'success',
            targetType: 'incident',
            targetId: incident.id,
            targetLabel: incident.sourceName,
            req,
        });
        return res.json({
            message: 'Incident marked as resolved.',
            ...summary,
        });
    } catch (error) {
        console.error(`[breach] resolve failed: ${error.message}`);
        return res.status(500).json({ error: 'Server error' });
    }
});

router.delete('/monitor/:id', auth, async (req, res) => {
    try {
        const userId = req.user.user.id;
        const existing = await prisma.breachMonitoredEmail.findUnique({
            where: { id: req.params.id },
        });

        if (!existing) {
            return res.status(404).json({ error: 'Monitored email not found.' });
        }
        if (existing.userId !== userId) {
            return res.status(401).json({ error: 'Not authorized' });
        }

        await prisma.breachMonitoredEmail.delete({
            where: { id: existing.id },
        });

        const summary = await loadSummary(userId);
        await logActivityEvent({
            userId,
            category: 'breach',
            action: 'breach_monitor_removed',
            status: 'warning',
            targetType: 'email',
            targetId: existing.id,
            targetLabel: maskEmail(resolveStoredEmail(existing.email) || ''),
            req,
        });
        return res.json({
            message: 'Monitored email removed.',
            ...summary,
        });
    } catch (error) {
        console.error(`[breach] delete monitor failed: ${error.message}`);
        return res.status(500).json({ error: 'Server error' });
    }
});

module.exports = router;
