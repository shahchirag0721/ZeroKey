// Shared by the focused metadata and Settings tests. All assets stay local.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, realpath } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Worker as NodeWorker } from 'node:worker_threads';
import { createRequire } from 'node:module';

export async function buildWebsiteFixture(rust, settings = false) {
    const root = await realpath(fileURLToPath(new URL('../../', import.meta.url)));
    const runtime = join(root, '..', 'runtime');
    const output = await mkdtemp(join(runtime, 'm02-website-profile-'));
    const sha = data => createHash('sha256').update(data).digest('hex');
    const wasmPin = '749652d5faa0f640927f53a93a4c4a9adb1343ac613f95ab34cb4513c8e134f1';
    const lock = await readFile(join(root, 'package-lock.json'));
    const manifest = JSON.parse(lock);
    // The legacy checkout may contain older installed packages. Resolve the
    // Settings graph and Vite itself from the isolated, lock-matched install.
    const dependencies = settings ? join(runtime, 'm02-settings-deps-' + sha(lock).slice(0, 16)) : root;
    assert.equal(await realpath(dependencies), dependencies);
    if (settings) {
        for (const name of ['package-lock.json', 'package.json']) {
            assert.ok((await readFile(join(dependencies, name))).equals(await readFile(join(root, name))));
        }
    }
    const versions = {};
    for (const name of ['vite', 'esbuild', '@noble/hashes', ...(settings ? ['axios'] : [])]) {
        const key = 'node_modules/' + name;
        const meta = JSON.parse(await readFile(join(dependencies, key, 'package.json')));
        assert.equal(meta.version, manifest.packages[key].version);
        versions[name] = meta.version;
    }

    const resolve = createRequire(join(dependencies, 'package.json')).resolve;
    const vite = resolve('vite');
    const modules = join(dependencies, 'node_modules').replaceAll('\\', '/') + '/';
    assert.ok(vite.replaceAll('\\', '/').startsWith(modules + 'vite/'));
    const { build } = await import(pathToFileURL(vite));
    const loaded = new Set();
    await build({
        resolve: { alias: { '@': join(root, 'src') }, dedupe: ['axios', '@noble/hashes'] },
        plugins: settings ? [{
            name: 'm02-check-settings-dependencies',
            moduleParsed({ id }) {
                const path = id.replaceAll('\\', '/');
                if (!path.includes('/node_modules/')) return;
                assert.ok(path.startsWith(modules), 'Unexpected dependency location');
                for (const name of ['axios', '@noble/hashes']) {
                    if (path.startsWith(modules + name + '/')) loaded.add(name);
                }
            },
        }] : [],
        root: dependencies, configFile: false, envFile: false, publicDir: false, logLevel: 'error',
        worker: { format: 'es' },
        define: { __ZEROKEY_RUST_VAULT_READBACK__: JSON.stringify(rust) },
        build: {
            outDir: output, emptyOutDir: false, modulePreload: false, assetsInlineLimit: 0,
            rollupOptions: {
                input: join(root, settings ? 'scripts/fixtures/m02-settings-entry.mjs' : 'scripts/fixtures/m02-website-entry.mjs'),
                preserveEntrySignatures: 'strict',
                output: { entryFileNames: 'entry.mjs', chunkFileNames: 'assets/[name]-[hash].mjs' },
            },
        },
    });
    if (settings) assert.deepEqual([...loaded].sort(), ['@noble/hashes', 'axios']);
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
    const built = { rust, output, versions, hashes, wasm, worker };
    if (!settings) built.app = await import(pathToFileURL(join(output, 'entry.mjs')));
    return built;
}

// Run Vite separately so the Settings test can release the bundler before
// deriving keys or starting the verification worker.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    assert.deepEqual(process.argv.slice(2), ['--settings']);
    console.log(JSON.stringify(await buildWebsiteFixture(true, true)));
}

export function attachReadbackWorker({ rust, output, wasm, worker }) {
    const browser = Object.assign(new EventTarget(), { location: new URL('https://profile.example.test'), setTimeout, clearTimeout });
    const originals = new Map(['window', 'Worker', 'fetch'].map(name =>
        [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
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
    return {
        threads, browser, phases, stops, get loads() { return loads; },
        async close() {
            try {
                for (const thread of threads) stops.push(thread.terminate());
                await Promise.all(stops);
            } finally {
                for (const [name, descriptor] of originals) {
                    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
                    else delete globalThis[name];
                }
            }
        },
    };
}
