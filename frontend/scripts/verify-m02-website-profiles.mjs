// Local, synthetic, single-process launcher. No web server or live application data.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, realpath } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import { basename, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Worker as NodeWorker } from 'node:worker_threads';
import { build } from 'vite';
import fixtures from '../../backend/tests/fixtures/m02-profile-readback.js';
import { matchesVaultProfileReadback } from '../../backend/lib/vaultProfileContract.mjs';

const mode = process.argv[2];
assert.ok(['esm', 'rust'].includes(mode) && process.argv.length === 3);
const rust = mode === 'rust';
const root = await realpath(fileURLToPath(new URL('../', import.meta.url)));
const runtime = join(root, '..', 'runtime');
const output = await mkdtemp(join(runtime, 'm02-website-profile-'));
const sha = data => createHash('sha256').update(data).digest('hex');
const wasmPin = '749652d5faa0f640927f53a93a4c4a9adb1343ac613f95ab34cb4513c8e134f1';
const manifest = JSON.parse(await readFile(join(root, 'package-lock.json')));
const versions = {};
for (const name of ['vite', 'esbuild', '@noble/hashes']) {
    const key = 'node_modules/' + name;
    const meta = JSON.parse(await readFile(join(root, key, 'package.json')));
    assert.equal(meta.version, manifest.packages[key].version);
    versions[name] = meta.version;
}

await build({
    root, configFile: false, envFile: false, publicDir: false, logLevel: 'error',
    worker: { format: 'es' },
    define: { __ZEROKEY_RUST_VAULT_READBACK__: JSON.stringify(rust) },
    build: {
        outDir: output, emptyOutDir: false, modulePreload: false, assetsInlineLimit: 0,
        rollupOptions: {
            input: join(root, 'scripts/fixtures/m02-website-entry.mjs'),
            preserveEntrySignatures: 'strict',
            output: { entryFileNames: 'entry.mjs', chunkFileNames: 'assets/[name]-[hash].mjs' },
        },
    },
});
const assets = await readdir(output, { recursive: true });
const hashes = {};
for (const path of assets.sort()) {
    if (path === 'assets') continue;
    hashes[basename(path)] = sha(await readFile(join(output, path)));
}
function asset(prefix, ext, count = 1) {
    const names = Object.keys(hashes).filter(n => n.startsWith(prefix + '-') && n.endsWith('.' + ext));
    assert.equal(names.length, count, prefix);
    return names[0];
}
const wasm = asset('personal-vault-readback', 'wasm');
const worker = asset('vaultReadbackWorker', 'js');
// Vite 7 emits the worker and WASM on both builds. The rollback entry
// must have no loader, no references, no fetch and no worker activity.
const loader = asset('websiteRustReadback', 'mjs', Number(rust));
assert.equal(hashes[wasm], wasmPin);
if (rust) {
    const source = await readFile(join(output, 'assets', loader), 'utf8');
    assert.ok(source.includes(wasm) && source.includes(worker));
} else {
    assert.doesNotMatch(await readFile(join(output, 'entry.mjs'), 'utf8'), /personal-vault-readback|websiteRustReadback|vaultReadbackWorker/);
}
const app = await import(pathToFileURL(join(output, 'entry.mjs')));
const hook = registerHooks({ resolve(specifier, context, next) {
    return next(specifier.startsWith('@/') ? new URL('../src/' + specifier.slice(2) + '.ts', import.meta.url).href : specifier, context);
} });
const { prepareVaultBootstrap, verifyOriginalRecoveryKey } = await import('../src/lib/vaultCrypto.ts');
const { generateAccountKey } = await import('../src/lib/accountKey.ts');
hook.deregister();

// Exercise real application-generated encrypted roots. The compiled readback
// worker receives metadata only. Argon2 and root authentication stay on the host.
const phrase = '  synthetic e\u0301 \u9375 \u{1f511}\u3000';
const recovery = 'ABCDEF-GHJKLM-NPQRST-UVWXYZ';
const accountKey = generateAccountKey();
const prepared = await prepareVaultBootstrap(phrase, recovery, accountKey,
    { memoryKib: 1025, iterations: 1, parallelism: 1 });
