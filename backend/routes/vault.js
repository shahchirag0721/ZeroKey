const express = require('express');
const prisma = require('../prisma/client');
const auth = require('../middleware/auth');
const { requireStepUp } = require('../middleware/stepUp');
const {
    isBase64,
    encryptAtRest,
    decryptAtRest,
} = require('../lib/security');
const { logActivityEvent } = require('../lib/activityLogger');

const router = express.Router();
const UUID_V4_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_BULK_ITEM_COUNT = Number(process.env.VAULT_MAX_BULK_ITEM_COUNT || 500);
const FOLDER_ENVELOPE_PREFIX = 'zkf2:';
const EXPORT_AUTH_WINDOW_MS = Number(process.env.VAULT_EXPORT_AUTH_WINDOW_MS || (2 * 60 * 1000));
const ENCRYPTED_FIELD_NAMES = [
    'siteEncrypted',
    'siteNonce',
    'usernameEncrypted',
    'usernameNonce',
    'passwordEncrypted',
    'passwordNonce',
    'totpSecretEncrypted',
    'totpSecretNonce',
    'urlEncrypted',
    'urlNonce',
    'notesEncrypted',
    'notesNonce',
];

function validateEncryptedField(name, value, required = true) {
    if (value === undefined || value === null || value === '') {
        if (required) return `${name} is required`;
        return null;
    }

    if (typeof value !== 'string' || !isBase64(value)) {
        return `${name} must be base64 encoded`;
    }

    return null;
}

function protectFolderAtRest(value) {
    const raw = typeof value === 'string' ? value.trim() : '';
    if (!raw) return null;
    return encryptAtRest(raw, 'vault.folder');
}

function parseFolderEnvelope(value) {
    const raw = typeof value === 'string' ? value.trim() : '';
    if (!raw.startsWith(FOLDER_ENVELOPE_PREFIX)) return null;
    const body = raw.slice(FOLDER_ENVELOPE_PREFIX.length);
    const separatorIndex = body.indexOf(':');
    if (separatorIndex <= 0) {
        return { error: 'Invalid folder envelope format.' };
    }
    const nonce = body.slice(0, separatorIndex).trim();
    const ciphertext = body.slice(separatorIndex + 1).trim();
    if (!nonce || !ciphertext) {
        return { error: 'Invalid folder envelope format.' };
    }
    if (!isBase64(nonce) || !isBase64(ciphertext)) {
        return { error: 'folder envelope fields must be base64 encoded.' };
    }
    return {
        nonce,
        ciphertext,
    };
}

function normalizeFolderForStorage(value) {
    if (value === undefined || value === null) {
        return { value: null, error: null };
    }
    if (typeof value !== 'string') {
        return { value: null, error: 'folder must be a string' };
    }
    const raw = value.trim();
    if (!raw) {
        return { value: null, error: null };
    }
    const folderEnvelope = parseFolderEnvelope(raw);
    if (folderEnvelope && !folderEnvelope.error) {
        return { value: raw, error: null };
    }
    if (folderEnvelope?.error) {
        return { value: null, error: folderEnvelope.error };
    }
    // Legacy compatibility: accept plaintext folder and protect it at rest.
    return { value: protectFolderAtRest(raw), error: null };
}

function revealFolderFromAtRest(value) {
    const raw = typeof value === 'string' ? value : '';
    if (!raw) return null;
    const revealed = decryptAtRest(raw, 'vault.folder');
    return typeof revealed === 'string' && revealed.length > 0 ? revealed : null;
}

function revealFolderForResponse(value) {
    const raw = typeof value === 'string' ? value.trim() : '';
    if (!raw) return null;
    const folderEnvelope = parseFolderEnvelope(raw);
    if (folderEnvelope && !folderEnvelope.error) {
        return raw;
    }
    const revealed = revealFolderFromAtRest(raw);
    if (revealed) return revealed;
    // Legacy fallback for rows that might still contain plain folder strings.
    return raw;
}

function toPositiveInt(value, fallback = 1) {
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed < 1) {
        return fallback;
    }
    return parsed;
}

function normalizeClientItemId(value) {
    const raw = typeof value === 'string' ? value.trim() : '';
    if (!raw) return null;
    if (!UUID_V4_PATTERN.test(raw)) return null;
    return raw.toLowerCase();
}

