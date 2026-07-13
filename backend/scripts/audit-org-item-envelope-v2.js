require('dotenv').config();

const prisma = require('../prisma/client');
const { decryptAtRest, isBase64 } = require('../lib/security');

const MAX_SAMPLE_IDS = 20;
const ORG_ITEM_ENVELOPE_V2_KIND = 'organization-item-envelope-v2';
const ORG_ITEM_WRAP_HINT_KIND = 'organization-item-wrap-hint';
const ORG_ITEM_ENVELOPE_FIELDS = ['title', 'username', 'password', 'url', 'notes', 'totpSeed'];

function decodeBase64Utf8(value) {
    const safe = String(value || '').trim();
    if (!safe || !isBase64(safe)) return '';
    try {
        return Buffer.from(safe, 'base64').toString('utf8');
    } catch {
        return '';
    }
}

function parseBase64JsonObject(value) {
    const decoded = decodeBase64Utf8(value);
    if (!decoded) return null;
    try {
        const parsed = JSON.parse(decoded);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            return parsed;
        }
    } catch {
        return null;
    }
    return null;
}

function isEncryptedFieldEnvelope(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const ciphertext = String(value.ciphertext || '').trim();
    const nonce = String(value.nonce || '').trim();
    return Boolean(ciphertext && nonce && isBase64(ciphertext) && isBase64(nonce));
}

function classifyCiphertext(value) {
    const safe = String(value || '').trim();
    if (!safe) return 'empty';
    if (!isBase64(safe)) return 'non_base64';
    const parsed = parseBase64JsonObject(safe);
    if (!parsed) return 'base64_non_json';

    if (Number(parsed.v) === 2 && String(parsed.kind || '').trim() === ORG_ITEM_ENVELOPE_V2_KIND) {
        if (String(parsed.scope || '').trim() !== 'organization-item') return 'v2_wrong_scope';
        if (String(parsed.alg || '').trim() !== 'AES-256-GCM') return 'v2_wrong_alg';
        const fields = parsed.fields;
        if (!fields || typeof fields !== 'object' || Array.isArray(fields)) return 'v2_missing_fields';
        for (const field of ORG_ITEM_ENVELOPE_FIELDS) {
            if (!isEncryptedFieldEnvelope(fields[field])) {
                return 'v2_bad_field_envelope';
            }
        }
        return 'v2_ok';
    }

    if (String(parsed.type || '').trim() === 'organization-item' || Number(parsed.v || 0) === 1) {
        return 'legacy_v1_plain_payload';
    }

    return 'unknown_json_payload';
}

function classifyWrappedItemKey(value) {
    const safe = String(value || '').trim();
    if (!safe) return 'empty';
    if (!isBase64(safe)) return 'non_base64';
    const parsed = parseBase64JsonObject(safe);
    if (!parsed) return 'base64_non_json';
    const kind = String(parsed.kind || '').trim();
    const version = Number(parsed.v || 0);
    if (version === 2 && kind === ORG_ITEM_WRAP_HINT_KIND) return 'v2_hint';
    if (kind === 'wrapped-item-key-envelope') return 'legacy_wrap_envelope';
    if (kind === 'wrapped-item-key-fallback') return 'legacy_wrap_fallback';
    return 'unknown_wrap_payload';
}

function bump(counter, key) {
    counter[key] = Number(counter[key] || 0) + 1;
}

function maybePushSample(samples, id, cipherStatus, wrapStatus) {
    if (samples.length >= MAX_SAMPLE_IDS) return;
    if (cipherStatus === 'v2_ok' && (wrapStatus === 'v2_hint' || wrapStatus === 'legacy_wrap_envelope' || wrapStatus === 'legacy_wrap_fallback')) {
        return;
    }
    samples.push({ id, cipherStatus, wrapStatus });
}

async function auditRows(modelName, rows) {
    const summary = {
        model: modelName,
        scanned: rows.length,
        cipherStatus: {},
        wrapStatus: {},
        samples: [],
    };

    for (const row of rows) {
        const rawCiphertext = decryptAtRest(row.ciphertext, 'orgs.item_ciphertext');
        const rawWrappedItemKey = decryptAtRest(row.wrappedItemKey, 'orgs.item_wrapped_key');
        const cipherStatus = classifyCiphertext(rawCiphertext);
        const wrapStatus = classifyWrappedItemKey(rawWrappedItemKey);
        bump(summary.cipherStatus, cipherStatus);
        bump(summary.wrapStatus, wrapStatus);
        maybePushSample(summary.samples, row.id, cipherStatus, wrapStatus);
    }

    return summary;
}

async function main() {
    const [items, itemVersions] = await Promise.all([
        prisma.organizationItem.findMany({
            select: {
                id: true,
                ciphertext: true,
                wrappedItemKey: true,
            },
            orderBy: { createdAt: 'asc' },
        }),
        prisma.organizationItemVersion.findMany({
            select: {
                id: true,
                ciphertext: true,
                wrappedItemKey: true,
            },
            orderBy: { createdAt: 'asc' },
        }),
    ]);

    const [itemSummary, versionSummary] = await Promise.all([
        auditRows('organizationItem', items),
        auditRows('organizationItemVersion', itemVersions),
    ]);

    const payload = {
        generatedAt: new Date().toISOString(),
        itemSummary,
        versionSummary,
    };

    console.log('[org-item-envelope-v2-audit] completed');
    console.log(JSON.stringify(payload, null, 2));
}

main()
    .catch((error) => {
        console.error('[org-item-envelope-v2-audit] failed', error);
        process.exitCode = 1;
    })
    .finally(async () => {
        await prisma.$disconnect().catch(() => null);
    });
