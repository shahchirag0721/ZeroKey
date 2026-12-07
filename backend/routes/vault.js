const { logFailure } = require('../lib/secretSecurity');
const express = require('express');
const prisma = require('../prisma/client');
const auth = require('../middleware/auth');
const { lockAccountCryptography, VaultCryptographicConflict } = require('../lib/vaultRootProfiles');
const { requireStepUp } = require('../middleware/stepUp');
const {
    isBase64,
    encryptAtRest,
    decryptAtRest,
} = require('../lib/security');
const { logActivityEvent } = require('../lib/activityLogger');
const { PERSONAL_ITEM_ENVELOPE_LEGACY, isSupportedPersonalItemVersion, parsePersonalItemEnvelope } = require('../lib/vaultProfileContract.mjs');
const {
    VAULT_ENCRYPTED_FIELD_NAMES,
    getVaultEncryptedFieldErrors,
} = require('../lib/vaultItemWriteValidation');

const router = express.Router();
const UUID_V4_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_BULK_ITEM_COUNT = Number(process.env.VAULT_MAX_BULK_ITEM_COUNT || 500);
const AT_REST_ENVELOPE_PREFIX = 'enc:v1:';
const FOLDER_ENVELOPE_PREFIX = 'zkf2:';
const EXPORT_AUTH_WINDOW_MS = Number(process.env.VAULT_EXPORT_AUTH_WINDOW_MS || (2 * 60 * 1000));
const MAX_FOLDER_FIELD_LENGTH = Number(process.env.VAULT_MAX_FOLDER_FIELD_LENGTH || 4096);
const MAX_ITEM_TYPE_LENGTH = 32;
const MAX_FINGERPRINT_LENGTH = 256;
const MAX_SECURITY_RISK_LENGTH = 256;

async function protectVaultCiphertextWrite(tx, userId, expectedRootGeneration) {
    await lockAccountCryptography(tx, userId);
    const material = await tx.userKdfMaterial.findUnique({
        where: { userId }, select: { rootGeneration: true },
    });
    const current = material?.rootGeneration ?? 1;
    if (expectedRootGeneration === current || (expectedRootGeneration === undefined && current === 1)) return;
    throw new VaultCryptographicConflict();
}

