import assert from 'node:assert/strict';
import * as nodeCrypto from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { argon2id } from '@noble/hashes/argon2.js';

// Run with the pinned comparison packages in a scratch prefix. Node 24.7+ adds the built-in comparison.
const prefix = resolve(process.argv[2]);
const local = createRequire(resolve(prefix, 'package.json'));
const parameters = { m: 65536, t: 3, p: 1, length: 32 };
const password = Buffer.from('  ZeroKey synthetic α𐐷 passphrase  ', 'utf8');
const salt = Buffer.from('000102030405060708090a0b0c0d0eff', 'hex');
const ad = Buffer.from('zerokey:root-key-wrap:v1:master', 'utf8');
const rfc = { password: Buffer.alloc(32, 1), salt: Buffer.alloc(16, 2), secret: Buffer.alloc(8, 3),
    ad: Buffer.alloc(12, 4), m: 32, t: 3, p: 4, length: 32 };
const rfcDigest = '0d640df58d78766c08c037a34a8b53c9d01ef0452d75b65eb52520e96b01e659';

const noble = ({ password, salt, m, t, p, length, ad, secret }) => argon2id(password, salt, {
    m, t, p, dkLen: length, version: 19, personalization: ad, key: secret,
});
// Independent libargon2 context results from argon2-cffi for the same synthetic inputs.
const reference = [
    'a5e4d3a7af8999010083dbe643bc011f045c15d3486611e719593fa6250ec8d5',
    '9d56b353c765988840e29a1f95a07669212323c70c5b36ea871f62033912a877',
].map(tag => Buffer.from(tag, 'hex'));
const { default: loadOpenPgp } = await import(pathToFileURL(resolve(prefix, 'node_modules/argon2id/lib/setup.js')));
const loadWasm = file => async imports => WebAssembly.instantiate(
    await readFile(resolve(prefix, 'node_modules/argon2id/dist', file)), imports,
);
const rust = local('@node-rs/argon2');
const addon = local('argon2');
const { argon2id: hashWasm } = local('hash-wasm');
const openPgp = await loadOpenPgp(loadWasm('simd.wasm'), loadWasm('no-simd.wasm'));

const implementations = [
    ['noble', true, noble],
    ['node-crypto', true, ({ password, salt, m, t, p, length, ad, secret }) => nodeCrypto.argon2Sync('argon2id', {
        message: password, nonce: salt, memory: m, passes: t, parallelism: p, tagLength: length, associatedData: ad, secret,
    })],
    ['node-argon2', true, ({ password, salt, m, t, p, length, ad, secret }) => addon.hash(password, {
        type: addon.argon2id, version: 19, raw: true, salt, memoryCost: m, timeCost: t, parallelism: p,
        hashLength: length, associatedData: ad, secret,
    })],
    ['openpgp-wasm', true, ({ password, salt, m, t, p, length, ad, secret }) => openPgp({
        password, salt, memorySize: m, passes: t, parallelism: p, tagLength: length, ad, secret,
    })],
    ['rustcrypto-node-rs', false, ({ password, salt, m, t, p, length, secret }) => rust.hashRawSync(password, {
        algorithm: 2, version: 1, salt, memoryCost: m, timeCost: t, parallelism: p, outputLen: length, secret,
    })],
    ['hash-wasm', false, ({ password, salt, m, t, p, length, secret }) => hashWasm({
        password, salt, memorySize: m, iterations: t, parallelism: p, hashLength: length, outputType: 'binary', secret,
    })],
];

if (process.argv[4]) {
    const { instance } = await WebAssembly.instantiate(await readFile(resolve(process.argv[4])));
    const { memory, scratch, argon2_test } = instance.exports;
    const start = scratch();
    implementations.push(['rustcrypto-wasm', true, ({ password, salt, m, t, p, ad, secret }) => {
        const input = new Uint8Array(memory.buffer, start, 512);
        input.set(password);
        input.set(salt, 128);
        if (ad) input.set(ad, 192);
        if (secret) input.set(secret, 256);
        assert.equal(argon2_test(m, t, p, password.length, salt.length, ad?.length ?? 0, secret?.length ?? 0), 0);
        const output = new Uint8Array(memory.buffer, start + 320, 32);
        const result = Uint8Array.from(output);
        output.fill(0);
        return result;
    }]);
}

console.log(JSON.stringify({ node: process.version, platform: process.platform, ...parameters, version: 19, warmSamples: 3 }));
for (const [provider, supportsAd, derive] of implementations) {
    if (process.argv[3] && process.argv[3] !== provider) continue;
    if (provider === 'node-crypto' && typeof nodeCrypto.argon2Sync !== 'function') continue;
    if (supportsAd) assert.equal(Buffer.from(await derive(rfc)).toString('hex'), rfcDigest, provider + ' RFC 9106 §5.3');
    const results = [];
    for (const withAd of supportsAd ? [false, true] : [false]) {
        const warmMs = [];
        const input = { password, salt, ...parameters, ...(withAd ? { ad } : {}) };
        for (let trial = 0; trial < 4; trial++) {
            const cpu = process.cpuUsage();
            const start = performance.now();
            const actual = Buffer.from(await derive(input));
            const wallMs = Math.round(performance.now() - start);
            const used = process.cpuUsage(cpu);
            assert.deepEqual(actual, Buffer.from(reference[Number(withAd)]), provider + ' output mismatch');
            warmMs.push({ wallMs, cpuMs: Math.round((used.user + used.system) / 1000) });
        }
        results.push({ associatedData: withAd, firstFullCost: warmMs.shift(), warm: warmMs });
    }
    console.log(JSON.stringify({ provider, rfc: supportsAd ? 'pass' : 'associated data unsupported', results }));
}
