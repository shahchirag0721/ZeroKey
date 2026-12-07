const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const {
    ORG_KEY_TRANSPARENCY_ROOT_CONTRACT_SCHEMA_VERSION,
    resolveKeyTransparencyRootContractFromMetadata,
} = require('./keyTransparency');

const ORG_KEY_TRANSPARENCY_EXTERNAL_RECORD_SCHEMA_VERSION = 1;
const ORG_KEY_TRANSPARENCY_EXTERNAL_RECORD_KIND = 'zerokey-org-key-transparency-root-anchor-record-v1';
const ORG_KEY_TRANSPARENCY_EXTERNAL_FILE_EXTENSION = '.ndjson';
const ORG_KEY_TRANSPARENCY_EXTERNAL_MAX_FILE_BYTES = 25 * 1024 * 1024;
const ORG_KEY_TRANSPARENCY_EXTERNAL_DEFAULT_STORE_DIR = path.resolve(
    __dirname,
    '../../runtime/org-key-transparency-root-contract'
);

function toObjectOrEmpty(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return value;
}

function sanitizeText(value, maxLength = 1024) {
    return String(value || '').trim().slice(0, maxLength);
}

function clampInt(value, min, max, fallback) {
    const parsed = Number.parseInt(String(value ?? ''), 10);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.max(min, Math.min(max, parsed));
}

function normalizeIsoDate(value, fallback = '') {
    const safe = String(value || '').trim();
    if (!safe) return fallback;
    const parsed = new Date(safe);
    if (Number.isNaN(parsed.getTime())) return fallback;
    return parsed.toISOString();
}

function sanitizeOrganizationId(value) {
    const safe = sanitizeText(value, 120);
    if (!safe) return '';
    if (!/^[a-zA-Z0-9_-]+$/.test(safe) || /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i.test(safe)) return '';
    return safe;
}

function sanitizeAnchorRecord(rawAnchor = {}) {
    const safe = toObjectOrEmpty(rawAnchor);
    const createdAt = normalizeIsoDate(safe.createdAt, '');
    const rootHash = sanitizeText(safe.rootHash, 256);
    if (!createdAt || !rootHash) return null;
    return {
        index: clampInt(safe.index, 1, 2_000_000_000, 1),
        rootHash,
        previousRootHash: sanitizeText(safe.previousRootHash, 256),
        previousAnchorHash: sanitizeText(safe.previousAnchorHash, 256),
        source: sanitizeText(safe.source, 64) || 'external_anchor',
        memberId: sanitizeText(safe.memberId, 120),
        actorMemberId: sanitizeText(safe.actorMemberId, 120),
        keyPurpose: sanitizeText(safe.keyPurpose, 32) || 'encryption',
        reason: sanitizeText(safe.reason, 180),
        logLength: clampInt(safe.logLength, 0, 10_000, 0),
        createdAt,
        anchorHash: sanitizeText(safe.anchorHash, 256),
        ...(safe.hashVersion === undefined ? {} : { hashVersion: safe.hashVersion }),
    };
}

function resolveStoreDirectory(options = {}) {
    const envStoreDir = sanitizeText(process.env.ORG_KEY_TRANSPARENCY_ROOT_CONTRACT_STORE_DIR, 2048);
    const inputStoreDir = sanitizeText(options.storeDir, 2048);
    if (inputStoreDir) return path.resolve(inputStoreDir);
    if (envStoreDir) return path.resolve(envStoreDir);
    return ORG_KEY_TRANSPARENCY_EXTERNAL_DEFAULT_STORE_DIR;
}

function resolveStoreFilePath(organizationId, options = {}) {
    const safeOrganizationId = sanitizeOrganizationId(organizationId);
    if (!safeOrganizationId) {
        return '';
    }
    const storeDir = resolveStoreDirectory(options);
    return path.join(storeDir, `${safeOrganizationId}${ORG_KEY_TRANSPARENCY_EXTERNAL_FILE_EXTENSION}`);
}

async function ensureStoreDirectory(storeFilePath) {
    const directory = path.dirname(storeFilePath);
    await fs.mkdir(directory, { recursive: true });
}

