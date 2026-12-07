import { createHash, createPublicKey, verify } from 'node:crypto';
import { closeSync, fstatSync, openSync, readSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const MANIFEST_VERSION = 1;
const READER_ARTIFACT = 'recovery-kit-reader.html';
const MAX_READER_BYTES = 2 * 1024 * 1024;
const SHA256_HEX = /^[a-f0-9]{64}$/;
const RELEASE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

function readBoundedFile(file, maximum) {
    const handle = openSync(file, 'r');
    try {
        const info = fstatSync(handle);
        const { size } = info;
        if (!info.isFile() || !size || size > maximum) throw new Error('Invalid release file size.');
        const buffer = Buffer.alloc(size + 1);
        let used = 0;
        while (used < buffer.length) {
            const count = readSync(handle, buffer, used, buffer.length - used, null);
            if (!count) break;
            used += count;
        }
        if (used !== size) throw new Error('Release file changed during verification.');
        return buffer.subarray(0, used);
    } finally {
        closeSync(handle);
    }
}

export function verifyReleaseArtifact({ file, artifact, maxBytes, manifest, signature, publicKey, fingerprint, release }) {
    if (typeof fingerprint !== 'string' || !SHA256_HEX.test(fingerprint) || typeof release !== 'string' || !RELEASE_ID.test(release)) {
        throw new Error('Provide the independently trusted release ID and signer fingerprint.');
    }
    // The trust anchor is the registered fingerprint of the signer's DER SPKI.
    const key = createPublicKey({ key: readBoundedFile(publicKey, 4096), format: 'pem', type: 'spki' });
    if (key.asymmetricKeyType !== 'ed25519' || sha256(key.export({ type: 'spki', format: 'der' })) !== fingerprint) {
        throw new Error('The signer did not match the trusted Ed25519 key.');
    }
    const signed = readBoundedFile(manifest, 4096);
    const detached = readBoundedFile(signature, 64);
    if (detached.length !== 64 || !verify(null, signed, key, detached)) {
        throw new Error('The release manifest signature did not verify.');
    }
    const claim = JSON.parse(signed.toString('utf8'));
    if (claim?.version !== MANIFEST_VERSION || claim.release !== release || claim.artifact !== artifact
        || !SHA256_HEX.test(claim.sha256) || !Number.isSafeInteger(claim.bytes) || claim.bytes < 1 || claim.bytes > maxBytes) {
        throw new Error('The signed manifest does not describe the approved release artifact.');
    }
    const bytes = readBoundedFile(file, maxBytes);
    if (bytes.length !== claim.bytes || sha256(bytes) !== claim.sha256) {
        throw new Error('The artifact does not match the signed manifest.');
    }
    return { release, artifact, sha256: claim.sha256 };
}

export function verifyRecoveryKitRelease({ reader, ...trust }) {
    return verifyReleaseArtifact({ ...trust, file: reader, artifact: READER_ARTIFACT, maxBytes: MAX_READER_BYTES });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    try {
        const keys = ['reader', 'manifest', 'signature', 'public-key', 'fingerprint', 'release'];
        const { values } = parseArgs({ options: Object.fromEntries(keys.map(key => [key, { type: 'string' }])) });
        if (!keys.every(key => values[key])) throw new Error('Supply --reader, --manifest, --signature, --public-key, --fingerprint and --release.');
        const result = verifyRecoveryKitRelease({ ...values, publicKey: values['public-key'] });
        console.log(`Verified Recovery Kit reader ${result.release} (${result.sha256}).`);
    } catch (error) {
        console.error(error.message);
        process.exitCode = 1;
    }
}