function parseVaultItemIdList(value) {
    if (!Array.isArray(value)) return [];
    const seen = new Set();
    const output = [];
    value.forEach((entry) => {
        const normalized = normalizeClientItemId(entry);
        if (!normalized || seen.has(normalized)) return;
        seen.add(normalized);
        output.push(normalized);
    });
    return output;
}

function normalizeItemEnvelopePayload(payload = {}) {
    const wrappedItemKey = typeof payload.wrappedItemKey === 'string'
        ? payload.wrappedItemKey
        : null;
    const itemKeyWrapNonce = typeof payload.itemKeyWrapNonce === 'string'
        ? payload.itemKeyWrapNonce
        : null;

    if (!wrappedItemKey || !itemKeyWrapNonce) {
        return null;
    }

    return {
        wrappedItemKey,
        itemKeyWrapNonce,
        itemEncVersion: toPositiveInt(payload.itemEncVersion, 1),
    };
}

function hasEnvelopeFields(payload = {}) {
    return (
        'wrappedItemKey' in payload
        || 'itemKeyWrapNonce' in payload
        || 'itemEncVersion' in payload
    );
}

function hasEncryptedFieldUpdates(payload = {}) {
    return ENCRYPTED_FIELD_NAMES.some((field) => field in payload);
}

function validateItemEnvelopePayload(payload = {}, required = false) {
    if (!required && !hasEnvelopeFields(payload)) {
        return null;
    }

    const wrappedItemKeyError = validateEncryptedField('wrappedItemKey', payload.wrappedItemKey, true);
    if (wrappedItemKeyError) return wrappedItemKeyError;

    const itemKeyWrapNonceError = validateEncryptedField('itemKeyWrapNonce', payload.itemKeyWrapNonce, true);
    if (itemKeyWrapNonceError) return itemKeyWrapNonceError;

    if ('itemEncVersion' in payload) {
        const itemEncVersion = Number(payload.itemEncVersion);
        if (!Number.isInteger(itemEncVersion) || itemEncVersion < 1) {
            return 'itemEncVersion must be a positive integer';
        }
    }

    return null;
}

function buildVaultResponse(item) {
    const itemKeyEnvelope = item.itemKeyEnvelope || null;
    return {
        id: item.id,
        userId: item.userId,
        itemType: item.itemType,
        fingerprint: item.fingerprint,
        favorite: item.favorite,
        folder: revealFolderForResponse(item.folder),
        siteEncrypted: item.siteEncrypted,
        siteNonce: item.siteNonce,
        usernameEncrypted: item.usernameEncrypted,
        usernameNonce: item.usernameNonce,
        passwordEncrypted: item.passwordEncrypted,
        passwordNonce: item.passwordNonce,
        totpSecretEncrypted: item.totpSecretEncrypted,
        totpSecretNonce: item.totpSecretNonce,
        urlEncrypted: item.urlEncrypted,
        urlNonce: item.urlNonce,
        notesEncrypted: item.notesEncrypted,
        notesNonce: item.notesNonce,
        wrappedItemKey: itemKeyEnvelope ? itemKeyEnvelope.wrappedItemKey : null,
        itemKeyWrapNonce: itemKeyEnvelope ? itemKeyEnvelope.itemKeyWrapNonce : null,
        itemEncVersion: itemKeyEnvelope ? itemKeyEnvelope.itemEncVersion : null,
        createdAt: item.createdAt,
        updatedAt: item.updatedAt,
    };
}