function buildRootContractFromAnchors(anchors = [], options = {}) {
    const nowIso = normalizeIsoDate(options.nowIso, new Date().toISOString()) || new Date().toISOString();
    const safeAnchors = Array.isArray(anchors)
        ? anchors
            .map((entry) => sanitizeAnchorRecord(entry))
            .filter(Boolean)
        : [];
    const updatedAt = safeAnchors.length > 0
        ? safeAnchors[safeAnchors.length - 1].createdAt
        : nowIso;
    return resolveKeyTransparencyRootContractFromMetadata(
        {
            keyTransparencyRootContract: {
                schemaVersion: ORG_KEY_TRANSPARENCY_ROOT_CONTRACT_SCHEMA_VERSION,
                updatedAt,
                anchors: safeAnchors,
            },
        },
        {
            nowIso,
            fallbackRootHash: sanitizeText(options.fallbackRootHash, 256),
        }
    );
}

function buildRootContractInclusionProof(rootContractInput, requestedRootHashInput, options = {}) {
    const rootContract = resolveKeyTransparencyRootContractFromMetadata(
        { keyTransparencyRootContract: toObjectOrEmpty(rootContractInput) },
        {
            nowIso: normalizeIsoDate(options.nowIso, new Date().toISOString()) || new Date().toISOString(),
            fallbackRootHash: sanitizeText(options.fallbackRootHash, 256),
        }
    );
    const requestedRootHash = sanitizeText(requestedRootHashInput, 256);
    if (!requestedRootHash) {
        return {
            ok: false,
            reason: 'root_hash_required',
            requestedRootHash: '',
            proofType: 'hash_chain_append_only_v1',
        };
    }

    const anchors = Array.isArray(rootContract.anchors) ? rootContract.anchors : [];
    const targetAnchor = anchors.find((entry) => sanitizeText(entry.rootHash, 256) === requestedRootHash) || null;
    if (!targetAnchor) {
        return {
            ok: false,
            reason: 'root_not_anchored',
            requestedRootHash,
            latestRootHash: sanitizeText(rootContract.latestRootHash, 256),
            latestAnchorHash: sanitizeText(rootContract.latestAnchorHash, 256),
            anchorCount: clampInt(rootContract.anchorCount, 0, 5_000_000, 0),
            proofType: 'hash_chain_append_only_v1',
        };
    }

    const targetIndex = clampInt(targetAnchor.index, 1, 2_000_000_000, 1);
    const path = anchors
        .filter((entry) => clampInt(entry.index, 1, 2_000_000_000, 0) >= targetIndex)
        .map((entry) => ({
            index: clampInt(entry.index, 1, 2_000_000_000, 1),
            rootHash: sanitizeText(entry.rootHash, 256),
            anchorHash: sanitizeText(entry.anchorHash, 256),
            previousAnchorHash: sanitizeText(entry.previousAnchorHash, 256),
            previousRootHash: sanitizeText(entry.previousRootHash, 256),
            createdAt: normalizeIsoDate(entry.createdAt, ''),
        }));

    const proofHash = crypto.createHash('sha256').update(
        JSON.stringify({
            type: 'hash_chain_append_only_v1',
            requestedRootHash,
            latestRootHash: sanitizeText(rootContract.latestRootHash, 256),
            latestAnchorHash: sanitizeText(rootContract.latestAnchorHash, 256),
            path,
        }),
        'utf8'
    ).digest('base64url');

    return {
        ok: true,
        reason: '',
        proofType: 'hash_chain_append_only_v1',
        requestedRootHash,
        isLatestRoot: requestedRootHash === sanitizeText(rootContract.latestRootHash, 256),
        anchorIndex: targetIndex,
        latestRootHash: sanitizeText(rootContract.latestRootHash, 256),
        latestAnchorHash: sanitizeText(rootContract.latestAnchorHash, 256),
        anchorCount: clampInt(rootContract.anchorCount, 0, 5_000_000, 0),
        path,
        pathLength: path.length,
        proofHash,
    };
}

