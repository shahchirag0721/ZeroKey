const crypto = require('node:crypto');
const { isBase64 } = require('../../lib/security');

const ORG_KEY_TRANSPARENCY_SCHEMA_VERSION = 1;
const ORG_KEY_TRANSPARENCY_MAX_LOG_ENTRIES = 10_000;
const ORG_KEY_TRANSPARENCY_ROOT_CONTRACT_SCHEMA_VERSION = 1;
const ORG_KEY_TRANSPARENCY_ROOT_CONTRACT_MAX_ANCHORS = 5_000;
const CURRENT_HASH_VERSION = 2;
const ORG_KEY_PURPOSES = new Set(['encryption', 'signing', 'device']);

function toObjectOrEmpty(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return value;
}

function clampInt(value, min, max, fallback) {
    const parsed = Number.parseInt(String(value ?? ''), 10);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.max(min, Math.min(max, parsed));
}

function sanitizeText(value, maxLength = 1024) {
    return String(value || '').trim().slice(0, maxLength);
}

function normalizeIsoDate(value, fallback = '') {
    const safe = String(value || '').trim();
    if (!safe) return fallback;
    const parsed = new Date(safe);
    if (Number.isNaN(parsed.getTime())) return fallback;
    return parsed.toISOString();
}

function sanitizePurpose(value, fallback = 'encryption') {
    const safe = String(value || '').trim().toLowerCase();
    if (ORG_KEY_PURPOSES.has(safe)) return safe;
    return fallback;
}

function sha256Base64Url(value) {
    return crypto.createHash('sha256').update(String(value || ''), 'utf8').digest('base64url');
}

const ORG_KEY_TRANSPARENCY_EMPTY_ROOT_HASH = sha256Base64Url('zerokey-org-key-transparency-empty-v1');
const ORG_KEY_TRANSPARENCY_EMPTY_ANCHOR_HASH = sha256Base64Url('zerokey-org-key-transparency-anchor-empty-v1');

function sanitizeFingerprint(value) {
    const safe = sanitizeText(value, 256);
    if (!safe) return '';
    if (!/^[A-Za-z0-9:_\- ]{8,256}$/.test(safe)) return '';
    return safe;
}

function transparencyIntegrityError() {
    return Object.assign(new Error('Stored key transparency evidence failed integrity verification.'), {
        code: 'ORG_INTEGRITY_ERROR',
        statusCode: 409,
        expose: true,
    });
}

function resolveHashVersion(value, minimumVersion) {
    const version = value === undefined ? 1 : value;
    if ((version !== 1 && version !== CURRENT_HASH_VERSION) || version < minimumVersion) {
        throw transparencyIntegrityError();
    }
    return version;
}

function hashRecord(domain, version, fields) {
    // Keep existing links byte-compatible and separate the fields in new links.
    return sha256Base64Url(version === 1 ? fields.join('|') : JSON.stringify([domain, version, ...fields]));
}

function buildEntryHash(entry) {
    const fields = [
        `index:${clampInt(entry.index, 1, 2_000_000_000, 1)}`,
        `event:${sanitizeText(entry.event, 32) || 'register'}`,
        `memberId:${sanitizeText(entry.memberId, 120)}`,
        `keyPurpose:${sanitizePurpose(entry.keyPurpose, 'encryption')}`,
        `fingerprint:${sanitizeText(entry.fingerprint, 256)}`,
        `publicKey:${sanitizeText(entry.publicKey, 32_768)}`,
        `actorMemberId:${sanitizeText(entry.actorMemberId, 120)}`,
        `reason:${sanitizeText(entry.reason, 180)}`,
        `previousHash:${sanitizeText(entry.previousHash, 256)}`,
        `createdAt:${sanitizeText(entry.createdAt, 64)}`,
        `signature:${sanitizeText(entry.signature, 4096)}`,
    ];
    return hashRecord('zerokey-org-key-transparency-entry', entry.hashVersion ?? 1, fields);
}

