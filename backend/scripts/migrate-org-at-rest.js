const { logFailure } = require('../lib/secretSecurity');
require('dotenv').config();

const prisma = require('../prisma/client');
const { encryptAtRest, encryptEmail } = require('../lib/security');

const AT_REST_PREFIX = 'enc:v1:';

function hasValue(value) {
    return String(value ?? '').trim().length > 0;
}

function isAtRestProtected(value) {
    return String(value ?? '').startsWith(AT_REST_PREFIX);
}

function protectAtRestIfNeeded(value, context) {
    const raw = String(value ?? '').trim();
    if (!raw) return raw;
    if (isAtRestProtected(raw)) return raw;
    return encryptAtRest(raw, `orgs.${context}`);
}

function protectInviteEmailIfNeeded(value) {
    const raw = String(value ?? '').trim();
    if (!raw) return raw;
    // Legacy/plain invite rows contain "name@domain"; encrypted emails are base64 payloads.
    if (!raw.includes('@')) return raw;
    return encryptEmail(raw);
}

async function migrateOrganizations() {
    const rows = await prisma.organization.findMany({
        select: { id: true, name: true, encryptedPrivateMetadata: true },
    });
    let updated = 0;
    for (const row of rows) {
        const nextName = protectAtRestIfNeeded(row.name, 'organization_name');
        const nextMetadata = hasValue(row.encryptedPrivateMetadata)
            ? protectAtRestIfNeeded(row.encryptedPrivateMetadata, 'organization_private_metadata')
            : row.encryptedPrivateMetadata;
        if (nextName === row.name && nextMetadata === row.encryptedPrivateMetadata) continue;
        await prisma.organization.update({
            where: { id: row.id },
            data: {
                name: nextName,
                encryptedPrivateMetadata: nextMetadata || null,
            },
        });
        updated += 1;
    }
    return { scanned: rows.length, updated };
}

async function migrateGroups() {
    const rows = await prisma.organizationGroup.findMany({
        select: { id: true, name: true, description: true },
    });
    let updated = 0;
    for (const row of rows) {
        const nextName = protectAtRestIfNeeded(row.name, 'group_name');
        const nextDescription = hasValue(row.description)
            ? protectAtRestIfNeeded(row.description, 'group_description')
            : row.description;
        if (nextName === row.name && nextDescription === row.description) continue;
        await prisma.organizationGroup.update({
            where: { id: row.id },
            data: {
                name: nextName,
                description: nextDescription || null,
            },
        });
        updated += 1;
    }
    return { scanned: rows.length, updated };
}

async function migrateVaults() {
    const rows = await prisma.organizationVault.findMany({
        select: { id: true, nameEncrypted: true, descriptionEncrypted: true },
    });
    let updated = 0;
    for (const row of rows) {
        const nextName = protectAtRestIfNeeded(row.nameEncrypted, 'vault_name_encrypted');
        const nextDescription = hasValue(row.descriptionEncrypted)
            ? protectAtRestIfNeeded(row.descriptionEncrypted, 'vault_description_encrypted')
            : row.descriptionEncrypted;
        if (nextName === row.nameEncrypted && nextDescription === row.descriptionEncrypted) continue;
        await prisma.organizationVault.update({
            where: { id: row.id },
            data: {
                nameEncrypted: nextName,
                descriptionEncrypted: nextDescription || null,
            },
        });
        updated += 1;
    }
    return { scanned: rows.length, updated };
}

async function migrateItems() {
    const rows = await prisma.organizationItem.findMany({
        select: { id: true, ciphertext: true, wrappedItemKey: true },
    });
    let updated = 0;
    for (const row of rows) {
        const nextCiphertext = protectAtRestIfNeeded(row.ciphertext, 'item_ciphertext');
        const nextWrapped = protectAtRestIfNeeded(row.wrappedItemKey, 'item_wrapped_key');
        if (nextCiphertext === row.ciphertext && nextWrapped === row.wrappedItemKey) continue;
        await prisma.organizationItem.update({
            where: { id: row.id },
            data: {
                ciphertext: nextCiphertext,
                wrappedItemKey: nextWrapped,
            },
        });
        updated += 1;
    }
    return { scanned: rows.length, updated };
}

async function migrateItemVersions() {
    const rows = await prisma.organizationItemVersion.findMany({
        select: { id: true, ciphertext: true, wrappedItemKey: true },
    });
    let updated = 0;
    for (const row of rows) {
        const nextCiphertext = protectAtRestIfNeeded(row.ciphertext, 'item_ciphertext');
        const nextWrapped = protectAtRestIfNeeded(row.wrappedItemKey, 'item_wrapped_key');
        if (nextCiphertext === row.ciphertext && nextWrapped === row.wrappedItemKey) continue;
        await prisma.organizationItemVersion.update({
            where: { id: row.id },
            data: {
                ciphertext: nextCiphertext,
                wrappedItemKey: nextWrapped,
            },
        });
        updated += 1;
    }
    return { scanned: rows.length, updated };
}

async function migrateInvites() {
    const rows = await prisma.organizationInvite.findMany({
        select: { id: true, email: true },
    });
    let updated = 0;
    for (const row of rows) {
        const nextEmail = protectInviteEmailIfNeeded(row.email);
        if (nextEmail === row.email) continue;
        await prisma.organizationInvite.update({
            where: { id: row.id },
            data: { email: nextEmail },
        });
        updated += 1;
    }
    return { scanned: rows.length, updated };
}

async function migrateAccessGrants() {
    const rows = await prisma.organizationAccessGrant.findMany({
        select: { id: true, grantCiphertext: true },
    });
    let updated = 0;
    for (const row of rows) {
        const nextCiphertext = protectAtRestIfNeeded(row.grantCiphertext, 'access_grant_ciphertext');
        if (nextCiphertext === row.grantCiphertext) continue;
        await prisma.organizationAccessGrant.update({
            where: { id: row.id },
            data: { grantCiphertext: nextCiphertext },
        });
        updated += 1;
    }
    return { scanned: rows.length, updated };
}

async function migrateContinuityPackages() {
    const rows = await prisma.organizationContinuityPackage.findMany({
        select: { id: true, packageCiphertext: true },
    });
    let updated = 0;
    for (const row of rows) {
        const nextCiphertext = protectAtRestIfNeeded(row.packageCiphertext, 'continuity_package_ciphertext');
        if (nextCiphertext === row.packageCiphertext) continue;
        await prisma.organizationContinuityPackage.update({
            where: { id: row.id },
            data: { packageCiphertext: nextCiphertext },
        });
        updated += 1;
    }
    return { scanned: rows.length, updated };
}

async function main() {
    const summary = {};
    summary.organizations = await migrateOrganizations();
    summary.groups = await migrateGroups();
    summary.vaults = await migrateVaults();
    summary.items = await migrateItems();
    summary.itemVersions = await migrateItemVersions();
    summary.invites = await migrateInvites();
    summary.accessGrants = await migrateAccessGrants();
    summary.continuityPackages = await migrateContinuityPackages();

    console.log('[org-at-rest-migration] completed');
    for (const [key, value] of Object.entries(summary)) {
        console.log(`- ${key}: scanned=${value.scanned}, updated=${value.updated}`);
    }
}

main()
    .catch((error) => {
        logFailure('Organization at-rest migration');
        process.exitCode = 1;
    })
    .finally(async () => {
        await prisma.$disconnect().catch(() => null);
    });