async function readExternalAnchorRecords(organizationId, options = {}) {
    const safeOrganizationId = sanitizeOrganizationId(organizationId);
    if (!safeOrganizationId) {
        return {
            ok: false,
            error: 'organizationId is required.',
            code: 'ORG_VALIDATION_FAILED',
            anchors: [],
            recordCount: 0,
            parseErrorCount: 0,
            filePath: '',
            exists: false,
        };
    }
    const filePath = resolveStoreFilePath(safeOrganizationId, options);
    if (!filePath) {
        return {
            ok: false,
            error: 'failed to resolve key transparency root-contract store path.',
            code: 'ORG_VALIDATION_FAILED',
            anchors: [],
            recordCount: 0,
            parseErrorCount: 0,
            filePath: '',
            exists: false,
        };
    }

    let fileContents = '';
    let exists = true;
    try {
        const stat = await fs.stat(filePath);
        if (stat.size > ORG_KEY_TRANSPARENCY_EXTERNAL_MAX_FILE_BYTES) {
            return {
                ok: false,
                error: 'key transparency root-contract external store exceeded max file size.',
                code: 'ORG_STORAGE_LIMIT_REACHED',
                anchors: [],
                recordCount: 0,
                parseErrorCount: 0,
                filePath,
                exists: true,
            };
        }
        fileContents = await fs.readFile(filePath, 'utf8');
    } catch (error) {
        if (error && error.code === 'ENOENT') {
            exists = false;
        } else {
            return {
                ok: false,
                error: 'failed to read key transparency root-contract external store.',
                code: 'ORG_STORAGE_UNAVAILABLE',
                anchors: [],
                recordCount: 0,
                parseErrorCount: 0,
                filePath,
                exists,
            };
        }
    }

    if (!exists || !fileContents.trim()) {
        return {
            ok: true,
            anchors: [],
            recordCount: 0,
            parseErrorCount: 0,
            filePath,
            exists,
        };
    }

    const lines = fileContents.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    const anchors = [];
    let parseErrorCount = 0;
    for (const line of lines) {
        let parsed;
        try {
            parsed = JSON.parse(line);
        } catch (_error) {
            parseErrorCount += 1;
            continue;
        }
        const record = toObjectOrEmpty(parsed);
        if (
            clampInt(record.v, 1, 1_000_000, 0) !== ORG_KEY_TRANSPARENCY_EXTERNAL_RECORD_SCHEMA_VERSION
            || sanitizeText(record.kind, 128) !== ORG_KEY_TRANSPARENCY_EXTERNAL_RECORD_KIND
            || sanitizeOrganizationId(record.organizationId) !== safeOrganizationId
        ) {
            parseErrorCount += 1;
            continue;
        }
        const anchor = sanitizeAnchorRecord(record.anchor);
        if (!anchor) {
            parseErrorCount += 1;
            continue;
        }
        anchors.push(anchor);
    }

    if (parseErrorCount > 0) {
        return {
            ok: false,
            error: 'External key transparency records failed integrity verification.',
            code: 'ORG_INTEGRITY_ERROR',
            anchors: [],
            recordCount: lines.length,
            parseErrorCount,
            filePath,
            exists,
        };
    }

    return {
        ok: true,
        anchors,
        recordCount: lines.length,
        parseErrorCount,
        filePath,
        exists,
    };
}

async function loadOrganizationRootContractFromExternalStore(organizationId, options = {}) {
    const nowIso = normalizeIsoDate(options.nowIso, new Date().toISOString()) || new Date().toISOString();
    const fallbackRootHash = sanitizeText(options.fallbackRootHash, 256);
    const readResult = await readExternalAnchorRecords(organizationId, options);
    if (!readResult.ok) {
        return {
            ...readResult,
            rootContract: buildRootContractFromAnchors([], { nowIso, fallbackRootHash }),
            storageMode: 'external_error',
        };
    }
    let rootContract;
    try {
        rootContract = buildRootContractFromAnchors(readResult.anchors, { nowIso, fallbackRootHash });
    } catch (error) {
        if (error?.code !== 'ORG_INTEGRITY_ERROR') throw error;
        return {
            ...readResult,
            ok: false,
            error: 'External key transparency anchors failed integrity verification.',
            code: error.code,
            anchors: [],
            rootContract: buildRootContractFromAnchors([], { nowIso, fallbackRootHash }),
            storageMode: 'external_error',
        };
    }
    return {
        ok: true,
        rootContract,
        anchorCount: clampInt(rootContract.anchorCount, 0, 5_000_000, 0),
        latestRootHash: sanitizeText(rootContract.latestRootHash, 256),
        latestAnchorHash: sanitizeText(rootContract.latestAnchorHash, 256),
        anchors: rootContract.anchors,
        recordCount: readResult.recordCount,
        parseErrorCount: readResult.parseErrorCount,
        filePath: readResult.filePath,
        exists: readResult.exists,
        storageMode: readResult.exists ? 'external' : 'external_empty',
    };
}

