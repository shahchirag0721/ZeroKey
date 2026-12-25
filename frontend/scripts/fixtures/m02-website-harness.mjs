// Shared by the profile, Settings and Login recovery tests. All assets stay local.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, realpath } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Worker as NodeWorker } from 'node:worker_threads';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

// Vite builds each worker as a separate Rollup graph. A main-entry plugin
// cannot attest to a worker's dependencies, even when the build uses dedupe.
export function clientDependencyGraphs(root, dependencies, client) {
    const slash = path => path.replaceAll('\\', '/');
    const modules = slash(join(dependencies, 'node_modules')) + '/';
    const main = 'scripts/fixtures/m02-' + client + '-entry.mjs';
    const expected = {
        [main]: ['@noble/hashes', 'axios'],
        'src/workers/argon2Worker.ts': ['@noble/hashes'],
        'src/workers/vaultReadbackWorker.ts': [],
    };
    const graphs = new Map();
    function plugin(worker) {
        const names = new Set();
        return {
            name: 'm02-check-client-dependencies',
            moduleParsed({ id, isEntry }) {
                const path = slash(id).split('?', 1)[0];
                if (isEntry) {
                    const entry = Object.keys(expected).find(key => path === slash(join(root, key)));
                    assert.ok(entry && worker === (entry !== main), 'Unexpected client entry');
                    assert.ok(!graphs.has(entry), 'Duplicate client entry');
                    graphs.set(entry, names);
                }
                if (!/\/node_modules\//i.test(path)) return;
                const name = expected[main].find(key => path.startsWith(modules + key + '/'));
                assert.ok(name && !/\/(?:node_modules|\.\.)\//i.test(path.slice(modules.length)),
                    'Unexpected dependency location');
                names.add(name);
            },
        };
    }
    return {
        plugins: [plugin(false)],
        workerPlugins: () => [plugin(true)],
        receipt() {
            const result = {};
            for (const [entry, required] of Object.entries(expected)) {
                assert.ok(graphs.has(entry), 'Missing graph for ' + entry);
                result[entry] = [...graphs.get(entry)].sort();
                assert.deepEqual(result[entry], required, 'Unexpected dependencies for ' + entry);
            }
            return result;
        },
    };
}

export async function buildWebsiteFixture(rust, client) {
    assert.ok(client === undefined || client === 'settings' || client === 'recovery');
    const root = await realpath(fileURLToPath(new URL('../../', import.meta.url)));
    const runtime = join(root, '..', 'runtime');
    const output = await mkdtemp(join(runtime, 'm02-website-profile-'));
    const sha = data => createHash('sha256').update(data).digest('hex');
    const wasmPin = '749652d5faa0f640927f53a93a4c4a9adb1343ac613f95ab34cb4513c8e134f1';
    const lock = await readFile(join(root, 'package-lock.json'));
    const manifest = JSON.parse(lock);
    // The legacy checkout may contain older installed packages. Resolve the
    // client graph and Vite itself from the isolated, lock-matched install.
    const dependencies = client ? join(runtime, 'm02-settings-deps-' + sha(lock).slice(0, 16)) : root;
    assert.equal(await realpath(dependencies), dependencies);
    if (client) {
        for (const name of ['package-lock.json', 'package.json']) {
            assert.ok((await readFile(join(dependencies, name))).equals(await readFile(join(root, name))));
        }
    }
    const versions = {};
    for (const name of ['vite', 'esbuild', '@noble/hashes', ...(client ? ['axios'] : [])]) {
        const key = 'node_modules/' + name;
        const directory = join(dependencies, key);
        assert.equal(await realpath(directory), directory, 'Package resolved outside the selected install');
        const meta = JSON.parse(await readFile(join(directory, 'package.json')));
        assert.equal(meta.name, name);
        assert.equal(meta.version, manifest.packages[key].version);
        versions[name] = meta.version;
    }

    const resolve = createRequire(join(dependencies, 'package.json')).resolve;
    const vite = resolve('vite');
    const modules = join(dependencies, 'node_modules').replaceAll('\\', '/') + '/';
    assert.ok(vite.replaceAll('\\', '/').startsWith(modules + 'vite/'));
    const { build } = await import(pathToFileURL(vite));
    const graphs = client && clientDependencyGraphs(root, dependencies, client);
    await build({
        resolve: { alias: { '@': join(root, 'src') }, dedupe: ['axios', '@noble/hashes'] },
        plugins: graphs?.plugins ?? [],
        root: dependencies, configFile: false, envFile: false, publicDir: false, logLevel: 'error',
        worker: { format: 'es', plugins: graphs?.workerPlugins },
        define: { __ZEROKEY_RUST_VAULT_READBACK__: JSON.stringify(rust) },
        build: {
            outDir: output, emptyOutDir: false, modulePreload: false, assetsInlineLimit: 0,
            rollupOptions: {
                input: join(root, client ? 'scripts/fixtures/m02-' + client + '-entry.mjs' : 'scripts/fixtures/m02-website-entry.mjs'),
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
    const built = { rust, output, versions, hashes, wasm, worker };
    if (client) built.dependencyGraphs = graphs.receipt();
    else built.app = await import(pathToFileURL(join(output, 'entry.mjs')));
    return built;
}

// Each child starts with no application configuration and exits before any
// key derivation or readback worker starts in the parent.
export async function buildClientFixture(client) {
    assert.ok(['settings', 'recovery'].includes(client));
    const builder = fileURLToPath(import.meta.url);
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) =>
        /^(?:PATH|SYSTEMROOT|WINDIR|TEMP|TMP|TMPDIR|HOME|USERPROFILE|LOCALAPPDATA|APPDATA|SYSTEMDRIVE|COMSPEC|PATHEXT)$/i.test(name)));
    const built = JSON.parse(execFileSync(process.execPath, ['--max-old-space-size=192', builder, '--' + client], {
        encoding: 'utf8', env: { ...env, GOMAXPROCS: '1' }, timeout: 60000, windowsHide: true,
    }));
    const { output } = built;
    const app = await import(pathToFileURL(join(output, 'entry.mjs')));
    return { built, app };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    assert.ok(process.argv.length === 3 && ['--settings', '--recovery'].includes(process.argv[2]));
    console.log(JSON.stringify(await buildWebsiteFixture(true, process.argv[2].slice(2))));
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