const fresh = prepared.kdfMaterial;
assert.ok(await verifyOriginalRecoveryKey(phrase, recovery, fresh, accountKey));
for (const other of [phrase.normalize('NFC'), phrase.trim()]) {
    assert.notEqual(phrase, other);
    await assert.rejects(verifyOriginalRecoveryKey(other, recovery, fresh, accountKey), { name: 'OperationError' });
}

const browser = Object.assign(new EventTarget(), { location: new URL('https://profile.example.test'), setTimeout, clearTimeout });
const globals = { window: globalThis.window, Worker: globalThis.Worker, fetch: globalThis.fetch };
const threads = new Set();
const stops = [];
const phases = [];
let loads = 0;
const bootstrap = new URL('data:text/javascript,' + encodeURIComponent(`
    import { parentPort, workerData } from 'node:worker_threads';
    globalThis.WorkerGlobalScope = class {};
    globalThis.self = new WorkerGlobalScope();
    await import(workerData);
    parentPort.on('message', data => self.onmessage({ data }));
`));
globalThis.window = browser;
globalThis.fetch = async (url, options) => {
    assert.ok(rust);
    assert.equal(url.href, new URL('/assets/' + wasm, browser.location).href);
    assert.equal(options.credentials, 'same-origin');
    assert.equal(options.redirect, 'error');
    loads++;
    return new Response(await readFile(join(output, 'assets', wasm)), { headers: { 'Content-Type': 'application/wasm' } });
};
globalThis.Worker = class {
    constructor(url, options) {
        assert.ok(rust && url.pathname.endsWith('/assets/' + worker));
        assert.equal(options.type, 'module');
        this.thread = new NodeWorker(bootstrap, { workerData: pathToFileURL(join(output, 'assets', worker)).href });
        threads.add(this.thread);
    }
    addEventListener(name, listener) { this.thread.on(name, listener); }
    removeEventListener(name, listener) { this.thread.off(name, listener); }
    postMessage(data, transfer) {
        if (data.request.kind === 'check') phases.push(data.request.phase);
        this.thread.postMessage(data, transfer);
    }
    terminate() {
        if (threads.delete(this.thread)) stops.push(this.thread.terminate());
    }
};

let accepted = 0;
let rejected = 0;
let cancellations = 0;
const failure = 'Synthetic metadata rejected';
const { legacy, mixed, current } = fixtures.profiles();
const call = (action, controller = new AbortController()) =>
    app.withWebsiteVaultReadback(controller.signal, async (selected, signal) => {
        assert.equal(Boolean(selected), rust);
        return action((expected, candidate, policy, verifyRoot) => app.verifyVaultProfileReadback({
            expected, candidate, policy, verifyRoot, rejectionMessage: failure,
            assertCurrent() { signal.throwIfAborted(); },
        }, selected));
    });
