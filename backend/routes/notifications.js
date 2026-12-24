const { logFailure } = require('../lib/secretSecurity');
const express = require('express');
const prisma = require('../prisma/client');
const auth = require('../middleware/auth');
const { readSnapshot } = require('../prisma/storeSql');

const router = express.Router();

const DEFAULT_LIMIT = 30;
const MAX_LIMIT = 200;

function toInt(value, fallback) {
    const parsed = Number.parseInt(String(value ?? ''), 10);
    if (!Number.isFinite(parsed)) return fallback;
    return parsed;
}

function parsePayload(json) {
    if (typeof json !== 'string' || !json.trim()) return null;
    try {
        const parsed = JSON.parse(json);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
        return parsed;
    } catch {
        return null;
    }
}

function serializeNotification(row) {
    return {
        id: row.id,
        category: row.category,
        type: row.type,
        title: row.title,
        message: row.message,
        severity: row.severity,
        entityType: row.entityType,
        entityId: row.entityId,
        payload: parsePayload(row.payloadJson),
        isRead: Boolean(row.isRead),
        readAt: row.readAt || null,
        createdAt: row.createdAt,
    };
}

router.get('/', auth, async (req, res) => {
    try {
        const userId = req.user.user.id;
        const status = typeof req.query.status === 'string' ? req.query.status.trim().toLowerCase() : 'all';
        const limit = Math.min(Math.max(toInt(req.query.limit, DEFAULT_LIMIT), 1), MAX_LIMIT);
        const category = typeof req.query.category === 'string' ? req.query.category.trim().toLowerCase() : '';

        const where = { userId };
        if (status === 'unread') {
            where.isRead = false;
        }
        if (category && category !== 'all') {
            where.category = category;
        }

        const { rows, unreadCount } = await readSnapshot(prisma, async tx => {
            const rows = await tx.notification.findMany({
                where,
                orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
                take: limit,
            });
            // The badge is global for this user, even on a filtered or limited page.
            const unreadCount = await tx.notification.count({ where: { userId, isRead: false } });
            return { rows, unreadCount };
        });

        return res.json({
            notifications: rows.map(serializeNotification),
            unreadCount,
            count: rows.length,
        });
    } catch (error) {
        logFailure('[notifications] list failed');
        return res.status(500).json({ error: 'Server error' });
    }
});

router.get('/unread-count', auth, async (req, res) => {
    try {
        const userId = req.user.user.id;
        const unreadCount = await prisma.notification.count({
            where: {
                userId,
                isRead: false,
            },
        });
        return res.json({ unreadCount });
    } catch (error) {
        logFailure('[notifications] unread count failed');
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/:id/read', auth, async (req, res) => {
    try {
        const userId = req.user.user.id;
        const id = String(req.params.id || '').trim();
        if (!id) {
            return res.status(400).json({ error: 'Invalid notification id.' });
        }

        const updated = await prisma.$transaction(async tx => {
            await tx.notification.updateMany({
                where: { id, userId, isRead: false },
                data: { isRead: true, readAt: new Date() },
            });
            return tx.notification.findFirst({ where: { id, userId } });
        });
        if (!updated) {
            return res.status(404).json({ error: 'Notification not found.' });
        }

        return res.json({
            notification: serializeNotification(updated),
        });
    } catch (error) {
        logFailure('[notifications] read failed');
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/read-all', auth, async (req, res) => {
    try {
        const userId = req.user.user.id;
        const now = new Date();
        const result = await prisma.notification.updateMany({
            where: {
                userId,
                isRead: false,
            },
            data: {
                isRead: true,
                readAt: now,
            },
        });

        return res.json({
            ok: true,
            updated: result.count,
        });
    } catch (error) {
        logFailure('[notifications] read-all failed');
        return res.status(500).json({ error: 'Server error' });
    }
});

module.exports = router;