function buildRootContractAnchorHash(anchor) {
    const fields = [
        `index:${clampInt(anchor.index, 1, 2_000_000_000, 1)}`,
        `rootHash:${sanitizeText(anchor.rootHash, 256)}`,
        `previousRootHash:${sanitizeText(anchor.previousRootHash, 256)}`,
        `previousAnchorHash:${sanitizeText(anchor.previousAnchorHash, 256)}`,
        `source:${sanitizeText(anchor.source, 64)}`,
        `memberId:${sanitizeText(anchor.memberId, 120)}`,
        `actorMemberId:${sanitizeText(anchor.actorMemberId, 120)}`,
        `keyPurpose:${sanitizePurpose(anchor.keyPurpose, 'encryption')}`,
        `reason:${sanitizeText(anchor.reason, 180)}`,
        `logLength:${clampInt(anchor.logLength, 0, ORG_KEY_TRANSPARENCY_MAX_LOG_ENTRIES, 0)}`,
        `createdAt:${sanitizeText(anchor.createdAt, 64)}`,
    ];
    return hashRecord('zerokey-org-key-transparency-anchor', anchor.hashVersion ?? 1, fields);
}

function normalizeRootContractAnchor(raw, fallback = {}) {
    const safe = toObjectOrEmpty(raw);
    const createdAt = normalizeIsoDate(safe.createdAt, normalizeIsoDate(fallback.createdAt, ''));
    if (!createdAt) return null;
    const rootHash = sanitizeText(safe.rootHash, 256) || sanitizeText(fallback.rootHash, 256);
    if (!rootHash) return null;
    return {
        index: clampInt(
            safe.index,
            1,
            2_000_000_000,
            clampInt(fallback.index, 1, 2_000_000_000, 1)
        ),
        rootHash,
        previousRootHash: sanitizeText(safe.previousRootHash, 256) || sanitizeText(fallback.previousRootHash, 256),
        previousAnchorHash: sanitizeText(safe.previousAnchorHash, 256) || sanitizeText(fallback.previousAnchorHash, 256),
        source: sanitizeText(safe.source, 64) || sanitizeText(fallback.source, 64) || 'manual_anchor',
        memberId: sanitizeText(safe.memberId, 120) || sanitizeText(fallback.memberId, 120),
        actorMemberId: sanitizeText(safe.actorMemberId, 120) || sanitizeText(fallback.actorMemberId, 120),
        keyPurpose: sanitizePurpose(safe.keyPurpose, sanitizePurpose(fallback.keyPurpose, 'encryption')),
        reason: sanitizeText(safe.reason, 180) || sanitizeText(fallback.reason, 180),
        logLength: clampInt(
            safe.logLength,
            0,
            ORG_KEY_TRANSPARENCY_MAX_LOG_ENTRIES,
            clampInt(fallback.logLength, 0, ORG_KEY_TRANSPARENCY_MAX_LOG_ENTRIES, 0)
        ),
        createdAt,
    };
}

function normalizeLogEvent(value) {
    const safe = String(value || '').trim().toLowerCase();
    if (safe === 'register' || safe === 'rotate' || safe === 'revoke') {
        return safe;
    }
    return 'register';
}

function normalizeDirectoryMemberEntry(raw, memberId, keyPurpose, fallbackUpdatedAt) {
    const safe = toObjectOrEmpty(raw);
    return {
        memberId,
        keyPurpose,
        publicKey: sanitizeText(safe.publicKey, 32_768),
        fingerprint: sanitizeFingerprint(safe.fingerprint),
        transparencyIndex: clampInt(safe.transparencyIndex, 1, 2_000_000_000, 1),
        updatedAt: normalizeIsoDate(safe.updatedAt, fallbackUpdatedAt),
        status: String(safe.status || '').trim().toLowerCase() === 'revoked' ? 'revoked' : 'active',
        registeredByMemberId: sanitizeText(safe.registeredByMemberId, 120),
        keyId: sanitizeText(safe.keyId, 160),
    };
}

