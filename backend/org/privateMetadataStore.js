async function updateOrganizationPrivateMetadata(tx, organizationId, previousCiphertext, nextCiphertext) {
    try {
        return await tx.organization.update({
            where: { id: organizationId, encryptedPrivateMetadata: previousCiphertext },
            data: { encryptedPrivateMetadata: nextCiphertext },
            select: { updatedAt: true },
        });
    } catch (error) {
        if (error?.code !== 'P2025') throw error;
        const conflict = new Error('Organization settings changed. Reload the settings before trying again.', { cause: error });
        conflict.code = 'ORG_METADATA_CONFLICT';
        conflict.statusCode = 409;
        conflict.expose = true;
        throw conflict;
    }
}

const { decryptAtRestVerified } = require('../lib/security');
const { decodeCanonicalBase64 } = require('../lib/serverEnvelope');

const PRIVATE_METADATA_CONTEXT = 'orgs.organization_private_metadata';

function inspectOrganizationPrivateMetadata(value) {
    const raw = String(value ?? '').trim();
    if (!raw) return { format: 'empty', data: {} };
    try {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            return { format: 'json_object', data: parsed };
        }
        return { format: 'unclassified' };
    } catch {
        // Older organizations store the client-managed metadata as a base64 string.
    }
    if (decodeCanonicalBase64(raw)) return { format: 'legacy_client_blob', data: { encryptedOrgMetadata: raw } };
    return { format: 'unclassified' };
}

function parseOrganizationPrivateMetadata(value) {
    const plaintext = decryptAtRestVerified(value, PRIVATE_METADATA_CONTEXT);
    const identified = inspectOrganizationPrivateMetadata(plaintext);
    // Keep existing opaque values intact on ordinary reads. Rotation requires a known format.
    return identified.data ?? { encryptedOrgMetadata: plaintext };
}

module.exports = { PRIVATE_METADATA_CONTEXT, inspectOrganizationPrivateMetadata, parseOrganizationPrivateMetadata, updateOrganizationPrivateMetadata };