function normalizeBoundedText(value, maxLength, fallback = '') {
    const trimmed = typeof value === 'string' ? value.trim() : '';
    if (!trimmed) return fallback;
    return trimmed.slice(0, maxLength);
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

function isAtRestFolderEnvelope(value) {
    const raw = typeof value === 'string' ? value.trim() : '';
    return raw.startsWith(AT_REST_ENVELOPE_PREFIX);
}

function isClientFolderEnvelope(value) {
    const parsed = parseFolderEnvelope(value);
    return Boolean(parsed && !parsed.error);
}

function shouldMigrateLegacyPlainFolder(value) {
    const raw = typeof value === 'string' ? value.trim() : '';
    if (!raw) return false;
    return !isAtRestFolderEnvelope(raw) && !isClientFolderEnvelope(raw);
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
    if (raw.length > MAX_FOLDER_FIELD_LENGTH) {
        return { value: null, error: `folder must be ${MAX_FOLDER_FIELD_LENGTH} characters or less` };
    }
    if (isAtRestFolderEnvelope(raw)) {
        return { value: null, error: 'folder uses a reserved server envelope prefix' };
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
    if (folderEnvelope) return folderEnvelope.error ? null : raw;
    if (!isAtRestFolderEnvelope(raw)) {
        // Preserve existing folder labels until an authorized maintenance request migrates them.
        return raw;
    }
    const revealed = revealFolderFromAtRest(raw);
    if (revealed && revealed !== raw) return revealed;
    return null;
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

function hasEncryptedFieldUpdates(payload = {}) {
    return VAULT_ENCRYPTED_FIELD_NAMES.some((field) => Object.hasOwn(payload, field));
}

function readItemEnvelopeWrite(payload, existingEnvelope = null) {
    const { wrappedItemKey, itemKeyWrapNonce } = payload;
    const version = Object.hasOwn(payload, 'itemEncVersion') ? payload.itemEncVersion : PERSONAL_ITEM_ENVELOPE_LEGACY;
    const itemEncVersion = version === '1' || version === '2' ? Number(version) : version;
    if (!isSupportedPersonalItemVersion(itemEncVersion)) return { error: 'Unsupported item encryption version.' };
    if (existingEnvelope && (!isSupportedPersonalItemVersion(existingEnvelope.itemEncVersion)
        || itemEncVersion < existingEnvelope.itemEncVersion)) return { error: 'Unsupported item encryption version transition.' };
    const unchanged = existingEnvelope?.wrappedItemKey === wrappedItemKey
        && existingEnvelope?.itemKeyWrapNonce === itemKeyWrapNonce;
    const envelope = parsePersonalItemEnvelope({ wrappedItemKey, itemKeyWrapNonce, itemEncVersion }, { newWrap: !unchanged });
    return envelope ? { envelope } : { error: 'Invalid wrappedItemKey or itemKeyWrapNonce.' };
}

function buildVaultResponse(item) {
    const itemKeyEnvelope = item.itemKeyEnvelope || null;
    return {
        id: item.id,
        userId: item.userId,
        itemType: item.itemType,
        fingerprint: item.itemType === 'sshkey' ? null : item.fingerprint,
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

function getTrashRetentionCutoff(now = new Date()) {
    const cutoff = new Date(now);
    cutoff.setDate(cutoff.getDate() - 30);
    return cutoff;
}

async function updateActiveVaultCount(tx, userId) {
    const vaultCount = await tx.vaultPassword.count({ where: { userId, deletedAt: null } });
    await tx.user.update({ where: { id: userId }, data: { vaultCount } });
}

async function runVaultMaintenance(userId) {
    const cutoff = getTrashRetentionCutoff();
    return prisma.$transaction(async (tx) => {
        const purgedTrash = await tx.vaultPassword.deleteMany({
            where: {
                userId,
                deletedAt: { lt: cutoff },
            },
        });
        const migratedFingerprints = await tx.vaultPassword.updateMany({
            where: {
                userId,
                itemType: 'sshkey',
                fingerprint: { not: null },
            },
            data: { fingerprint: null },
        });
        const migratedPlainFolders = await migrateLegacyPlainFoldersAtRestForUser(userId, tx);

        return {
            purgedTrashCount: purgedTrash.count || 0,
            migratedFingerprintCount: migratedFingerprints.count || 0,
            migratedPlainFolderCount: migratedPlainFolders,
        };
    });
}

async function migrateLegacyPlainFoldersAtRestForUser(userId, tx = prisma) {
    const rows = await tx.vaultPassword.findMany({
        where: {
            userId,
            folder: { not: null },
        },
        select: {
            id: true,
            folder: true,
        },
    });

    let migrated = 0;
    for (const row of rows) {
        if (!shouldMigrateLegacyPlainFolder(row.folder)) continue;
        const protectedFolder = protectFolderAtRest(row.folder);
        const result = await tx.vaultPassword.updateMany({
            where: { id: row.id, userId, folder: row.folder },
            data: { folder: protectedFolder },
        });
        migrated += result.count;
    }
    return migrated;
}

router.post('/maintenance', auth, requireStepUp('vault_maintenance'), async (req, res) => {
    try {
        const result = await runVaultMaintenance(req.user.user.id);
        await logActivityEvent({
            userId: req.user.user.id,
            category: 'vault',
            action: 'vault_maintenance_run',
            status: 'success',
            targetType: 'vault',
            req,
            metadata: {
                ...result,
                stepUpAt: req.stepUp?.at || null,
                stepUpMethod: req.stepUp?.method || null,
            },
        });
        return res.json(result);
    } catch (err) {
        logFailure('vault request');
        return res.status(500).json({ error: 'Server error' });
    }
});
router.get('/', auth, async (req, res) => {
    try {
        const trashView = req.query.trash === '1' || req.query.trash === 'true';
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
        logFailure('vault request');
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
        logFailure('vault request');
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
        logFailure('vault request');
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/', auth, async (req, res) => {
    const payload = req.body || {};
    const clientItemId = normalizeClientItemId(payload.clientItemId);
    if ('clientItemId' in payload && !clientItemId) {
        return res.status(400).json({ error: 'clientItemId must be a valid UUID v4' });
    }
    const { envelope: itemEnvelope, error: itemEnvelopeError } = readItemEnvelopeWrite(payload);
    const errors = [...getVaultEncryptedFieldErrors(payload, { create: true }), itemEnvelopeError].filter(Boolean);

    if (errors.length > 0) {
        return res.status(400).json({ error: errors.join(', ') });
    }

    try {
        const securityRisk =
            typeof payload.securityRisk === 'string' && payload.securityRisk.trim().length > 0
                ? payload.securityRisk.trim().slice(0, MAX_SECURITY_RISK_LENGTH)
                : null;
        const securityRiskCount = Number.isFinite(Number(payload.securityRiskCount))
            ? Number(payload.securityRiskCount)
            : null;
        const normalizedFolder = normalizeFolderForStorage(payload.folder);
        if (normalizedFolder.error) {
            return res.status(400).json({ error: normalizedFolder.error });
        }
        const created = await prisma.$transaction(async (tx) => {
            await protectVaultCiphertextWrite(tx, req.user.user.id, payload.rootGeneration);
            const itemType = normalizeBoundedText(payload.itemType, MAX_ITEM_TYPE_LENGTH, 'login');
            const fingerprint =
                itemType === 'sshkey'
                    ? null
                    : (typeof payload.fingerprint === 'string'
                        ? payload.fingerprint.trim().slice(0, MAX_FINGERPRINT_LENGTH)
                        : null);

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
        if (err instanceof VaultCryptographicConflict || err?.code === 'P2034') {
            return res.status(409).json({ error: 'Vault root changed. Unlock the vault again before saving.' });
        }
        if (err && err.code === 'P2002' && clientItemId) {
            return res.status(409).json({ error: 'Vault item id already exists. Retry create flow.' });
        }
        logFailure('vault request');
        return res.status(500).json({ error: 'Server error' });
    }
});

router.put('/:id', auth, async (req, res) => {
    const payload = req.body || {};

    try {
        const securityRisk =
            typeof payload.securityRisk === 'string' && payload.securityRisk.trim().length > 0
                ? payload.securityRisk.trim().slice(0, MAX_SECURITY_RISK_LENGTH)
                : null;
        const securityRiskCount = Number.isFinite(Number(payload.securityRiskCount))
            ? Number(payload.securityRiskCount)
            : null;
        const existing = await prisma.vaultPassword.findUnique({
            where: { id: req.params.id, userId: req.user.user.id, deletedAt: null },
            include: { itemKeyEnvelope: true },
        });

        if (!existing) {
            return res.status(404).json({ error: 'Vault item not found' });
        }

        const currentEnvelope = existing.itemKeyEnvelope;
        const envelopeSupplied = ['wrappedItemKey', 'itemKeyWrapNonce', 'itemEncVersion'].some(field => Object.hasOwn(payload, field));
        const { envelope: envelopePayload, error: envelopeError } = envelopeSupplied
            ? readItemEnvelopeWrite(payload, currentEnvelope) : {};
        if (envelopeError) return res.status(400).json({ error: envelopeError });
        const encryptedFieldUpdate = hasEncryptedFieldUpdates(payload);
        if (encryptedFieldUpdate && currentEnvelope && !parsePersonalItemEnvelope(currentEnvelope)) {
            return res.status(409).json({ error: 'The stored item key envelope is unsupported.' });
        }
        if (encryptedFieldUpdate && !existing.itemKeyEnvelope && !envelopePayload) {
            return res.status(400).json({
                error: 'Legacy encrypted item update requires wrappedItemKey and itemKeyWrapNonce',
            });
        }

        const updateData = {};
        const resolvedItemType = typeof payload.itemType === 'string'
            ? normalizeBoundedText(payload.itemType, MAX_ITEM_TYPE_LENGTH, existing.itemType || 'login')
            : existing.itemType;
        const envelopeChanged = Boolean(envelopePayload && (
            envelopePayload.wrappedItemKey !== currentEnvelope?.wrappedItemKey
            || envelopePayload.itemKeyWrapNonce !== currentEnvelope?.itemKeyWrapNonce
            || envelopePayload.itemEncVersion !== currentEnvelope?.itemEncVersion
        ));
        if (envelopeChanged && currentEnvelope && (
            (envelopePayload.wrappedItemKey === currentEnvelope.wrappedItemKey)
            !== (envelopePayload.itemKeyWrapNonce === currentEnvelope.itemKeyWrapNonce)
        )) {
            return res.status(400).json({ error: 'A changed wrapped item key requires fresh ciphertext and a fresh nonce' });
        }
        const boundTypeChanged = (envelopePayload?.itemEncVersion ?? currentEnvelope?.itemEncVersion ?? 1) >= 2
            && (resolvedItemType || 'login') !== (existing.itemType || 'login');
        const reencrypt = envelopeChanged || boundTypeChanged;
        const fieldErrors = getVaultEncryptedFieldErrors(payload, { existing, reencrypt });
        if (fieldErrors.length) {
            return res.status(400).json({ error: fieldErrors.join(', ') });
        }
        if (reencrypt && isClientFolderEnvelope(existing.folder)) {
            const nextFolder = parseFolderEnvelope(payload.folder);
            const previousFolder = parseFolderEnvelope(existing.folder);
            if (payload.folder !== null && (!nextFolder || nextFolder.error
                || nextFolder.nonce === previousFolder.nonce || nextFolder.ciphertext === previousFolder.ciphertext)) {
                return res.status(400).json({ error: 'Re-encrypt or explicitly clear the existing encrypted folder' });
            }
        }

        const updatableFields = [
            ...VAULT_ENCRYPTED_FIELD_NAMES,
            'itemType',
            'fingerprint',
            'favorite',
            'folder',
        ];

        for (const field of updatableFields) {
            if (field in payload) {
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
                        updateData[field] = resolvedItemType === 'sshkey'
                            ? null
                            : normalizeBoundedText(payload[field], MAX_FINGERPRINT_LENGTH, '');
                        if (!updateData[field]) updateData[field] = null;
                    } else if (field === 'folder') {
                        const normalizedFolder = normalizeFolderForStorage(payload[field]);
                        if (normalizedFolder.error) {
                            return res.status(400).json({ error: normalizedFolder.error });
                        }
                        updateData[field] = normalizedFolder.value;
                    } else {
                        updateData[field] = field === 'itemType'
                            ? normalizeBoundedText(payload[field], MAX_ITEM_TYPE_LENGTH, existing.itemType || 'login')
                            : payload[field];
                    }
                    continue;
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
        const rotatedItemEnvelope = envelopeChanged;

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
            if (encryptedFieldUpdate || envelopePayload || (typeof payload.folder === 'string' && isClientFolderEnvelope(payload.folder))) {
                await protectVaultCiphertextWrite(tx, req.user.user.id, payload.rootGeneration);
                const current = await tx.vaultPassword.findUnique({
                    where: { id: existing.id, userId: existing.userId, deletedAt: null },
                    include: { itemKeyEnvelope: true },
                });
                if (!current || current.updatedAt.getTime() !== existing.updatedAt.getTime()
                    || current.itemKeyEnvelope?.wrappedItemKey !== currentEnvelope?.wrappedItemKey
                    || current.itemKeyEnvelope?.itemKeyWrapNonce !== currentEnvelope?.itemKeyWrapNonce
                    || current.itemKeyEnvelope?.itemEncVersion !== currentEnvelope?.itemEncVersion) return null;
            }
            if (Object.keys(updateData).length > 0) {
                const written = await tx.vaultPassword.updateMany({
                    where: { id: existing.id, userId: existing.userId, deletedAt: null, updatedAt: existing.updatedAt },
                    data: updateData,
                });
                if (written.count !== 1) return null;
            }

            if (envelopeChanged) {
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
            return res.status(409).json({ error: 'Vault item changed while saving. Refresh and retry.' });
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
        if (err instanceof VaultCryptographicConflict) {
            return res.status(409).json({ error: 'Vault root changed. Unlock the vault again before saving.' });
        }
        if (err?.code === 'P2034') {
            return res.status(409).json({ error: 'Vault item changed while saving. Refresh and retry.' });
        }
        logFailure('vault request');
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

        const userId = req.user.user.id;
        const candidateIds = await prisma.$transaction(async (tx) => {
            const updated = await tx.vaultPassword.updateManyAndReturn({
                where: { userId, id: { in: ids }, deletedAt: null },
                data: { deletedAt: new Date() },
                select: { id: true },
            });
            if (updated.length) await updateActiveVaultCount(tx, userId);
            return updated.map((item) => item.id);
        });
        if (!candidateIds.length) {
            return res.status(404).json({ error: 'No active vault items found for bulk delete.' });
        }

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
        logFailure('vault request');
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

        const userId = req.user.user.id;
        const candidates = await prisma.$transaction(async (tx) => {
            const where = { userId, id: { in: ids } };
            const matched = await tx.vaultPassword.findMany({ where, select: { id: true, deletedAt: true } });
            if (matched.length) {
                await tx.vaultPassword.deleteMany({ where });
                await updateActiveVaultCount(tx, userId);
            }
            return matched;
        });
        if (!candidates.length) {
            return res.status(404).json({ error: 'No vault items found for bulk purge.' });
        }
        const candidateIds = candidates.map((item) => item.id);
        const trashCount = candidates.filter((item) => Boolean(item.deletedAt)).length;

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
        logFailure('vault request');
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/:id/restore', auth, async (req, res) => {
    try {
        const userId = req.user.user.id;
        const restored = await prisma.$transaction(async (tx) => {
            const item = await tx.vaultPassword.update({
                where: { id: req.params.id, userId, deletedAt: { not: null } },
                data: { deletedAt: null },
                include: { itemKeyEnvelope: true },
            });
            await updateActiveVaultCount(tx, userId);
            return item;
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
        if (err?.code === 'P2025') {
            return res.status(404).json({ error: 'Vault item not found' });
        }
        logFailure('vault request');
        return res.status(500).json({ error: 'Server error' });
    }
});

router.delete('/:id/purge', auth, requireStepUp('vault_item_purge'), async (req, res) => {
    try {
        const userId = req.user.user.id;
        const existing = await prisma.$transaction(async (tx) => {
            const item = await tx.vaultPassword.delete({ where: { id: req.params.id, userId } });
            await updateActiveVaultCount(tx, userId);
            return item;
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
        if (err?.code === 'P2025') {
            return res.status(404).json({ error: 'Vault item not found' });
        }
        logFailure('vault request');
        return res.status(500).json({ error: 'Server error' });
    }
});

router.delete('/:id', auth, requireStepUp('vault_item_delete'), async (req, res) => {
    try {
        const userId = req.user.user.id;
        const existing = await prisma.$transaction(async (tx) => {
            const item = await tx.vaultPassword.update({
                where: { id: req.params.id, userId, deletedAt: null },
                data: { deletedAt: new Date() },
            });
            await updateActiveVaultCount(tx, userId);
            return item;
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
        if (err?.code === 'P2025') {
            return res.status(404).json({ error: 'Vault item not found' });
        }
        logFailure('vault request');
        return res.status(500).json({ error: 'Server error' });
    }
});

module.exports = router;