function resolveOrganizationKeyTransparencyFromMetadata(metadata, options = {}) {
    const source = toObjectOrEmpty(toObjectOrEmpty(metadata).keyTransparency);
    const nowIso = normalizeIsoDate(options.nowIso, new Date().toISOString()) || new Date().toISOString();
    const rawLog = Array.isArray(source.log) ? source.log : [];
    if ((source.log !== undefined && !Array.isArray(source.log)) || rawLog.length > ORG_KEY_TRANSPARENCY_MAX_LOG_ENTRIES) {
        throw transparencyIntegrityError();
    }
    const normalizedLog = [];
    let previousHash = ORG_KEY_TRANSPARENCY_EMPTY_ROOT_HASH;
    let hashVersion = 1;

    for (const rawEntry of rawLog) {
        const candidate = toObjectOrEmpty(rawEntry);
        const memberId = sanitizeText(candidate.memberId, 120);
        const publicKey = sanitizeText(candidate.publicKey, 32_768);
        if (!memberId || !publicKey || !isBase64(publicKey)) throw transparencyIntegrityError();
        const keyPurpose = sanitizePurpose(candidate.keyPurpose, 'encryption');
        const fingerprint = sanitizeFingerprint(candidate.fingerprint) || sha256Base64Url(publicKey);
        const index = normalizedLog.length + 1;
        const createdAt = normalizeIsoDate(candidate.createdAt);
        const event = normalizeLogEvent(candidate.event);
        hashVersion = resolveHashVersion(candidate.hashVersion, hashVersion);
        if (!createdAt || candidate.index !== index || candidate.previousHash !== previousHash) {
            throw transparencyIntegrityError();
        }
        const entry = {
            index,
            event,
            memberId,
            keyPurpose,
            publicKey,
            fingerprint,
            actorMemberId: sanitizeText(candidate.actorMemberId, 120),
            reason: sanitizeText(candidate.reason, 180),
            signature: sanitizeText(candidate.signature, 4096),
            previousHash,
            createdAt,
            ...(hashVersion > 1 ? { hashVersion } : {}),
        };
        const entryHash = buildEntryHash(entry);
        if (candidate.entryHash !== entryHash) throw transparencyIntegrityError();
        normalizedLog.push({
            ...entry,
            entryHash,
        });
        previousHash = entryHash;
    }
    if (source.rootHash !== undefined && source.rootHash !== previousHash) throw transparencyIntegrityError();

    // A directory snapshot is a cache. Only verified log records can populate it.
    const members = Object.create(null);
    for (const entry of normalizedLog) {
        members[entry.memberId] = members[entry.memberId] || {};
        if (entry.event === 'revoke') {
            delete members[entry.memberId][entry.keyPurpose];
            if (Object.keys(members[entry.memberId]).length < 1) {
                delete members[entry.memberId];
            }
            continue;
        }
        members[entry.memberId][entry.keyPurpose] = {
            memberId: entry.memberId,
            keyPurpose: entry.keyPurpose,
            publicKey: entry.publicKey,
            fingerprint: entry.fingerprint,
            transparencyIndex: entry.index,
            updatedAt: entry.createdAt,
            status: 'active',
            registeredByMemberId: entry.actorMemberId,
            keyId: sha256Base64Url(`${entry.memberId}:${entry.keyPurpose}:${entry.fingerprint}`),
        };
    }

    return {
        schemaVersion: ORG_KEY_TRANSPARENCY_SCHEMA_VERSION,
        updatedAt: normalizeIsoDate(source.updatedAt, nowIso),
        rootHash: normalizedLog.length > 0
            ? normalizedLog[normalizedLog.length - 1].entryHash
            : ORG_KEY_TRANSPARENCY_EMPTY_ROOT_HASH,
        log: normalizedLog,
        members,
    };
}

function upsertOrganizationKeyTransparencyInMetadata(existingMetadata, nextKeyTransparency) {
    return {
        ...toObjectOrEmpty(existingMetadata),
        keyTransparency: resolveOrganizationKeyTransparencyFromMetadata(
            { keyTransparency: nextKeyTransparency },
            { nowIso: new Date().toISOString() }
        ),
    };
}

