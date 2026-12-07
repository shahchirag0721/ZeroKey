const { isUtf8 } = require('node:buffer');
const { AT_REST_ENVELOPE_PREFIX, getAtRestAad, openEnvelope, readAtRestEnvelope, sealAtRestEnvelope, sealEnvelope } = require('./serverEnvelope');
const { deriveKeyFromSecret, isStrongGeneratedSecret, legacyKeyRing, requireSecret, secretValue, validKeyVersion } = require('./secretSecurity');
const { inspectEmailLookup, isValidEmailAddress, openEmailEnvelope, sealEmailEnvelope } = require('./security');
const { inspectEmailLookups } = require('./emailLookupIntegrity');
const { generateTotpCode } = require('./twoFactor');
const { PRIVATE_METADATA_CONTEXT, inspectOrganizationPrivateMetadata } = require('../org/privateMetadataStore');
const { ADMIN_SECRET_STORE_METADATA_KEY, normalizeAdminSecretPurpose } = require('../admin/adminSecretStore');

const EMAIL = 'EMAIL_ENCRYPTION_KEY';
const AT_REST = 'DATA_AT_REST_KEY';
const TOTP = 'TWO_FACTOR_ENCRYPTION_KEY';
const SERVER_ENCRYPTION_KEYS = [EMAIL, AT_REST, TOTP];
const CHALLENGES = ['loginTwoFactorChallenge', 'passkeyChallenge', 'stepUpChallenge'];

const FIELD_MAP = [
    { model: 'user', fields: { emailEncrypted: { key: EMAIL, lookup: 'emailLookupHash' } } },
    { model: 'breachMonitoredEmail', fields: { email: { key: EMAIL, lookup: 'emailLookupHash' } } },
    { model: 'organizationInvite', fields: { email: { key: EMAIL, lookup: 'emailLookupHash' } } },
    { model: 'emergencyAccessRequest', fields: { granteeEmailEncrypted: { key: EMAIL, lookup: 'granteeEmailLookupHash' } } },
    { model: 'userTwoFactor', pk: 'userId', fields: { secretEncrypted: { key: TOTP }, pendingSecretEncrypted: { key: TOTP } } },
    { model: 'vaultPassword', atRest: { folder: 'vault.folder' }, encryptedOnly: true },
    { model: 'organization', atRest: { name: 'orgs.organization_name', encryptedPrivateMetadata: PRIVATE_METADATA_CONTEXT } },
    { model: 'organizationGroup', atRest: { name: 'orgs.group_name', description: 'orgs.group_description' } },
    { model: 'organizationVault', atRest: { nameEncrypted: 'orgs.vault_name_encrypted', descriptionEncrypted: 'orgs.vault_description_encrypted' } },
    { model: 'organizationItem', atRest: { ciphertext: 'orgs.item_ciphertext', wrappedItemKey: 'orgs.item_wrapped_key' } },
    { model: 'organizationItemVersion', updatedAt: false, atRest: { ciphertext: 'orgs.item_ciphertext', wrappedItemKey: 'orgs.item_wrapped_key' } },
    { model: 'organizationAccessGrant', updatedAt: false, atRest: { grantCiphertext: 'orgs.access_grant_ciphertext' } },
    { model: 'organizationContinuityPackage', atRest: { packageCiphertext: 'orgs.continuity_package_ciphertext' } },
    { model: 'adminSecretReference', updatedAt: false, fields: { encryptedSecret: { key: AT_REST, admin: true } } },
];

const FALLBACK_NAMES = { [EMAIL]: 'JWT_SECRET', [AT_REST]: EMAIL, [TOTP]: 'JWT_SECRET' };

function integrityError(field) {
    return Object.assign(new Error('Stored value failed rotation integrity check: ' + field), { rotationIntegrity: true });
}

function adminContext(organizationId, purpose) {
    if (!normalizeAdminSecretPurpose(purpose)) throw integrityError('adminSecretReference.purpose');
    return 'orgs.admin_secret.' + organizationId + '.' + purpose;
}