router.get('/', auth, async (req, res) => {
    try {
        const trashView = req.query.trash === '1' || req.query.trash === 'true';
        const cutoff = new Date();
        cutoff.setDate(cutoff.getDate() - 30);

        await prisma.vaultPassword.deleteMany({
            where: {
                userId: req.user.user.id,
                deletedAt: { lt: cutoff },
            },
        });
        // One-way migration: keep SSH fingerprints only in encrypted metadata.
        await prisma.vaultPassword.updateMany({
            where: {
                userId: req.user.user.id,
                itemType: 'sshkey',
                fingerprint: { not: null },
            },
            data: { fingerprint: null },
        });

        const vaultItems = await prisma.vaultPassword.findMany({
            where: {
                userId: req.user.user.id,
                deletedAt: trashView ? { not: null } : null,
            },
            orderBy: { createdAt: 'desc' },
            include: { itemKeyEnvelope: true },
        });
        return res.json(vaultItems.map(buildVaultResponse));
    } catch (err) {
        console.error(err.message);
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/export-start', auth, requireStepUp('export_vault'), async (req, res) => {
    try {
        const authorizedAt = new Date();
        const expiresAt = new Date(authorizedAt.getTime() + EXPORT_AUTH_WINDOW_MS);
        await logActivityEvent({
            userId: req.user.user.id,
            category: 'vault',
            action: 'vault_export_authorized',
            status: 'info',
            targetType: 'import_export',
            targetLabel: 'Vault export',
            req,
            metadata: {
                stepUpAt: req.stepUp?.at || null,
                stepUpMethod: req.stepUp?.method || null,
                authorizationTtlMs: EXPORT_AUTH_WINDOW_MS,
                authorizationExpiresAt: expiresAt.toISOString(),
            },
        });
        return res.json({
            ok: true,
            authorizedAt: authorizedAt.toISOString(),
            expiresAt: expiresAt.toISOString(),
            ttlMs: EXPORT_AUTH_WINDOW_MS,
        });
    } catch (err) {
        console.error(err.message);
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/import-start', auth, requireStepUp('import_vault_large'), async (req, res) => {
    try {
        const rowCount = Number(req.body?.rowCount);
        const safeRowCount = Number.isFinite(rowCount) && rowCount > 0
            ? Math.floor(rowCount)
            : null;
        await logActivityEvent({
            userId: req.user.user.id,
            category: 'vault',
            action: 'vault_import_authorized',
            status: 'info',
            targetType: 'import_export',
            targetLabel: 'Vault import',
            req,
            metadata: {
                rowCount: safeRowCount,
                source: typeof req.body?.source === 'string' ? req.body.source : null,
                fileType: typeof req.body?.fileType === 'string' ? req.body.fileType : null,
                format: typeof req.body?.format === 'string' ? req.body.format : null,
                stepUpAt: req.stepUp?.at || null,
                stepUpMethod: req.stepUp?.method || null,
            },
        });
        return res.json({
            ok: true,
            authorizedAt: new Date().toISOString(),
            rowCount: safeRowCount,
        });
    } catch (err) {
        console.error(err.message);
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/', auth, async (req, res) => {
    const payload = req.body || {};
    const clientItemId = normalizeClientItemId(payload.clientItemId);
    if ('clientItemId' in payload && !clientItemId) {
        return res.status(400).json({ error: 'clientItemId must be a valid UUID v4' });
    }
    const errors = [
        validateEncryptedField('siteEncrypted', payload.siteEncrypted),
        validateEncryptedField('siteNonce', payload.siteNonce),
        validateEncryptedField('usernameEncrypted', payload.usernameEncrypted),
        validateEncryptedField('usernameNonce', payload.usernameNonce),
        validateEncryptedField('passwordEncrypted', payload.passwordEncrypted),
        validateEncryptedField('passwordNonce', payload.passwordNonce),
        validateEncryptedField('totpSecretEncrypted', payload.totpSecretEncrypted, false),
        validateEncryptedField('totpSecretNonce', payload.totpSecretNonce, false),
        validateEncryptedField('urlEncrypted', payload.urlEncrypted, false),
        validateEncryptedField('urlNonce', payload.urlNonce, false),
        validateEncryptedField('notesEncrypted', payload.notesEncrypted, false),
        validateEncryptedField('notesNonce', payload.notesNonce, false),
        validateItemEnvelopePayload(payload, true),
    ].filter(Boolean);

    if (errors.length > 0) {
        return res.status(400).json({ error: errors.join(', ') });
    }

    try {
        const securityRisk =
            typeof payload.securityRisk === 'string' && payload.securityRisk.trim().length > 0
                ? payload.securityRisk.trim()
                : null;
        const securityRiskCount = Number.isFinite(Number(payload.securityRiskCount))
            ? Number(payload.securityRiskCount)
            : null;
        const itemEnvelope = normalizeItemEnvelopePayload(payload);
        if (!itemEnvelope) {
            return res.status(400).json({ error: 'wrappedItemKey and itemKeyWrapNonce are required' });
        }
        const normalizedFolder = normalizeFolderForStorage(payload.folder);
        if (normalizedFolder.error) {
            return res.status(400).json({ error: normalizedFolder.error });
        }
        const created = await prisma.$transaction(async (tx) => {
            const itemType = typeof payload.itemType === 'string' ? payload.itemType : 'login';
            const fingerprint =
                itemType === 'sshkey'
                    ? null
                    : (typeof payload.fingerprint === 'string' ? payload.fingerprint : null);

            const newItem = await tx.vaultPassword.create({
                data: {
                    ...(clientItemId ? { id: clientItemId } : {}),
                    userId: req.user.user.id,
                    siteEncrypted: payload.siteEncrypted,
                    siteNonce: payload.siteNonce,
                    usernameEncrypted: payload.usernameEncrypted,
                    usernameNonce: payload.usernameNonce,
                    passwordEncrypted: payload.passwordEncrypted,
                    passwordNonce: payload.passwordNonce,
                    totpSecretEncrypted: payload.totpSecretEncrypted || null,
                    totpSecretNonce: payload.totpSecretNonce || null,
                    urlEncrypted: payload.urlEncrypted || null,
                    urlNonce: payload.urlNonce || null,
                    notesEncrypted: payload.notesEncrypted || null,
                    notesNonce: payload.notesNonce || null,
                    itemType,
                    fingerprint,
                    favorite: Boolean(payload.favorite),
                    folder: normalizedFolder.value,
                    itemKeyEnvelope: {
                        create: {
                            wrappedItemKey: itemEnvelope.wrappedItemKey,
                            itemKeyWrapNonce: itemEnvelope.itemKeyWrapNonce,
                            itemEncVersion: itemEnvelope.itemEncVersion,
                        },
                    },
                },
                include: { itemKeyEnvelope: true },
            });

            await tx.user.update({
                where: { id: req.user.user.id },
                data: { vaultCount: { increment: 1 } },
            });

            return newItem;
        });
        await logActivityEvent({
            userId: req.user.user.id,
            category: 'vault',
            action: 'vault_item_created',
            status: securityRisk ? 'warning' : 'success',
            targetType: created.itemType || 'login',
            targetId: created.id,
            targetLabel: `${created.itemType || 'login'} item`,
            req,
            metadata: {
                itemType: created.itemType || 'login',
                hasFolder: Boolean(created.folder),
                favorite: Boolean(created.favorite),
                securityRisk,
                securityRiskCount,
            },
        });

        return res.json(buildVaultResponse(created));
    } catch (err) {
        if (err && err.code === 'P2002' && clientItemId) {
            return res.status(409).json({ error: 'Vault item id already exists. Retry create flow.' });
        }
        console.error(err.message);
        return res.status(500).json({ error: 'Server error' });
    }
});

router.put('/:id', auth, async (req, res) => {
    const payload = req.body || {};

    try {
        const securityRisk =
            typeof payload.securityRisk === 'string' && payload.securityRisk.trim().length > 0
                ? payload.securityRisk.trim()
                : null;
        const securityRiskCount = Number.isFinite(Number(payload.securityRiskCount))
            ? Number(payload.securityRiskCount)
            : null;
        const existing = await prisma.vaultPassword.findUnique({
            where: { id: req.params.id },
            include: { itemKeyEnvelope: true },
        });

        if (!existing || existing.deletedAt) {
            return res.status(404).json({ error: 'Vault item not found' });
        }
        if (existing.userId !== req.user.user.id) {
            return res.status(401).json({ error: 'Not authorized' });
        }

        const envelopeValidationError = validateItemEnvelopePayload(payload, false);
        if (envelopeValidationError) {
            return res.status(400).json({ error: envelopeValidationError });
        }
        const hasEnvelopeUpdate = hasEnvelopeFields(payload);
        const envelopePayload = normalizeItemEnvelopePayload(payload);
        const encryptedFieldUpdate = hasEncryptedFieldUpdates(payload);
        if (encryptedFieldUpdate && !existing.itemKeyEnvelope && !envelopePayload) {
            return res.status(400).json({
                error: 'Legacy encrypted item update requires wrappedItemKey and itemKeyWrapNonce',
            });
        }

        const updateData = {};
        const resolvedItemType = typeof payload.itemType === 'string' ? payload.itemType : existing.itemType;
        const updatableFields = [
            'siteEncrypted',
            'siteNonce',
            'usernameEncrypted',
            'usernameNonce',
            'passwordEncrypted',
            'passwordNonce',
            'totpSecretEncrypted',
            'totpSecretNonce',
            'urlEncrypted',
            'urlNonce',
            'notesEncrypted',
            'notesNonce',
            'itemType',
            'fingerprint',
            'favorite',
            'folder',
        ];

        for (const field of updatableFields) {
            if (field in payload) {
                const required = ['totpSecretEncrypted', 'totpSecretNonce', 'urlEncrypted', 'urlNonce', 'notesEncrypted', 'notesNonce', 'itemType', 'fingerprint', 'favorite', 'folder'].includes(field)
                    ? false
                    : true;
                if (['itemType', 'fingerprint', 'favorite', 'folder'].includes(field)) {
                    if (field === 'itemType' && typeof payload[field] !== 'string') {
                        return res.status(400).json({ error: 'itemType must be a string' });
                    }
                    if (field === 'fingerprint' && payload[field] !== null && typeof payload[field] !== 'string') {
                        return res.status(400).json({ error: 'fingerprint must be a string' });
                    }
                    if (field === 'favorite' && typeof payload[field] !== 'boolean') {
                        return res.status(400).json({ error: 'favorite must be a boolean' });
                    }
                    if (field === 'folder' && payload[field] !== null && typeof payload[field] !== 'string') {
                        return res.status(400).json({ error: 'folder must be a string' });
                    }
                    if (field === 'fingerprint') {
                        updateData[field] = resolvedItemType === 'sshkey' ? null : payload[field];
                    } else if (field === 'folder') {
                        const normalizedFolder = normalizeFolderForStorage(payload[field]);
                        if (normalizedFolder.error) {
                            return res.status(400).json({ error: normalizedFolder.error });
                        }
                        updateData[field] = normalizedFolder.value;
                    } else {
                        updateData[field] = payload[field];
                    }
                    continue;
                }
                const validationError = validateEncryptedField(field, payload[field], required);
                if (validationError) {
                    return res.status(400).json({ error: validationError });
                }
                updateData[field] = payload[field] || null;
            }
        }
        if (resolvedItemType === 'sshkey') {
            updateData.fingerprint = null;
        }

        const changedFields = Object.keys(updateData);
        const effectiveItemType = resolvedItemType || existing.itemType || 'login';
        const changedOnlyFavorite = changedFields.length === 1 && changedFields[0] === 'favorite';
        const folderMoveFieldAllowlist = new Set([
            'folder',
            'urlEncrypted',
            'urlNonce',
            'favorite',
            'fingerprint',
            'itemType',
        ]);
        const changedFolderOnly = changedFields.includes('folder')
            && changedFields.every((field) => folderMoveFieldAllowlist.has(field));
        const changedPassword = changedFields.includes('passwordEncrypted');
        const encryptedFieldAllowlist = new Set([
            'siteEncrypted',
            'usernameEncrypted',
            'passwordEncrypted',
            'totpSecretEncrypted',
            'urlEncrypted',
            'notesEncrypted',
        ]);
        const changedEncryptedFields = changedFields.some((field) => encryptedFieldAllowlist.has(field));
        const rotatedItemEnvelope = hasEnvelopeUpdate && Boolean(envelopePayload);

        let activityAction = 'vault_item_updated';
        if (rotatedItemEnvelope && changedEncryptedFields) {
            activityAction = 'vault_item_key_rotated';
        } else if (changedOnlyFavorite) {
            activityAction = updateData.favorite ? 'vault_item_favorited' : 'vault_item_unfavorited';
        } else if (changedFolderOnly) {
            activityAction = 'vault_item_moved_folder';
        } else if (effectiveItemType === 'login' && changedPassword) {
            activityAction = 'vault_password_changed';
        }

        const updated = await prisma.$transaction(async (tx) => {
            if (Object.keys(updateData).length > 0) {
                await tx.vaultPassword.update({
                    where: { id: req.params.id },
                    data: updateData,
                });
            }

            if (hasEnvelopeUpdate && envelopePayload) {
                await tx.vaultItemKeyEnvelope.upsert({
                    where: { vaultItemId: req.params.id },
                    create: {
                        vaultItemId: req.params.id,
                        wrappedItemKey: envelopePayload.wrappedItemKey,
                        itemKeyWrapNonce: envelopePayload.itemKeyWrapNonce,
                        itemEncVersion: envelopePayload.itemEncVersion,
                    },
                    update: {
                        wrappedItemKey: envelopePayload.wrappedItemKey,
                        itemKeyWrapNonce: envelopePayload.itemKeyWrapNonce,
                        itemEncVersion: envelopePayload.itemEncVersion,
                    },
                });
            }

            return tx.vaultPassword.findUnique({
                where: { id: req.params.id },
                include: { itemKeyEnvelope: true },
            });
        });

        if (!updated) {
            return res.status(404).json({ error: 'Vault item not found' });
        }
        await logActivityEvent({
            userId: req.user.user.id,
            category: 'vault',
            action: activityAction,
            status: securityRisk && activityAction === 'vault_password_changed' ? 'warning' : 'success',
            targetType: effectiveItemType,
            targetId: updated.id,
            targetLabel: `${effectiveItemType} item`,
            req,
            metadata: {
                changedFields,
                securityRisk,
                securityRiskCount,
                envelopeRotated: rotatedItemEnvelope,
                itemEncVersion: envelopePayload?.itemEncVersion ?? existing.itemKeyEnvelope?.itemEncVersion ?? null,
            },
        });

        return res.json(buildVaultResponse(updated));
    } catch (err) {
        console.error(err.message);
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/bulk-delete', auth, requireStepUp('vault_bulk_delete'), async (req, res) => {
    try {
        const ids = parseVaultItemIdList(req.body?.ids);
        if (ids.length === 0) {
            return res.status(400).json({ error: 'ids must contain at least one vault item id.' });
        }
        if (ids.length > MAX_BULK_ITEM_COUNT) {
            return res.status(400).json({ error: `Bulk delete supports up to ${MAX_BULK_ITEM_COUNT} ids per request.` });
        }

        const candidates = await prisma.vaultPassword.findMany({
            where: {
                userId: req.user.user.id,
                id: { in: ids },
                deletedAt: null,
            },
            select: {
                id: true,
                itemType: true,
            },
        });
        if (candidates.length === 0) {
            return res.status(404).json({ error: 'No active vault items found for bulk delete.' });
        }

        const candidateIds = candidates.map((item) => item.id);
        await prisma.$transaction(async (tx) => {
            await tx.vaultPassword.updateMany({
                where: {
                    userId: req.user.user.id,
                    id: { in: candidateIds },
                    deletedAt: null,
                },
                data: {
                    deletedAt: new Date(),
                },
            });

            await tx.user.update({
                where: { id: req.user.user.id },
                data: { vaultCount: { decrement: candidateIds.length } },
            });
        });

        await logActivityEvent({
            userId: req.user.user.id,
            category: 'vault',
            action: 'vault_items_bulk_deleted',
            status: 'warning',
            targetType: 'bulk_operation',
            targetLabel: 'Bulk delete',
            req,
            metadata: {
                itemCount: candidateIds.length,
                ids: candidateIds,
                stepUpAt: req.stepUp?.at || null,
                stepUpMethod: req.stepUp?.method || null,
            },
        });

        return res.json({
            message: 'Vault items moved to Trash.',
            movedCount: candidateIds.length,
            ids: candidateIds,
        });
    } catch (err) {
        console.error(err.message);
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/bulk-purge', auth, requireStepUp('vault_bulk_purge'), async (req, res) => {
    try {
        const ids = parseVaultItemIdList(req.body?.ids);
        if (ids.length === 0) {
            return res.status(400).json({ error: 'ids must contain at least one vault item id.' });
        }
        if (ids.length > MAX_BULK_ITEM_COUNT) {
            return res.status(400).json({ error: `Bulk purge supports up to ${MAX_BULK_ITEM_COUNT} ids per request.` });
        }

        const candidates = await prisma.vaultPassword.findMany({
            where: {
                userId: req.user.user.id,
                id: { in: ids },
            },
            select: {
                id: true,
                itemType: true,
                deletedAt: true,
            },
        });
        if (candidates.length === 0) {
            return res.status(404).json({ error: 'No vault items found for bulk purge.' });
        }

        const candidateIds = candidates.map((item) => item.id);
        const trashCount = candidates.filter((item) => Boolean(item.deletedAt)).length;
        await prisma.vaultPassword.deleteMany({
            where: {
                userId: req.user.user.id,
                id: { in: candidateIds },
            },
        });

        await logActivityEvent({
            userId: req.user.user.id,
            category: 'vault',
            action: 'vault_items_bulk_purged',
            status: 'warning',
            targetType: 'bulk_operation',
            targetLabel: 'Bulk purge',
            req,
            metadata: {
                itemCount: candidateIds.length,
                trashedItemCount: trashCount,
                activeItemCount: candidateIds.length - trashCount,
                ids: candidateIds,
                stepUpAt: req.stepUp?.at || null,
                stepUpMethod: req.stepUp?.method || null,
            },
        });

        return res.json({
            message: 'Vault items permanently deleted.',
            purgedCount: candidateIds.length,
            trashedItemCount: trashCount,
            activeItemCount: candidateIds.length - trashCount,
            ids: candidateIds,
        });
    } catch (err) {
        console.error(err.message);
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/:id/restore', auth, async (req, res) => {
    try {
        const existing = await prisma.vaultPassword.findUnique({
            where: { id: req.params.id },
        });

        if (!existing || !existing.deletedAt) {
            return res.status(404).json({ error: 'Vault item not found' });
        }
        if (existing.userId !== req.user.user.id) {
            return res.status(401).json({ error: 'Not authorized' });
        }

        const restored = await prisma.vaultPassword.update({
            where: { id: req.params.id },
            data: { deletedAt: null },
        });
        await logActivityEvent({
            userId: req.user.user.id,
            category: 'vault',
            action: 'vault_item_restored',
            status: 'success',
            targetType: restored.itemType || 'login',
            targetId: restored.id,
            targetLabel: `${restored.itemType || 'login'} item`,
            req,
        });

        return res.json(buildVaultResponse(restored));
    } catch (err) {
        console.error(err.message);
        return res.status(500).json({ error: 'Server error' });
    }
});

router.delete('/:id/purge', auth, requireStepUp('vault_item_purge'), async (req, res) => {
    try {
        const existing = await prisma.vaultPassword.findUnique({
            where: { id: req.params.id },
        });

        if (!existing) {
            return res.status(404).json({ error: 'Vault item not found' });
        }
        if (existing.userId !== req.user.user.id) {
            return res.status(401).json({ error: 'Not authorized' });
        }

        await prisma.vaultPassword.delete({
            where: { id: req.params.id },
        });
        await logActivityEvent({
            userId: req.user.user.id,
            category: 'vault',
            action: 'vault_item_purged',
            status: 'warning',
            targetType: existing.itemType || 'login',
            targetId: existing.id,
            targetLabel: `${existing.itemType || 'login'} item`,
            req,
        });

        return res.json({ message: 'Vault item permanently deleted' });
    } catch (err) {
        console.error(err.message);
        return res.status(500).json({ error: 'Server error' });
    }
});

router.delete('/:id', auth, requireStepUp('vault_item_delete'), async (req, res) => {
    try {
        const existing = await prisma.vaultPassword.findUnique({
            where: { id: req.params.id },
        });

        if (!existing || existing.deletedAt) {
            return res.status(404).json({ error: 'Vault item not found' });
        }
        if (existing.userId !== req.user.user.id) {
            return res.status(401).json({ error: 'Not authorized' });
        }

        await prisma.$transaction(async (tx) => {
            await tx.vaultPassword.update({
                where: { id: req.params.id },
                data: { deletedAt: new Date() },
            });

            await tx.user.update({
                where: { id: req.user.user.id },
                data: { vaultCount: { decrement: 1 } },
            });
        });
        await logActivityEvent({
            userId: req.user.user.id,
            category: 'vault',
            action: 'vault_item_deleted',
            status: 'warning',
            targetType: existing.itemType || 'login',
            targetId: existing.id,
            targetLabel: `${existing.itemType || 'login'} item`,
            req,
        });

        return res.json({ message: 'Vault item removed' });
    } catch (err) {
        console.error(err.message);
        return res.status(500).json({ error: 'Server error' });
    }
});

module.exports = router;