function resolveKeyTransparencyRootContractFromMetadata(metadata, options = {}) {
    const nowIso = normalizeIsoDate(options.nowIso, new Date().toISOString()) || new Date().toISOString();
    const normalizedTransparency = resolveOrganizationKeyTransparencyFromMetadata(metadata, { nowIso });
    const source = toObjectOrEmpty(toObjectOrEmpty(metadata).keyTransparencyRootContract);
    const rawAnchors = Array.isArray(source.anchors) ? source.anchors : [];
    if ((source.anchors !== undefined && !Array.isArray(source.anchors))
        || rawAnchors.length > ORG_KEY_TRANSPARENCY_ROOT_CONTRACT_MAX_ANCHORS) {
        throw transparencyIntegrityError();
    }
    const anchors = [];
    let previousAnchorHash = ORG_KEY_TRANSPARENCY_EMPTY_ANCHOR_HASH;
    let previousRootHash = ORG_KEY_TRANSPARENCY_EMPTY_ROOT_HASH;
    let hashVersion = 1;

    for (const raw of rawAnchors) {
        const candidate = toObjectOrEmpty(raw);
        const normalized = normalizeRootContractAnchor(candidate);
        hashVersion = resolveHashVersion(candidate.hashVersion, hashVersion);
        if (!normalized || candidate.index !== anchors.length + 1
            || candidate.previousAnchorHash !== previousAnchorHash || candidate.previousRootHash !== previousRootHash) {
            throw transparencyIntegrityError();
        }
        const anchor = {
            ...normalized,
            ...(hashVersion > 1 ? { hashVersion } : {}),
        };
        const anchorHash = buildRootContractAnchorHash(anchor);
        if (candidate.anchorHash !== anchorHash) throw transparencyIntegrityError();
        anchors.push({
            ...anchor,
            anchorHash,
        });
        previousAnchorHash = anchorHash;
        previousRootHash = anchor.rootHash;
    }
    if ((source.anchorCount !== undefined && source.anchorCount !== anchors.length)
        || (source.latestAnchorHash !== undefined && source.latestAnchorHash !== previousAnchorHash)
        || (anchors.length > 0 && source.latestRootHash !== undefined && source.latestRootHash !== previousRootHash)) {
        throw transparencyIntegrityError();
    }

    const fallbackRootHash = sanitizeText(
        options.fallbackRootHash,
        256
    ) || sanitizeText(normalizedTransparency.rootHash, 256) || ORG_KEY_TRANSPARENCY_EMPTY_ROOT_HASH;
    const latestAnchor = anchors.length > 0 ? anchors[anchors.length - 1] : null;
    return {
        schemaVersion: ORG_KEY_TRANSPARENCY_ROOT_CONTRACT_SCHEMA_VERSION,
        updatedAt: normalizeIsoDate(source.updatedAt, nowIso),
        latestRootHash: sanitizeText(latestAnchor?.rootHash, 256) || fallbackRootHash,
        latestAnchorHash: sanitizeText(latestAnchor?.anchorHash, 256) || ORG_KEY_TRANSPARENCY_EMPTY_ANCHOR_HASH,
        anchorCount: anchors.length,
        anchors,
    };
}

function upsertKeyTransparencyRootContractInMetadata(existingMetadata, nextContract) {
    return {
        ...toObjectOrEmpty(existingMetadata),
        keyTransparencyRootContract: resolveKeyTransparencyRootContractFromMetadata(
            { keyTransparencyRootContract: nextContract },
            { nowIso: new Date().toISOString() }
        ),
    };
}