try {
    await call(async verify => {
        // Historical profiles are metadata-only. Use independent expected outcomes
        // as well as the JS contract. Rejected frames cannot dispatch a root check.
        const omitted = { ...legacy };
        delete omitted.rootGeneration;
        // Matching values must still satisfy the format contract.
        const future = { ...mixed, recoveryWrapProfile: { ...mixed.recoveryWrapProfile, version: 77 } };
        const wrongGeneration = { ...mixed, recoveryWrapProfile: { ...mixed.recoveryWrapProfile, generation: 1 } };
        const cases = [
            [legacy, legacy, 'exact', true],
            [legacy, omitted, 'recovery', true],
            [legacy, omitted, 'exact', false],
            [mixed, mixed, 'exact', true],
            [current, current, 'exact', true],
            [mixed, { ...mixed, recoveryWrapNonce: legacy.masterWrapNonce }, 'exact', false],
            [mixed, future, 'recovery', false],
            [mixed, wrongGeneration, 'exact', false],
            [future, future, 'recovery', false],
            [wrongGeneration, wrongGeneration, 'exact', false],
            [mixed, { ...mixed, kdfSalt: mixed.kdfSalt + '\u00a0' }, 'exact', false],
            [current, { ...current, masterWrapNonce: current.masterWrapNonce.slice(1) + '\ud800' }, 'exact', false],
            [current, { ...current, rootGeneration: undefined }, 'recovery', false],
        ];
        for (const [expected, candidate, policy, valid] of cases) {
            assert.equal(matchesVaultProfileReadback(expected, candidate, { legacyGeneration: policy === 'recovery' }), valid);
            let checks = 0;
            const p = verify(expected, structuredClone(candidate), policy, async () => { checks++; return true; });
            if (valid) {
                assert.deepEqual(await p, candidate);
                accepted++;
            } else {
                await assert.rejects(p, error => error.message === failure ||
                    (rust && error.message === 'Invalid readback text encoding'));
                rejected++;
            }
            assert.equal(checks, Number(valid));
        }
        let getters = 0;
        const invalid = structuredClone(current);
        Object.defineProperty(invalid.masterWrapProfile, 'salt', { get() { getters++; return 'invalid'; } });
        let dispatches = 0;
        await assert.rejects(verify(current, invalid, 'exact', async () => { dispatches++; return true; }),
            { message: rust ? 'Invalid vault readback field' : failure });
        assert.equal(getters, 0);
        assert.equal(dispatches, 0);
        rejected++;

        // Once authenticated, a concurrent update to the caller-owned object
        // must not change what the app is about to cache.
        const response = structuredClone(fresh);
        response.unrelatedMetadata = 'retained-on-source';
        let supplied;
        const checked = await verify(fresh, response, 'exact', async value => {
            supplied = value;
            const valid = await prepared.verifyCommittedRoot(value);
            assert.ok(valid);
            response.keyVersion++;
            response.masterWrapProfile.generation++;
            response.recoveryWrapProfile.salt = 'changed-after-check';
            return valid;
        });
        assert.notEqual(checked, response);
        assert.equal(checked, supplied);
        assert.deepEqual(checked, fresh);
        assert.ok([checked, checked.masterWrapProfile, checked.recoveryWrapProfile].every(Object.isFrozen));
        assert.equal(response.unrelatedMetadata, 'retained-on-source');
        let rejectedAtRoot = false;
        await assert.rejects(verify(fresh, structuredClone(fresh), 'exact', async () => {
            rejectedAtRoot = true;
            return false;
        }), new RegExp(failure));
        assert.ok(rejectedAtRoot);
    });
    for (const event of rust ? ['abort', 'zerokey:vault-locked', 'pagehide', 'session'] : ['abort']) {
        const controller = new AbortController();
        let authenticated = false;
        await assert.rejects(call(verify => verify(fresh, structuredClone(fresh), 'exact', async value => {
            authenticated = await prepared.verifyCommittedRoot(value);
            if (event === 'abort') controller.abort();
            else if (event === 'session') app.invalidateAuthSessionChecks();
            else browser.dispatchEvent(new Event(event));
            return authenticated;
        }), controller), error => error.name === 'AbortError' || /inactive operation|worker stopped/.test(error.message));
        assert.ok(authenticated);
        cancellations++;
    }
    assert.equal(threads.size, 0);
    assert.equal(stops.length, rust ? 1 + cancellations : 0);
    assert.equal(loads, stops.length);
    if (rust) assert.ok([0, 1, 2].every(phase => phases.includes(phase)));
    else assert.deepEqual(phases, []);
} finally {
    for (const thread of threads) stops.push(thread.terminate());
    await Promise.all(stops);
    Object.assign(globalThis, globals);
}
console.log(JSON.stringify({ mode, stage: basename(output), versions, hashes, metadataAccepted: accepted,
    metadataRejected: rejected, unicodeVariantsRejected: 2, authenticatedSnapshot: true, falseRootRejected: true,
    cancellations, workersStopped: stops.length, transport: 'local response and Node worker', browser: false }));