function getKeyRings(nextSecrets, atRestGeneration, emailGeneration, encryptionKeys) {
    const nextValues = encryptionKeys.map(name => nextSecrets[name]);
    if (new Set(nextValues).size !== encryptionKeys.length || nextValues.some(value => !isStrongGeneratedSecret(value))) {
        throw new Error('Provide distinct, generated replacement encryption keys for this stage.');
    }
    const active = SERVER_ENCRYPTION_KEYS.map(name => requireSecret(name, FALLBACK_NAMES[name]));
    if (nextValues.some(value => active.includes(value))) throw new Error('Replacement encryption keys must be new.');
    return Object.fromEntries(encryptionKeys.map(name => {
        const source = legacyKeyRing(name, FALLBACK_NAMES[name]);
        const next = deriveKeyFromSecret(nextSecrets[name]);
        if (source.some(key => key.equals(next))) throw new Error('Replacement key matches a legacy key.');
        const generations = name === TOTP ? {} : {
            generation: name === AT_REST ? atRestGeneration : emailGeneration,
            activeGeneration: secretValue(name + '_VERSION'),
            previousGeneration: secretValue(name + '_PREVIOUS_VERSION'),
        };
        return [name, { source, next, ...generations }];
    }));
}

function sourceKeyForGeneration(ring, generation) {
    if (generation === ring.activeGeneration) return ring.source[0];
    if (generation === ring.previousGeneration) return ring.source[1];
    return undefined;
}

function classify(raw, definition, keyRing, context, label) {
    if (definition.key === AT_REST && !raw.startsWith(AT_REST_ENVELOPE_PREFIX)) {
        if (definition.admin || raw.startsWith('enc:')) throw integrityError(label);
        return { plaintext: Buffer.from(raw), existing: false };
    }
    if (definition.key === EMAIL && isValidEmailAddress(raw.trim())) {
        return { plaintext: Buffer.from(raw), existing: false };
    }
    if (definition.key === EMAIL) {
        const nextPlaintext = openEmailEnvelope(raw.trim(), {
            keys: keyRing.generation ? [] : [keyRing.next],
            keyForGeneration: generation => generation === keyRing.generation ? keyRing.next : undefined,
        });
        if (nextPlaintext) return { plaintext: nextPlaintext, existing: true };
        const plaintext = openEmailEnvelope(raw.trim(), {
            keys: keyRing.source,
            keyForGeneration: generation => sourceKeyForGeneration(keyRing, generation),
        });
        if (!plaintext) throw integrityError(label);
        return { plaintext, existing: false };
    }
    const envelope = context ? readAtRestEnvelope(raw) : { encoded: raw, generation: '' };
    if (!envelope) throw integrityError(label);
    const { encoded, generation } = envelope;
    const aad = context ? getAtRestAad(context, generation) : undefined;
    if (!context || generation === keyRing.generation) {
        const nextPlaintext = openEnvelope(encoded, [keyRing.next], aad);
        if (nextPlaintext) return { plaintext: nextPlaintext, existing: true };
        if (context) throw integrityError(label);
    }
    let sourceKeys = keyRing.source;
    if (generation) {
        if (generation === keyRing.activeGeneration) sourceKeys = sourceKeys.slice(0, 1);
        else if (generation === keyRing.previousGeneration) sourceKeys = sourceKeys.slice(1, 2);
        else throw integrityError(label);
    }
    const plaintext = openEnvelope(encoded, sourceKeys, aad);
    if (!plaintext) throw integrityError(label);
    return { plaintext, existing: false };
}

function rewriteEnvelope(raw, definition, row, rings, label, onLegacyLookup) {
    const keyRing = rings[definition.key];
    const context = definition.admin ? adminContext(row.organizationId, row.purpose) : definition.context;
    const opened = classify(raw, definition, keyRing, context, label);
    let plaintext = opened.plaintext;
    if (definition.key === EMAIL) {
        const email = plaintext.toString('utf8').trim();
        if (!isUtf8(plaintext) || !isValidEmailAddress(email)) throw integrityError(label + ' email format');
        if (definition.lookup) {
            const { status } = inspectEmailLookup(email, row[definition.lookup]);
            if (status !== 'current' && status !== 'legacy') throw integrityError(label + ' lookup');
            if (status === 'legacy') onLegacyLookup();
        }
    }
    if (definition.key === TOTP) {
        const secret = plaintext.toString('utf8');
        if (!isUtf8(plaintext) || !/^[A-Z2-7]{16,128}={0,6}$/i.test(secret)) throw integrityError(label + ' seed format');
        generateTotpCode(secret, 0);
    }

    if (context === PRIVATE_METADATA_CONTEXT) {
        plaintext = rewriteOrganizationMetadata(plaintext, row.id, rings);
    }
    if (opened.existing && plaintext.equals(opened.plaintext)) return raw;

    const replacement = definition.key === EMAIL ? sealEmailEnvelope(plaintext, keyRing.next, keyRing.generation)
        : context ? sealAtRestEnvelope(plaintext, keyRing.next, context, keyRing.generation) : sealEnvelope(plaintext, keyRing.next);
    const verified = classify(replacement, definition, keyRing, context, label);
    if (!verified.existing || !verified.plaintext.equals(plaintext)) throw integrityError(label);
    return replacement;
}