function appendKeyTransparencyRootAnchor(contractState, input = {}) {
    const nowIso = normalizeIsoDate(input.nowIso, new Date().toISOString()) || new Date().toISOString();
    const safeRootHash = sanitizeText(input.rootHash, 256);
    if (!safeRootHash) {
        return { ok: false, error: 'rootHash is required.' };
    }
    const normalized = resolveKeyTransparencyRootContractFromMetadata(
        { keyTransparencyRootContract: contractState },
        {
            nowIso,
            fallbackRootHash: safeRootHash,
        }
    );
    const latestRootHash = sanitizeText(normalized.latestRootHash, 256);
    if (normalized.anchors.length > 0 && latestRootHash && latestRootHash === safeRootHash) {
        return {
            ok: true,
            alreadyAnchored: true,
            contract: normalized,
            anchor: normalized.anchors[normalized.anchors.length - 1] || null,
        };
    }
    if (normalized.anchors.length >= ORG_KEY_TRANSPARENCY_ROOT_CONTRACT_MAX_ANCHORS) {
        return {
            ok: false,
            error: 'key transparency root contract capacity reached.',
        };
    }

    const previousAnchor = normalized.anchors[normalized.anchors.length - 1] || null;
    const anchor = normalizeRootContractAnchor({
        index: normalized.anchors.length + 1,
        rootHash: safeRootHash,
        previousRootHash: sanitizeText(previousAnchor?.rootHash, 256) || ORG_KEY_TRANSPARENCY_EMPTY_ROOT_HASH,
        previousAnchorHash: sanitizeText(previousAnchor?.anchorHash, 256) || ORG_KEY_TRANSPARENCY_EMPTY_ANCHOR_HASH,
        source: sanitizeText(input.source, 64) || 'key_transparency_update',
        memberId: sanitizeText(input.memberId, 120),
        actorMemberId: sanitizeText(input.actorMemberId, 120),
        keyPurpose: sanitizePurpose(input.keyPurpose, 'encryption'),
        reason: sanitizeText(input.reason, 180),
        logLength: clampInt(input.logLength, 0, ORG_KEY_TRANSPARENCY_MAX_LOG_ENTRIES, 0),
        createdAt: nowIso,
    }, {
        index: normalized.anchors.length + 1,
        previousRootHash: sanitizeText(previousAnchor?.rootHash, 256) || ORG_KEY_TRANSPARENCY_EMPTY_ROOT_HASH,
        previousAnchorHash: sanitizeText(previousAnchor?.anchorHash, 256) || ORG_KEY_TRANSPARENCY_EMPTY_ANCHOR_HASH,
        createdAt: nowIso,
        keyPurpose: 'encryption',
    });
    if (!anchor) {
        return { ok: false, error: 'failed to normalize key transparency root anchor.' };
    }
    const persistedAnchor = {
        ...anchor,
        hashVersion: CURRENT_HASH_VERSION,
        anchorHash: buildRootContractAnchorHash({ ...anchor, hashVersion: CURRENT_HASH_VERSION }),
    };
    const nextContract = {
        ...normalized,
        updatedAt: nowIso,
        latestRootHash: safeRootHash,
        latestAnchorHash: persistedAnchor.anchorHash,
        anchorCount: normalized.anchors.length + 1,
        anchors: [...normalized.anchors, persistedAnchor],
    };
    return {
        ok: true,
        alreadyAnchored: false,
        contract: nextContract,
        anchor: persistedAnchor,
    };
}

function verifyMemberPublicKeyProofAgainstTransparencyRootContract(proofInput, contractInput, options = {}) {
    const proof = toObjectOrEmpty(proofInput);
    const contract = resolveKeyTransparencyRootContractFromMetadata(
        { keyTransparencyRootContract: contractInput },
        {
            nowIso: options.nowIso || new Date().toISOString(),
            fallbackRootHash: sanitizeText(proof.rootHash, 256),
        }
    );
    const proofRootHash = sanitizeText(proof.rootHash, 256);
    if (!proofRootHash) {
        return {
            ok: false,
            anchored: false,
            reason: 'proof_missing_root_hash',
            contract,
        };
    }
    const match = contract.anchors.find((entry) => sanitizeText(entry.rootHash, 256) === proofRootHash) || null;
    const latestRootHash = sanitizeText(contract.latestRootHash, 256);
    const isLatestRoot = Boolean(latestRootHash && proofRootHash === latestRootHash);
    return {
        ok: Boolean(match),
        anchored: Boolean(match),
        isLatestRoot,
        latestRootHash,
        anchor: match,
        reason: match ? '' : 'proof_root_not_anchored',
        contract: {
            schemaVersion: contract.schemaVersion,
            updatedAt: contract.updatedAt,
            latestRootHash: contract.latestRootHash,
            latestAnchorHash: contract.latestAnchorHash,
            anchorCount: contract.anchorCount,
        },
    };
}

