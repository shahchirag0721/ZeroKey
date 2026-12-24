// Synthetic, offline interoperability only. Each direction runs in a separate
// process so that the app cannot reuse the other provider's cached module.
import assert from 'node:assert/strict';
import { createCipheriv, createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync, readdirSync, realpathSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { join, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { verifyVaultProfileReadback } from '../src/lib/vaultProfileReadback.ts';
import { loadRustRecoveryReadback } from '../src/lib/crypto/rustRecoveryReadback.ts';

const [, , reader, stage] = process.argv;
assert.ok(['checkout', 'candidate'].includes(reader) && stage && process.argv.length === 4,
    'Expected checkout|candidate and the isolated Noble 2.4.0 stage directory');
const digest = input => createHash('sha256').update(input).digest('hex');
const hashFile = path => digest(readFileSync(path));
const stageRoot = realpathSync(stage);
assert.equal(hashFile(join(stageRoot, 'crypto-release-inventory.json')),
    '712b78ccff52e29b6b93604cbc93c26c2a7d80acc05eab7fe9268d6c647383a9');

function pinned(directory, version, lock, tree) {
    const file = join(directory, 'package-lock.json');
    assert.equal(hashFile(file), lock);
    const key = 'node_modules/@noble/hashes';
    assert.equal(JSON.parse(readFileSync(file)).packages[key].version, version);
    const lib = join(directory, key);
    assert.equal(realpathSync(lib), lib);
    const files = readdirSync(lib, { recursive: true })
        .filter(name => name.endsWith('.js') || name.endsWith('package.json')).sort();
    assert.equal(files.length, 20);
    assert.equal(digest(files.map(name => {
        const path = join(lib, name);
        assert.equal(realpathSync(path), path);
        return name.split(sep).join('/') + ' ' + hashFile(path);
    }).join('\n')), tree);
    return { version, url: pathToFileURL(join(lib, 'argon2.js')).href };
}
const libraries = {
    checkout: pinned(realpathSync(new URL('../', import.meta.url)), '2.0.1',
        'e4eb345e820f5a1871121d3332a51834aae8e81a52df78117e9c9f593fd3d567',
        'cadf65bffb55985fc1852d9bb70a8af469e9a887ea24d4b14d6cec0d76ec3e67'),
    candidate: pinned(join(stageRoot, 'frontend'), '2.4.0',
        'dc25200c9d85c42bbea36e83886f6b952e9463e29d165927526f13614f9d3d45',
        '88582b7f84a530e8cdaf21b7f7b19115a214b39b1408670a02b6800a0d4cc44b'),
};
const writer = libraries[reader === 'checkout' ? 'candidate' : 'checkout'];
const { argon2idAsync } = await import(writer.url);
let resolved = 0;
const hook = registerHooks({ resolve(specifier, context, next) {
    if (specifier === '@noble/hashes/argon2.js') {
        assert.ok(context.parentURL.endsWith('/nobleArgon2.ts'));
        resolved++;
        return next(libraries[reader].url, context);
    }
    return next(specifier.startsWith('@/') ? new URL('../src/' + specifier.slice(2) + '.ts', import.meta.url).href : specifier, context);
} });
const client = await import('../src/lib/vaultCrypto.ts');
hook.deregister();
assert.equal(resolved, 1);

const passphrase = '  archived e\u0301 \u9375 \u{1f511}\u3000';
const recovery = 'synthetic-e\u0301-\u9375-\u{1f511}';
const salt = randomBytes(13);
const unpadded = value => value.toString('base64').replace(/=+$/, '');
const root = randomBytes(32);
// Reduced, non-aligned costs are confined to this disposable archive.
async function wrap(secret, length) {
    const key = await argon2idAsync(secret, salt, { m: 1025, t: 1, p: 2, dkLen: 32 });
    try {
        const nonce = randomBytes(length);
        const cipher = createCipheriv('aes-256-gcm', key, nonce);
        const sealed = Buffer.concat([cipher.update(root), cipher.final(), cipher.getAuthTag()]);
        return { nonce: unpadded(nonce), sealed: sealed.toString('base64') };
    } finally {
        key.fill(0);
    }
}
async function checkRoot(record) {
    const opened = await client.unwrapVaultKeyBytesWithMaster(passphrase, record);
    try {
        assert.ok(timingSafeEqual(opened, root));
    } finally {
        opened.fill(0);
    }
    assert.ok(await client.verifyOriginalRecoveryKey(passphrase, recovery, record));
}
try {
    const master = await wrap(passphrase, 16);
    const backup = await wrap(recovery, 32);
    const original = {
        kdfAlgorithm: 'argon2id', kdfSalt: unpadded(salt), keyVersion: 1, rootGeneration: 1,
        argon2MemoryKib: 1025, argon2Iterations: 1, argon2Parallelism: 2,
        vaultKeyWrappedByMaster: master.sealed, masterWrapNonce: master.nonce,
        vaultKeyWrappedByRecovery: backup.sealed, recoveryWrapNonce: backup.nonce,
    };
    const archive = structuredClone(original);
    await checkRoot(original);
    const { payload, verifyCommittedRoot } = await client.prepareKdfProfileUpgrade(passphrase, original,
        { memoryKib: 2049, iterations: 2, parallelism: 2 });
    const upgraded = {
        ...original, keyVersion: 2,
        vaultKeyWrappedByMaster: payload.newVaultKeyWrappedByMaster, masterWrapNonce: payload.newMasterWrapNonce,
        masterWrapProfile: payload.masterWrapProfile, recoveryWrapProfile: payload.recoveryWrapProfile,
        argon2MemoryKib: payload.argon2MemoryKib, argon2Iterations: payload.argon2Iterations,
        argon2Parallelism: payload.argon2Parallelism,
    };
    assert.equal(upgraded.masterWrapProfile.version, 1);
    assert.equal(upgraded.recoveryWrapProfile.version, 0);
    await checkRoot(upgraded);
    const bytes = readFileSync(new URL('../src/lib/crypto/vendor/personal-vault-readback.wasm', import.meta.url));
    const rust = await loadRustRecoveryReadback(Uint8Array.from(bytes),
        '749652d5faa0f640927f53a93a4c4a9adb1343ac613f95ab34cb4513c8e134f1');
    const ticket = { account: 'synthetic-profile', epoch: 1, operation: 1 };
    for (const selected of [undefined, rust.forOperation(ticket, () => ticket)]) {
        const result = await verifyVaultProfileReadback({
            expected: upgraded, candidate: structuredClone(upgraded), policy: 'exact',
            verifyRoot: verifyCommittedRoot, assertCurrent() {}, rejectionMessage: 'Synthetic upgrade rejected',
        }, selected);
        assert.deepEqual(result, upgraded);
        assert.ok([result, result.masterWrapProfile, result.recoveryWrapProfile].every(Object.isFrozen));
    }
    const damaged = Buffer.from(backup.sealed, 'base64');
    damaged[damaged.length - 1] ^= 1;
    for (const [phrase, key, profile] of [
        [passphrase.normalize('NFC'), recovery, original], [passphrase.trim(), recovery, upgraded],
        [passphrase, recovery.normalize('NFC'), upgraded],
        [passphrase, recovery, { ...upgraded, vaultKeyWrappedByRecovery: damaged.toString('base64') }],
    ]) {
        await assert.rejects(client.verifyOriginalRecoveryKey(phrase, key, profile), { name: 'OperationError' });
    }
    assert.deepEqual(original, archive);
    console.log(JSON.stringify({ writer: writer.version, reader: libraries[reader].version, originalAndUpgradeOpened: true,
        mixedReadback: ['esm', 'rust'], unicodeVariantsRejected: 3, damagedTagRejected: true, originalPreserved: true }));
} finally {
    root.fill(0);
}