function rejectUnmappedEnvelope(value) {
    if (typeof value === 'string' && value.startsWith('enc:')) throw integrityError('organization metadata envelope');
    if (value && typeof value === 'object') Object.values(value).forEach(rejectUnmappedEnvelope);
}

function rewriteOrganizationMetadata(plaintext, organizationId, rings) {
    const { format, data: metadata } = inspectOrganizationPrivateMetadata(plaintext.toString('utf8'));
    if (format === 'legacy_client_blob') return plaintext;
    if (format !== 'json_object') throw integrityError('organization private metadata format');

    let changed = false;
    for (const [key, value] of Object.entries(metadata)) {
        if (key !== ADMIN_SECRET_STORE_METADATA_KEY) {
            rejectUnmappedEnvelope(value);
            continue;
        }
        if (!value || typeof value !== 'object' || Array.isArray(value)) throw integrityError('legacy admin secret store');
        for (const record of Object.values(value)) {
            if (!record || typeof record.encryptedSecret !== 'string') throw integrityError('legacy admin secret record');
            for (const [property, nested] of Object.entries(record)) {
                if (property !== 'encryptedSecret') rejectUnmappedEnvelope(nested);
            }
            const next = rewriteEnvelope(record.encryptedSecret, { key: AT_REST, admin: true }, {
                organizationId, purpose: record.purpose,
            }, rings, 'legacy admin secret');
            changed ||= next !== record.encryptedSecret;
            record.encryptedSecret = next;
        }
    }
    return changed ? Buffer.from(JSON.stringify(metadata)) : plaintext;
}

async function rotateModel(tx, mapping, rings, apply) {
    const { model, pk = 'id', updatedAt = true, fields = {}, atRest = {}, encryptedOnly = false } = mapping;
    const definitions = {
        ...fields,
        ...Object.fromEntries(Object.entries(atRest).map(([field, context]) => [field, { key: AT_REST, context }])),
    };
    const select = { [pk]: true, ...(updatedAt ? { updatedAt: true } : {}) };
    for (const [field, definition] of Object.entries(definitions)) {
        select[field] = true;
        if (definition.lookup) select[definition.lookup] = true;
        if (definition.admin) Object.assign(select, { organizationId: true, purpose: true });
    }
    const counts = { rows: 0, changedFields: 0, legacyLookupMatches: 0 };
    const countLegacyLookup = () => { counts.legacyLookupMatches += 1; };
    let after;
    while (true) {
        const rows = await tx[model].findMany({
            select, take: 100, orderBy: { [pk]: 'asc' },
            ...(after ? { where: { [pk]: { gt: after } } } : {}),
        });
        if (!rows.length) return counts;
        for (const row of rows) {
            const updates = {};
            for (const [field, definition] of Object.entries(definitions)) {
                const raw = row[field];
                if (raw == null || raw === '') continue;
                if (encryptedOnly && !raw.startsWith('enc:')) continue;
                const replacement = rewriteEnvelope(raw, definition, row, rings, model + '.' + field, countLegacyLookup);
                if (replacement !== raw) updates[field] = replacement;
            }
            counts.rows += 1;
            counts.changedFields += Object.keys(updates).length;
            if (apply && Object.keys(updates).length) {
                if (updatedAt) updates.updatedAt = row.updatedAt;
                const saved = await tx[model].update({ where: { [pk]: row[pk] }, data: updates, select });
                for (const [field, value] of Object.entries(updates)) {
                    if (field === 'updatedAt') {
                        if (saved.updatedAt.getTime() !== value.getTime()) throw integrityError(model + '.updatedAt');
                    } else if (saved[field] !== value) throw integrityError(model + '.' + field);
                }
            }
        }
        after = rows.at(-1)[pk];
    }
}