function resolveMemberPublicKey(state, memberId, keyPurpose = 'encryption') {
    const safeMemberId = sanitizeText(memberId, 120);
    const safePurpose = sanitizePurpose(keyPurpose, 'encryption');
    if (!safeMemberId) return null;
    const normalized = resolveOrganizationKeyTransparencyFromMetadata({ keyTransparency: state }, { nowIso: new Date().toISOString() });
    const entry = toObjectOrEmpty(toObjectOrEmpty(normalized.members[safeMemberId])[safePurpose]);
    if (!entry.publicKey || !entry.fingerprint || !isBase64(entry.publicKey)) {
        return null;
    }
    return entry;
}

function listTransparencyDirectoryEntries(state, options = {}) {
    const normalized = resolveOrganizationKeyTransparencyFromMetadata({ keyTransparency: state }, { nowIso: options.nowIso || new Date().toISOString() });
    const filterMemberIds = Array.isArray(options.memberIds)
        ? new Set(options.memberIds.map((value) => sanitizeText(value, 120)).filter(Boolean))
        : null;
    const includePurposes = Array.isArray(options.keyPurposes)
        ? new Set(options.keyPurposes.map((value) => sanitizePurpose(value, '')).filter(Boolean))
        : null;
    const rows = [];
    for (const [memberId, byPurpose] of Object.entries(normalized.members)) {
        if (filterMemberIds && !filterMemberIds.has(memberId)) continue;
        for (const [keyPurpose, entry] of Object.entries(toObjectOrEmpty(byPurpose))) {
            if (includePurposes && !includePurposes.has(keyPurpose)) continue;
            const safeEntry = normalizeDirectoryMemberEntry(entry, memberId, keyPurpose, normalized.updatedAt);
            if (!safeEntry.publicKey || !safeEntry.fingerprint) continue;
            rows.push(safeEntry);
        }
    }
    rows.sort((left, right) => {
        if (left.memberId !== right.memberId) return left.memberId.localeCompare(right.memberId);
        return left.keyPurpose.localeCompare(right.keyPurpose);
    });
    return {
        schemaVersion: normalized.schemaVersion,
        updatedAt: normalized.updatedAt,
        rootHash: normalized.rootHash,
        logLength: normalized.log.length,
        entries: rows,
    };
}

