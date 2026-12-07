import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { mkdtempSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { verifyRecoveryKitRelease, verifyReleaseArtifact } from './verify-recovery-kit-release.mjs';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const dir = mkdtempSync(join(tmpdir(), 'zk-reader-provenance-'));
const files = {
    reader: join(dir, 'recovery-kit-reader.html'),
    manifest: join(dir, 'manifest.json'),
    signature: join(dir, 'manifest.sig'),
    publicKey: join(dir, 'signer.pem'),
};
const created = new Set();
function save(file, bytes) {
    writeFileSync(file, bytes);
    created.add(file);
}

try {
    const reader = process.argv[2] ? readFileSync(process.argv[2]) : Buffer.from('<!doctype html><title>Synthetic reader</title>');
    const release = 'm02-synthetic-signing-fixture';
    const claim = { version: 1, release, artifact: 'recovery-kit-reader.html', sha256: digest(reader), bytes: reader.length };
    const { publicKey, privateKey } = generateKeyPairSync('ed25519');
    const publicPem = publicKey.export({ type: 'spki', format: 'pem' });
    const fingerprint = digest(publicKey.export({ type: 'spki', format: 'der' }));
    const signedManifest = Buffer.from(JSON.stringify(claim));
    const detached = sign(null, signedManifest, privateKey);
    save(files.reader, reader);
    save(files.manifest, signedManifest);
    save(files.signature, detached);
    save(files.publicKey, publicPem);
    const args = { ...files, fingerprint, release };
    assert.equal(verifyRecoveryKitRelease(args).sha256, claim.sha256);
    assert.throws(() => verifyRecoveryKitRelease({ ...args, release: 'older-release' }), /approved release artifact/);
    save(files.reader, Buffer.concat([reader, Buffer.from('modified')]));
    assert.throws(() => verifyRecoveryKitRelease(args), /does not match/);
    save(files.reader, reader);
    save(files.manifest, Buffer.concat([signedManifest, Buffer.from(' ')]));
    assert.throws(() => verifyRecoveryKitRelease(args), /signature did not verify/);
    save(files.manifest, signedManifest);
    save(files.signature, detached.subarray(0, 63));
    assert.throws(() => verifyRecoveryKitRelease(args), /signature did not verify/);
    save(files.signature, detached);
    const other = generateKeyPairSync('ed25519');
    save(files.publicKey, other.publicKey.export({ type: 'spki', format: 'pem' }));
    assert.throws(() => verifyRecoveryKitRelease(args), /trusted Ed25519 key/);
    save(files.publicKey, publicPem);
    assert.equal(verifyRecoveryKitRelease(args).sha256, claim.sha256);
    const inventory = 'crypto-release-inventory.json';
    assert.throws(() => verifyReleaseArtifact({ ...args, file: files.reader, artifact: inventory, maxBytes: 2 ** 24 }),
        /approved release artifact/);
    const packageManifest = Buffer.from(JSON.stringify({ ...claim, artifact: inventory }));
    save(files.manifest, packageManifest);
    save(files.signature, sign(null, packageManifest, privateKey));
    assert.equal(verifyReleaseArtifact({ ...args, file: files.reader, artifact: inventory, maxBytes: 2 ** 24 }).sha256, claim.sha256);
    assert.throws(() => verifyRecoveryKitRelease(args), /approved release artifact/);
    console.log('PASS: signed reader verification rejected unexpected release, reader modification, changed manifest, damaged signature and wrong signer.');
} finally {
    for (const file of created) unlinkSync(file);
    rmdirSync(dir);
}