async function rotateServerSecrets(prisma, { nextSecrets, pepperVersion, atRestGeneration, emailGeneration, adoptThrottle, adoptHumanCode, apply = false, stage = 'all' }) {
    if (!['all', 'independent', 'identity'].includes(stage)) throw new Error('Unknown rotation stage.');
    const includeEmail = stage !== 'independent';
    const includeSessions = stage !== 'identity';
    if (!includeSessions && (adoptThrottle || adoptHumanCode)) throw new Error('Fallback key adoption requires session rotation.');
    if (includeEmail && !validKeyVersion(pepperVersion)) throw new Error('A verifier generation label is required.');
    if (includeEmail && (emailGeneration || secretValue('EMAIL_ENCRYPTION_KEY_VERSION'))
        && (!validKeyVersion(emailGeneration) || [secretValue('EMAIL_ENCRYPTION_KEY_VERSION'), secretValue('EMAIL_ENCRYPTION_KEY_PREVIOUS_VERSION')].includes(emailGeneration))) {
        throw new Error('A new email key generation label is required.');
    }
    if (includeSessions && (!validKeyVersion(atRestGeneration)
        || [secretValue('DATA_AT_REST_KEY_VERSION'), secretValue('DATA_AT_REST_KEY_PREVIOUS_VERSION')].includes(atRestGeneration))) {
        throw new Error('A new at-rest key generation label is required.');
    }
    const keys = [
        ...(includeEmail ? [EMAIL] : []),
        ...(includeSessions ? [AT_REST, TOTP] : []),
    ];
    const rings = getKeyRings(nextSecrets, atRestGeneration, emailGeneration, keys);
    const inventory = FIELD_MAP.filter(mapping => {
        const isEmail = Object.values(mapping.fields || {}).some(field => field.key === EMAIL);
        return isEmail ? includeEmail : includeSessions;
    });
    const lockedModels = inventory.map(entry => entry.model);
    if (includeSessions) lockedModels.push(...CHALLENGES, 'userSession', 'organizationSession');
    if (includeEmail) lockedModels.push('breachIncident');
    if (adoptHumanCode) lockedModels.push('secretShareLink');
    // Identifiers come only from the model inventory above.
    const tables = lockedModels.map(model => '"' + model[0].toUpperCase() + model.slice(1) + '"');
    if (adoptThrottle) tables.push('public.auth_attempts');
    const quotedTables = tables.sort().join(', ');
    return prisma.$transaction(async tx => {
        const lockedDependencies = {};
        if (apply) {
            await tx.$executeRawUnsafe("SET LOCAL lock_timeout = '5s'");
            await tx.$executeRawUnsafe('LOCK TABLE ' + quotedTables + ' IN ACCESS EXCLUSIVE MODE');
            if (adoptThrottle) {
                const now = Date.now();
                const [state] = await tx.$queryRaw`SELECT EXISTS(
                    SELECT 1 FROM public.auth_attempts WHERE expires_ms > ${now} OR until_ms > ${now}) AS active`;
                if (state.active) throw integrityError('unexpired authentication cooldown namespace');
                lockedDependencies.unexpiredCooldowns = 0;
            }
            if (adoptHumanCode) {
                const [state] = await tx.$queryRaw`SELECT EXISTS(
                    SELECT 1 FROM public."SecretShareLink"
                    WHERE "accessCodeHash" IS NOT NULL AND "revokedAt" IS NULL
                        AND ("expiresAt" AT TIME ZONE 'UTC') > now() AND "viewCount" < "maxViews") AS active`;
                if (state.active) throw integrityError('unexpired code-protected share namespace');
                lockedDependencies.usableCodeProtectedShares = 0;
            }
        }
        let emailIntegrity = null;
        if (includeEmail) {
            const emailRing = rings[EMAIL];
            const { verified, counts } = await inspectEmailLookups(tx, {
                keys: [emailRing.next, ...emailRing.source],
                keyForGeneration: generation => generation === emailRing.generation ? emailRing.next : sourceKeyForGeneration(emailRing, generation),
            });
            if (!verified) throw integrityError('email identity and lookup preflight');
            emailIntegrity = counts;
        }
        const data = {};
        for (const mapping of inventory) data[mapping.model] = await rotateModel(tx, mapping, rings, apply);

        const pendingPasswordVerifiers = includeEmail ? await tx.user.count({
            where: { NOT: { passwordHash: { endsWith: '$pver=' + pepperVersion } } },
        }) : null;
        const sessionChanges = {};
        if (apply && includeSessions) {
            const now = new Date();
            sessionChanges.userSessions = (await tx.userSession.updateMany({
                where: { revokedAt: null, expiresAt: { gt: now } }, data: { revokedAt: now },
            })).count;
            sessionChanges.organizationSessions = (await tx.organizationSession.updateMany({
                where: { revokedAt: null, status: 'active' }, data: { revokedAt: now, status: 'revoked' },
            })).count;
            for (const model of CHALLENGES) {
                sessionChanges[model] = (await tx[model].updateMany({
                    where: { expiresAt: { gt: now }, consumedAt: null }, data: { expiresAt: now },
                })).count;
            }
        }
        return { apply, stage, data, emailIntegrity, pendingPasswordVerifiers, sessionChanges, lockedDependencies };
    }, { timeout: 600_000, isolationLevel: apply ? 'ReadCommitted' : 'RepeatableRead' });
}

module.exports = { rotateServerSecrets, SERVER_ENCRYPTION_KEYS };