function registerMemberPublicKeyInTransparency(state, input = {}) {
    const nowIso = normalizeIsoDate(input.nowIso, new Date().toISOString()) || new Date().toISOString();
    const normalized = resolveOrganizationKeyTransparencyFromMetadata({ keyTransparency: state }, { nowIso });
    const memberId = sanitizeText(input.memberId, 120);
    const actorMemberId = sanitizeText(input.actorMemberId, 120);
    const keyPurpose = sanitizePurpose(input.keyPurpose, 'encryption');
    const publicKey = sanitizeText(input.publicKey, 32_768);
    const signature = sanitizeText(input.signature, 4096);
    const reason = sanitizeText(input.reason, 180) || 'manual_registration';
    if (!memberId) {
        return { ok: false, error: 'memberId is required.' };
    }
    if (!publicKey || !isBase64(publicKey)) {
        return { ok: false, error: 'publicKey must be base64 encoded.' };
    }
    const fingerprint = sanitizeFingerprint(input.fingerprint) || sha256Base64Url(publicKey);
    const existing = resolveMemberPublicKey(normalized, memberId, keyPurpose);
    if (existing && existing.publicKey === publicKey && existing.fingerprint === fingerprint) {
        const existingIndex = clampInt(existing.transparencyIndex, 1, 2_000_000_000, 1);
        const existingLogEntry = normalized.log.find((entry) => entry.index === existingIndex);
        return {
            ok: true,
            alreadyActive: true,
            state: normalized,
            entry: existingLogEntry || {
                index: existingIndex,
                event: 'register',
                memberId,
                keyPurpose,
                publicKey,
                fingerprint,
                actorMemberId: existing.registeredByMemberId || actorMemberId,
                reason: 'already_active',
                signature: '',
                previousHash: '',
                createdAt: existing.updatedAt || nowIso,
                entryHash: '',
            },
        };
    }
    if (normalized.log.length >= ORG_KEY_TRANSPARENCY_MAX_LOG_ENTRIES) {
        return {
            ok: false,
            error: 'key transparency log capacity reached. rotate/archive log before registering more keys.',
        };
    }

    const previousHash = normalized.log.length > 0
        ? sanitizeText(normalized.log[normalized.log.length - 1].entryHash, 256)
        : ORG_KEY_TRANSPARENCY_EMPTY_ROOT_HASH;
    const entry = {
        index: normalized.log.length + 1,
        hashVersion: CURRENT_HASH_VERSION,
        event: existing ? 'rotate' : 'register',
        memberId,
        keyPurpose,
        publicKey,
        fingerprint,
        actorMemberId,
        reason,
        signature,
        previousHash,
        createdAt: nowIso,
    };
    const entryHash = buildEntryHash(entry);
    const nextState = {
        ...normalized,
        updatedAt: nowIso,
        rootHash: entryHash,
        log: [
            ...normalized.log,
            {
                ...entry,
                entryHash,
            },
        ],
        members: {
            ...normalized.members,
            [memberId]: {
                ...toObjectOrEmpty(normalized.members[memberId]),
                [keyPurpose]: {
                    memberId,
                    keyPurpose,
                    publicKey,
                    fingerprint,
                    transparencyIndex: entry.index,
                    updatedAt: nowIso,
                    status: 'active',
                    registeredByMemberId: actorMemberId,
                    keyId: sha256Base64Url(`${memberId}:${keyPurpose}:${fingerprint}`),
                },
            },
        },
    };

    return {
        ok: true,
        alreadyActive: false,
        state: nextState,
        entry: {
            ...entry,
            entryHash,
        },
    };
}

function revokeMemberPublicKeyInTransparency(state, input = {}) {
    const nowIso = normalizeIsoDate(input.nowIso, new Date().toISOString()) || new Date().toISOString();
    const normalized = resolveOrganizationKeyTransparencyFromMetadata({ keyTransparency: state }, { nowIso });
    const memberId = sanitizeText(input.memberId, 120);
    const actorMemberId = sanitizeText(input.actorMemberId, 120);
    const reason = sanitizeText(input.reason, 180) || 'membership_removed';
    const requestedPurposeRaw = sanitizeText(input.keyPurpose, 32).toLowerCase();
    if (!memberId) {
        return { ok: false, error: 'memberId is required.' };
    }

    const purposes = requestedPurposeRaw
        ? [sanitizePurpose(requestedPurposeRaw, '')].filter(Boolean)
        : Object.keys(toObjectOrEmpty(normalized.members[memberId]));
    if (purposes.length < 1) {
        return {
            ok: true,
            alreadyRevoked: true,
            state: normalized,
            entries: [],
        };
    }

    if (normalized.log.length + purposes.length > ORG_KEY_TRANSPARENCY_MAX_LOG_ENTRIES) {
        return {
            ok: false,
            error: 'key transparency log capacity reached. rotate/archive log before revoking keys.',
        };
    }

    let previousHash = normalized.log.length > 0
        ? sanitizeText(normalized.log[normalized.log.length - 1].entryHash, 256)
        : ORG_KEY_TRANSPARENCY_EMPTY_ROOT_HASH;
    const appendedEntries = [];
    const nextLog = [...normalized.log];
    const nextMembers = {
        ...normalized.members,
    };

    for (const keyPurpose of purposes) {
        const existing = resolveMemberPublicKey(normalized, memberId, keyPurpose);
        if (!existing) continue;
        const entry = {
            index: nextLog.length + 1,
            hashVersion: CURRENT_HASH_VERSION,
            event: 'revoke',
            memberId,
            keyPurpose,
            publicKey: existing.publicKey,
            fingerprint: existing.fingerprint,
            actorMemberId,
            reason,
            signature: '',
            previousHash,
            createdAt: nowIso,
        };
        const entryHash = buildEntryHash(entry);
        const persistedEntry = {
            ...entry,
            entryHash,
        };
        nextLog.push(persistedEntry);
        previousHash = entryHash;
        appendedEntries.push(persistedEntry);
        if (nextMembers[memberId]) {
            delete nextMembers[memberId][keyPurpose];
            if (Object.keys(nextMembers[memberId]).length < 1) {
                delete nextMembers[memberId];
            }
        }
    }

    const nextState = {
        ...normalized,
        updatedAt: nowIso,
        rootHash: nextLog.length > 0 ? nextLog[nextLog.length - 1].entryHash : ORG_KEY_TRANSPARENCY_EMPTY_ROOT_HASH,
        log: nextLog,
        members: nextMembers,
    };
    return {
        ok: true,
        alreadyRevoked: appendedEntries.length < 1,
        state: nextState,
        entries: appendedEntries,
    };
}