async function appendOrganizationRootAnchorToExternalStore(organizationId, anchorInput, options = {}) {
    const safeOrganizationId = sanitizeOrganizationId(organizationId);
    if (!safeOrganizationId) {
        return {
            ok: false,
            error: 'organizationId is required.',
            code: 'ORG_VALIDATION_FAILED',
        };
    }
    const anchor = sanitizeAnchorRecord(anchorInput);
    if (!anchor) {
        return {
            ok: false,
            error: 'valid root-contract anchor payload is required.',
            code: 'ORG_VALIDATION_FAILED',
        };
    }
    const storeFilePath = resolveStoreFilePath(safeOrganizationId, options);
    if (!storeFilePath) {
        return {
            ok: false,
            error: 'failed to resolve key transparency root-contract store path.',
            code: 'ORG_VALIDATION_FAILED',
        };
    }

    const existing = await loadOrganizationRootContractFromExternalStore(safeOrganizationId, {
        ...options,
        fallbackRootHash: anchor.rootHash,
    });
    if (!existing.ok) return existing;
    const existingAnchor = existing.anchors.find((entry) => entry.anchorHash === anchor.anchorHash);
    if (existingAnchor) {
        return {
            ok: true,
            alreadyAppended: true,
            rootContract: existing.rootContract,
            anchor: existingAnchor,
            storageMode: existing.storageMode,
            filePath: existing.filePath,
        };
    }
    try {
        buildRootContractFromAnchors([...existing.anchors, anchor], { fallbackRootHash: anchor.rootHash });
    } catch (error) {
        if (error?.code !== 'ORG_INTEGRITY_ERROR') throw error;
        return {
            ok: false,
            error: 'External key transparency append requires the next verified anchor.',
            code: error.code,
        };
    }

    const nowIso = normalizeIsoDate(options.nowIso, new Date().toISOString()) || new Date().toISOString();
    const record = {
        v: ORG_KEY_TRANSPARENCY_EXTERNAL_RECORD_SCHEMA_VERSION,
        kind: ORG_KEY_TRANSPARENCY_EXTERNAL_RECORD_KIND,
        organizationId: safeOrganizationId,
        recordId: crypto.randomUUID(),
        writtenAt: nowIso,
        anchor,
    };
    try {
        await ensureStoreDirectory(storeFilePath);
        await fs.appendFile(storeFilePath, `${JSON.stringify(record)}\n`, 'utf8');
    } catch (_error) {
        return {
            ok: false,
            error: 'failed to append key transparency root-contract external anchor record.',
            code: 'ORG_STORAGE_UNAVAILABLE',
        };
    }

    const loaded = await loadOrganizationRootContractFromExternalStore(safeOrganizationId, {
        ...options,
        nowIso,
        fallbackRootHash: anchor.rootHash,
    });
    return {
        ok: Boolean(loaded.ok),
        alreadyAppended: false,
        rootContract: loaded.rootContract,
        anchor: loaded.rootContract?.anchors?.[loaded.rootContract.anchors.length - 1] || null,
        storageMode: loaded.storageMode,
        filePath: loaded.filePath || storeFilePath,
        parseErrorCount: clampInt(loaded.parseErrorCount, 0, 1_000_000, 0),
        error: loaded.ok ? '' : loaded.error,
        code: loaded.ok ? '' : loaded.code,
    };
}

module.exports = {
    ORG_KEY_TRANSPARENCY_EXTERNAL_RECORD_SCHEMA_VERSION,
    ORG_KEY_TRANSPARENCY_EXTERNAL_RECORD_KIND,
    ORG_KEY_TRANSPARENCY_EXTERNAL_DEFAULT_STORE_DIR,
    resolveStoreDirectory,
    resolveStoreFilePath,
    readExternalAnchorRecords,
    buildRootContractInclusionProof,
    loadOrganizationRootContractFromExternalStore,
    appendOrganizationRootAnchorToExternalStore,
};
