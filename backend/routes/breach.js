const { logFailure } = require('../lib/secretSecurity');
const express = require('express');
const prisma = require('../prisma/client');
const auth = require('../middleware/auth');
const {
    normalizeEmail,
    buildEmailIdentity,
    getEmailLookupHashCandidates,
    inspectStoredEmail,
    isValidEmailAddress,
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
    return isValidEmailAddress(normalized) && normalized.split('@')[1].includes('.');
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
    if (scanResult.provider !== 'hibp') return false;
    const now = new Date();
    const incidentKey = ({ sourceName, sourceDate }) => JSON.stringify([sourceName, sourceDate ?? null]);

    await prisma.$transaction(async (tx) => {
        const resolved = await tx.breachIncident.findMany({
            where: { monitoredEmailId: monitoredEmail.id, isResolved: true },
            select: { sourceName: true, sourceDate: true },
        });
        const seen = new Set(resolved.map(incidentKey));
        const incidents = [];
        for (const incident of scanResult.incidents) {
            const key = incidentKey(incident);
            if (seen.has(key)) continue;
            seen.add(key);
            incidents.push(incident);
            if (incidents.length === 25) break;
        }
        await tx.breachIncident.deleteMany({
            where: {
                monitoredEmailId: monitoredEmail.id,
                isResolved: false,
            },
        });

        for (const incident of incidents) {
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
    return true;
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

    const legacyPlainEmails = monitoredEmails.filter((entry) => isValidEmail(entry.email)
        && getEmailLookupHashCandidates(entry.email).includes(entry.emailLookupHash));
    if (legacyPlainEmails.length > 0) {
        await prisma.$transaction(
            legacyPlainEmails.map((entry) => prisma.breachMonitoredEmail.updateMany({
                where: { id: entry.id, userId, email: entry.email, emailLookupHash: entry.emailLookupHash },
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
            safeAccounts: monitoredEmails.filter((entry) => entry.lastCheckedAt && entry.breachesCount === 0).length,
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
        logFailure('[breach] summary failed');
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
        const matches = await prisma.breachMonitoredEmail.findMany({
            where: { userId, emailLookupHash: { in: getEmailLookupHashCandidates(normalized) } },
            take: 2,
        });
        if (matches.length > 1 || (matches.length === 1
            && inspectStoredEmail(matches[0].email, { allowLegacyPlaintext: true })?.email !== normalized)) {
            return res.status(409).json({ error: 'Stored email monitoring settings require verification.' });
        }
        const { emailLookupHash, emailEncrypted } = buildEmailIdentity(normalized);

        const monitored = matches[0] ?? await prisma.breachMonitoredEmail.upsert({
            where: {
                userId_emailLookupHash: {
                    userId,
                    emailLookupHash,
                },
            },
            update: {},
            create: {
                userId,
                email: emailEncrypted,
                emailLookupHash,
                status: 'pending',
            },
        });

        const scanResult = await scanEmailForBreaches(normalized);
        const scanned = await upsertScanResult(monitored, scanResult);

        const summary = await loadSummary(userId);
        await logActivityEvent({
            userId,
            category: 'breach',
            action: 'breach_monitor_added',
            status: !scanned || summary.stats.activeLeaks > 0 ? 'warning' : 'success',
            targetType: 'email',
            targetId: monitored.id,
            targetLabel: maskEmail(normalized),
            req,
            metadata: {
                provider: scanResult.provider,
                scanCompleted: scanned,
            },
        });
        return res.status(201).json({
            message: scanned ? 'Email added to monitoring.' : 'Email added. A breach check could not be completed.',
            ...summary,
            provider: scanResult.provider,
            scanCompleted: scanned,
        });
    } catch (error) {
        logFailure('[breach] monitor failed');
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/scan', auth, async (req, res) => {
    try {
        const userId = req.user.user.id;
        // Only an omitted selector requests a full scan. Invalid selectors must
        // never expand a targeted request to every monitored address.
        const body = req.body ?? {};
        const targeted = Object.hasOwn(body, 'emailId');
        const unparsed = req.body === undefined
            && (req.headers['transfer-encoding'] || Number(req.headers['content-length']) > 0);
        if (unparsed || Object.keys(req.query).length || Array.isArray(body) || typeof body !== 'object'
            || Object.keys(body).some(key => key !== 'emailId')
            || (targeted && (typeof body.emailId !== 'string' || !body.emailId.trim()))) {
            return res.status(400).json({ error: 'Invalid monitoring selection.' });
        }
        const emailId = targeted ? body.emailId : null;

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

        let scannedCount = 0;
        let skippedScans = 0;
        for (const monitoredEmail of targets) {
            const resolvedEmail = resolveStoredEmail(monitoredEmail.email);
            if (!resolvedEmail) {
                skippedScans += 1;
                continue;
            }
            const scanResult = await scanEmailForBreaches(resolvedEmail);
            if (await upsertScanResult(monitoredEmail, scanResult)) scannedCount += 1;
            else skippedScans += 1;
        }

        if (scannedCount === 0) {
            return res.status(503).json({ code: 'HIBP_UNAVAILABLE', error: 'A verified breach check could not be completed. Try again later.' });
        }

        const summary = await loadSummary(userId);
        await logActivityEvent({
            userId,
            category: 'breach',
            action: 'breach_scan_completed',
            status: skippedScans || summary.stats?.activeLeaks > 0 ? 'warning' : 'success',
            req,
            metadata: {
                provider: 'hibp',
                scannedEmails: scannedCount,
                skippedScans,
                activeLeaks: summary.stats?.activeLeaks || 0,
            },
        });
        return res.json({
            message: `Scanned ${scannedCount} monitored email(s).`,
            ...summary,
            provider: 'hibp',
            skippedScans,
        });
    } catch (error) {
        logFailure('[breach] scan failed');
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/incidents/:id/resolve', auth, async (req, res) => {
    try {
        const userId = req.user.user.id;
        const incident = await prisma.breachIncident.findUnique({
            where: { id: req.params.id, userId },
        });

        if (!incident) {
            return res.status(404).json({ error: 'Incident not found.' });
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
        logFailure('[breach] resolve failed');
        return res.status(500).json({ error: 'Server error' });
    }
});

router.delete('/monitor/:id', auth, async (req, res) => {
    try {
        const userId = req.user.user.id;
        const existing = await prisma.breachMonitoredEmail.findUnique({
            where: { id: req.params.id, userId },
        });

        if (!existing) {
            return res.status(404).json({ error: 'Monitored email not found.' });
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
        logFailure('[breach] delete monitor failed');
        return res.status(500).json({ error: 'Server error' });
    }
});

module.exports = router;