function buildMemberPublicKeyProof(state, input = {}) {
    const memberId = sanitizeText(input.memberId, 120);
    const keyPurpose = sanitizePurpose(input.keyPurpose, 'encryption');
    if (!memberId) return null;
    const normalized = resolveOrganizationKeyTransparencyFromMetadata({ keyTransparency: state }, { nowIso: input.nowIso || new Date().toISOString() });
    const entry = resolveMemberPublicKey(normalized, memberId, keyPurpose);
    if (!entry) return null;
    const logEntry = normalized.log.find((candidate) => candidate.index === clampInt(entry.transparencyIndex, 1, 2_000_000_000, 0));
    if (!logEntry) return null;
    return {
        schemaVersion: normalized.schemaVersion,
        rootHash: normalized.rootHash,
        updatedAt: normalized.updatedAt,
        memberId,
        keyPurpose,
        publicKey: entry.publicKey,
        fingerprint: entry.fingerprint,
        transparencyIndex: logEntry.index,
        entryHash: logEntry.entryHash,
        previousHash: logEntry.previousHash,
        createdAt: logEntry.createdAt,
        rootHashValid: normalized.rootHash === (normalized.log[normalized.log.length - 1]?.entryHash || ORG_KEY_TRANSPARENCY_EMPTY_ROOT_HASH),
    };
}

module.exports = {
    ORG_KEY_TRANSPARENCY_SCHEMA_VERSION,
    ORG_KEY_TRANSPARENCY_EMPTY_ROOT_HASH,
    ORG_KEY_TRANSPARENCY_ROOT_CONTRACT_SCHEMA_VERSION,
    ORG_KEY_TRANSPARENCY_EMPTY_ANCHOR_HASH,
    ORG_KEY_TRANSPARENCY_MAX_LOG_ENTRIES,
    ORG_KEY_TRANSPARENCY_ROOT_CONTRACT_MAX_ANCHORS,
    ORG_KEY_PURPOSES,
    sha256Base64Url,
    sanitizePurpose,
    resolveOrganizationKeyTransparencyFromMetadata,
    upsertOrganizationKeyTransparencyInMetadata,
    resolveKeyTransparencyRootContractFromMetadata,
    upsertKeyTransparencyRootContractInMetadata,
    appendKeyTransparencyRootAnchor,
    resolveMemberPublicKey,
    listTransparencyDirectoryEntries,
    registerMemberPublicKeyInTransparency,
    revokeMemberPublicKeyInTransparency,
    buildMemberPublicKeyProof,
    verifyMemberPublicKeyProofAgainstTransparencyRootContract,
};
