import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { channel } from 'node:diagnostics_channel';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { cpus } from 'node:os';
import memory from '../../scripts/qualification-memory.cjs';
const { availableMemoryBytes, totalMemoryBytes } = memory;
import { monitorEventLoopDelay } from 'node:perf_hooks';
import path from 'node:path';
import { createRequire, isBuiltin, registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { createBrowserMemoryReader } from './browser-memory-sampler.mjs';
import { verifyGeneratedClient } from '../../scripts/m02-aligned-package.mjs';
import { startChromium } from '../../scripts/chromium-fixture.mjs';
import qualification from './browser-qualification-contract.cjs';

const { QualificationBlocked, browserMinimumMiB, unlockMinimumMiB, childOptions, selectWorkload,
    checkBrowserCapability, chromiumSandboxUnavailable, verifyWorkloadEvidence } = qualification;

const root = fileURLToPath(new URL('../..', import.meta.url));
const fixtureScratch = process.cwd();
const postgres = new URL(process.env.DATABASE_URL);
assert.ok(process.env.NODE_ENV === 'test' && process.env.PGDATABASE === 'kdf_profile_fixture');
assert.equal(postgres.hostname, '127.0.0.1');
assert.equal(postgres.username, 'zk_fixture');
assert.equal(postgres.pathname, '/kdf_profile_fixture');
assert.equal(postgres.port, process.env.PGPORT);
const chromium = process.env.ZEROKEY_TEST_CHROMIUM || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
let stage = 'fixture attestation';
let browser, browserVersion, playwrightBrowser, connector, vite, backend, runtimePrisma;
let memoryTimer, memoryStopped, playwrightClose;
const recoveryResponses = new Map();
const recoveryDurations = [];
const logoutResponses = [];
const recoveryProfiles = [];
const signupProfiles = [];
const upgradeProfiles = [];
const { values, tokens } = parseArgs({ options: { ...childOptions, 'aligned-tools': { type: 'string' } }, tokens: true });
assert.ok(tokens.filter(token => token.name === 'aligned-tools').length <= 1, 'Specify one aligned tool directory.');
const workload = selectWorkload(values, { child: true });
const { name: workloadName } = workload;
const comparePerformance = workloadName === 'browser-performance';
const sustainedSeconds = workloadName === 'auth-http-sustained' ? workload.seconds : 0;
const browserSoakSeconds = workloadName === 'browser-memory-soak' ? workload.seconds : 0;
const httpLoad = workloadName === 'auth-http-load' || sustainedSeconds > 0;
const releaseSmoke = workloadName === 'release-smoke';
const combinedBrowser = workload.browser === true;
const releaseDist = process.env.ZEROKEY_FIXTURE_RELEASE_DIST;
const releaseStage = process.env.ZEROKEY_FIXTURE_RELEASE_STAGE;
const runtimeRelease = releaseStage || process.env.ZEROKEY_FIXTURE_PREVIOUS_RELEASE;
const requireRuntime = runtimeRelease
    ? createRequire(path.join(runtimeRelease, 'backend', 'server.js'))
    : createRequire(new URL('../server.js', import.meta.url));
const playwrightModule = process.env.ZEROKEY_FIXTURE_PLAYWRIGHT_MODULE;
const browserEngine = process.env.ZEROKEY_FIXTURE_PLAYWRIGHT_ENGINE || 'chromium';
const qualifyRecoveryKit = workloadName === 'browser-recovery-kit';
const qualifyBrowserWasm = process.env.ZEROKEY_FIXTURE_BROWSER_WASM === 'true';
const qualifyVaultRestore = !releaseDist || process.env.ZEROKEY_FIXTURE_VAULT_RESTORE === 'true';
const expectedReadback = process.env.ZEROKEY_EXPECT_WEBSITE_READBACK;
assert.ok(expectedReadback === undefined || (releaseStage && releaseDist && ['rust', 'esm'].includes(expectedReadback)),
    'Readback qualification requires a compiled website and an explicit rust or esm selection.');
const releaseInventorySha256 = releaseStage
    ? createHash('sha256').update(readFileSync(path.join(releaseStage, 'crypto-release-inventory.json'))).digest('hex')
    : undefined;
// The disposable smoke fixture may borrow a preview server from an independently
// pinned build tree. It must never borrow application code or a generated client.
function alignedPreview(home) {
    assert.ok(releaseSmoke && releaseStage && releaseDist && !playwrightModule &&
        !process.env.ZEROKEY_FIXTURE_PREVIOUS_RELEASE, 'Aligned tools require an isolated release smoke.');
    const runtime = path.join(root, 'runtime');
    const canonical = file => {
        assert.equal(realpathSync(file), file, 'Use a canonical fixture path without redirects.');
        return file;
    };
    const digest = file => createHash('sha256').update(readFileSync(canonical(file))).digest('hex');
    canonical(runtime);
    for (const [directory, pattern] of [
        [home, /^m02-aligned-[a-zA-Z0-9]+$/],
        [releaseStage, /^m02-local-stage-[a-zA-Z0-9-]+$/],
    ]) {
        assert.ok(path.isAbsolute(directory));
        assert.equal(path.dirname(canonical(directory)), runtime);
        assert.match(path.basename(directory), pattern);
    }
    assert.ok(canonical(fixtureScratch).startsWith(runtime + path.sep));
    assert.equal(canonical(process.env.ZEROKEY_PROFILE_PG_DATA), path.join(fixtureScratch, 'postgres'));
    assert.equal(postgres.protocol, 'postgresql:');
    assert.ok(!postgres.search && !postgres.hash && postgres.port && postgres.password);
    assert.equal(process.env.PGHOST, '127.0.0.1');
    for (const key of ['ORG_INTEGRATION_QUEUE_WORKER_ENABLED', 'ORG_ROTATION_WORKER_ENABLED',
        'ORG_ROTATION_IN_PROCESS_WORKER_ENABLED']) assert.equal(process.env[key], 'false');

    const rollback = expectedReadback === 'esm';
    assert.ok(rollback || expectedReadback === 'rust', 'Specify the staged readback selection.');
    assert.equal(canonical(releaseDist), path.join(releaseStage, rollback ? 'rollback-dist' : 'frontend/dist'));
    assert.deepEqual(readdirSync(path.join(releaseStage, 'frontend')), ['dist']);

    const { graphs } = JSON.parse(readFileSync(path.join(root,
        'docs/security/zerokey-v2-milestone-02/ALIGNED_RESULTS.json')));
    const frontend = path.join(home, 'frontend');
    const api = path.join(releaseStage, 'backend');
    for (const [dir, graph] of [[frontend, 'frontend'], [api, 'runtime-backend']]) {
        assert.equal(digest(path.join(dir, 'package.json')), graphs[graph].manifestSHA256);
        const lock = path.join(dir, 'package-lock.json');
        assert.equal(digest(lock), graphs[graph].lockSHA256);
        const { packages } = JSON.parse(readFileSync(lock));
        const installed = JSON.parse(readFileSync(canonical(path.join(dir, 'node_modules/.package-lock.json')))).packages;
        for (const [entry, info] of Object.entries(installed)) {
            assert.ok(Object.hasOwn(packages, entry) && entry.startsWith('node_modules/'));
            assert.equal(info.version, packages[entry].version);
            assert.equal(info.integrity, packages[entry].integrity);
            const file = canonical(path.join(dir, entry, 'package.json'));
            assert.equal(JSON.parse(readFileSync(file)).version, info.version);
        }
        for (const [entry, info] of Object.entries(packages)) {
            if (entry && !info.optional) assert.ok(Object.hasOwn(installed, entry), 'Required dependency missing.');
        }
    }
    for (const file of ['vite.config.ts', 'publicBuildEnv.ts', 'scripts/retain-release-assets.cjs', 'vercel.json']) {
        assert.equal(digest(path.join(frontend, file)), digest(path.join(root, 'frontend', file)));
    }
    for (const name of ['prisma', 'effect', 'mysql2', '@prisma/studio-core', 'vite']) {
        assert.ok(!existsSync(path.join(api, 'node_modules', name)), 'Build-only package found in API.');
    }
    const generated = 'prisma/generated-postgresql-client';
    verifyGeneratedClient(root, path.join(home, 'backend'), api);
    assert.equal(JSON.parse(readFileSync(path.join(api, generated, 'package.json'))).version,
        JSON.parse(readFileSync(path.join(api, 'node_modules/@prisma/client/package.json'))).version);

    // Disallow Node's ancestor-directory fallback for the runtime, including
    // transitive requires. The preview server has its own module resolution.
    const stageUrl = pathToFileURL(releaseStage + path.sep).href;
    registerHooks({ resolve(specifier, context, next) {
        const result = next(specifier, context);
        if (context.parentURL?.startsWith(stageUrl) && !isBuiltin(result.url)) {
            assert.ok(result.url.startsWith(stageUrl), 'Module resolved outside the staged runtime.');
        }
        return result;
    } });
    return frontend;
}

const previewRoot = values['aligned-tools'] === undefined ? null : alignedPreview(values['aligned-tools']);
const fixtureRequire = previewRoot ? requireRuntime : createRequire(new URL('../server.js', import.meta.url));
const { PrismaPg } = fixtureRequire('@prisma/adapter-pg');
const { PrismaClient } = fixtureRequire('./prisma/generated-postgresql-client');
const { postgresqlConnectionOptions } = fixtureRequire('./prisma/databaseUrl');
const prisma = new PrismaClient({ adapter: new PrismaPg(postgresqlConnectionOptions(postgres.toString())) });
const { assertAccountIdentityRegistryReady, initializeAccountIdentityRegistry } = fixtureRequire('./lib/accountIdentityRegistry');
const { generateTotpCode } = fixtureRequire('./lib/twoFactor');

const cspPath = '/__readback_csp_check';
const cspPolicy = expectedReadback
    ? JSON.parse(readFileSync(path.join(root, 'frontend/vercel.json'), 'utf8')).headers
        .flatMap(rule => rule.headers).find(header => header.key === 'Content-Security-Policy').value
    : null;

function readbackCspFixture() {
    assert.match(cspPolicy, /(?:^|; )script-src 'self';/);
    assert.doesNotMatch(cspPolicy, /wasm-unsafe-eval|unsafe-eval/);
    return {
        name: 'zerokey-readback-qualification-csp',
        configurePreviewServer(server) {
            server.middlewares.use((req, res, next) => {
                if (req.url === cspPath) {
                    res.setHeader('Content-Security-Policy', cspPolicy);
                    res.setHeader('Content-Type', 'text/html; charset=utf-8');
                    return res.end(`<!doctype html><title>Readback CSP qualification</title><script src="${cspPath}.js" defer></script><body></body>`);
                }
                if (req.url === cspPath + '.js') {
                    res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
                    return res.end(`WebAssembly.compile(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])).then(
                        () => { document.body.dataset.wasmPolicy = 'allowed'; },
                        error => { document.body.dataset.wasmPolicy = error.name === 'CompileError' ? 'blocked' : 'error'; });`);
                }
                const document = req.headers['sec-fetch-dest'] === 'document' || req.headers.accept?.includes('text/html');
                if (document && !req.url.startsWith('/api/') && !req.url.startsWith('/assets/')) {
                    res.setHeader('Content-Security-Policy', cspPolicy);
                }
                next();
            });
        },
    };
}
const workflows = { enroll: [], signupToLock: [], unlock: [], login: [], kit: [], upgrade: [], lock: [], logout: [] };
const noteText = 'Synthetic text for authenticated decryption';
let measureWorkflow = (_name, operation) => operation();
let performanceKit;
let activeRecoveryProfile;
let activeRestoreProbe;
channel('zerokey.recovery.timing').subscribe(({ phase, milliseconds }) => {
    activeRecoveryProfile?.databaseAndProof.push({ phase, milliseconds: Math.round(milliseconds) });
});
channel('zerokey.secret-hash.timing').subscribe(({ operation, queueMs, computeMs, executionMs }) => {
    activeRecoveryProfile?.workers.push({
        operation, queueMs: Math.round(queueMs), computeMs: Math.round(computeMs), executionMs: Math.round(executionMs),
    });
});

if (comparePerformance) {
    const { Pool } = createRequire(requireRuntime.resolve('@prisma/adapter-pg'))('pg');
    const connectPool = Pool.prototype.connect;
    Pool.prototype.connect = function(callback) {
        const profile = activeRecoveryProfile;
        if (!profile) return connectPool.apply(this, arguments);
        const start = performance.now();
        const queued = this.waitingCount;
        const record = () => profile.poolCheckout.push({ milliseconds: Math.round(performance.now() - start), queued });
        if (typeof callback === 'function') {
            return connectPool.call(this, (...args) => { record(); callback(...args); });
        }
        return connectPool.call(this).finally(record);
    };
}

async function configureRuntimeRole() {
    const password = randomBytes(32).toString('hex');
    await prisma.$transaction(async tx => {
        await tx.$queryRaw`SELECT set_config('zerokey.fixture_runtime_password', ${password}, TRUE)`;
        await tx.$executeRaw`DO $fixture$
            BEGIN
                EXECUTE format('CREATE ROLE zk_browser_runtime LOGIN PASSWORD %L',
                    current_setting('zerokey.fixture_runtime_password'));
            END
        $fixture$`;
        await tx.$executeRaw`GRANT USAGE ON SCHEMA public TO zk_browser_runtime`;
        await tx.$executeRaw`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO zk_browser_runtime`;
        await tx.$executeRaw`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO zk_browser_runtime`;
        await tx.$executeRaw`REVOKE INSERT, UPDATE, DELETE ON public."AccountIdentityRegistry" FROM zk_browser_runtime`;
        await tx.$executeRaw`REVOKE UPDATE, DELETE ON public."AccountIdentityClaim" FROM zk_browser_runtime`;
    });
    const runtimeUrl = new URL(postgres);
    runtimeUrl.username = 'zk_browser_runtime';
    runtimeUrl.password = password;
    process.env.DATABASE_URL = runtimeUrl.toString();
    runtimePrisma = requireRuntime('./prisma/client');
    const [runtime] = await runtimePrisma.$queryRaw`SELECT current_database() AS db, current_user AS role,
        session_user AS "loginRole", inet_server_port() AS port`;
    assert.deepEqual(runtime, {
        db: 'kdf_profile_fixture', role: 'zk_browser_runtime', loginRole: 'zk_browser_runtime', port: Number(postgres.port),
    });
    await assertAccountIdentityRegistryReady(runtimePrisma, { runtimeRole: true });
}

async function waitFor(check, limit = 45_000) {
    const end = Date.now() + limit;
    while (Date.now() < end) {
        if (memoryStopped) throw new Error('Browser fixture stopped at the RAM floor.');
        const result = await check();
        if (result) return result;
        await delay(175);
    }
    throw new Error('fixture timed out');
}

function requireBrowserMemory() {
    if (!combinedBrowser) return true;
    const availableMiB = Math.floor(availableMemoryBytes() / 1048576);
    if (availableMiB >= browserMinimumMiB && !memoryStopped) return true;
    memoryStopped ??= { status: 'blocked', phase: stage, availableMiB, minimumMiB: browserMinimumMiB };
    return false;
}

async function freePort() {
    const listener = createServer();
    listener.listen(0, '127.0.0.1');
    await once(listener, 'listening');
    const port = listener.address().port;
    await new Promise(resolve => listener.close(resolve));
    return port;
}

const initializeFixture = `(() => {
        if (window.fixtureArgonWorkerReplies !== undefined) return;
        let clipboard = '';
        Object.defineProperty(navigator, 'clipboard', {value: {
            writeText: async value => { clipboard = String(value); },
            readText: async () => clipboard,
        }});
        window.fixtureArgonWorkerReplies = 0;
        window.fixtureReadbackRequests = [];
        window.fixtureArgonTimings = [];
        window.fixtureFirstWorkerReplyMs = null;
        window.fixtureErrors = [];
        const inspectErrors = () => {
            for (const toast of document.querySelectorAll('[data-sonner-toast][data-type="error"]')) {
                const text = toast.innerText;
                const category = /timeout|timed out|taking too long/i.test(text) ? 'timeout'
                    : /profile|readback|verification|verified/i.test(text) ? 'profile'
                    : /passphrase|password/i.test(text) ? 'credential'
                    : /session|sign.in/i.test(text) ? 'session'
                    : /backend|server|network/i.test(text) ? 'server' : 'other';
                if (!window.fixtureErrors.includes(category)) window.fixtureErrors.push(category);
            }
        };
        document.addEventListener('DOMContentLoaded', () => new MutationObserver(inspectErrors).observe(document.body, {childList:true,subtree:true}));
        const NativeWorker = window.Worker;
        window.Worker = class extends NativeWorker {
            pendingTimes = new Map();
            postMessage(message, ...rest) {
                if (message.request?.kind === 'init') window.fixtureReadbackRequests.push('init');
                if (message.request?.kind === 'check') window.fixtureReadbackRequests.push(message.request.phase);
                this.pendingTimes.set(message.id, performance.now());
                return super.postMessage(message, ...rest);
            }
            constructor(...args) {
                super(...args);
                const createdAt = performance.now();
                this.addEventListener('message', event => {
                    if (event.data?.ok) window.fixtureArgonWorkerReplies++;
                    if (event.data?.provider === 'openpgp') window.fixtureWasmReplies = (window.fixtureWasmReplies || 0) + 1;
                    const start = this.pendingTimes.get(event.data?.id);
                    if (start !== undefined) {
                        window.fixtureFirstWorkerReplyMs ??= Math.round(performance.now() - createdAt);
                        window.fixtureArgonTimings.push(Math.round(performance.now() - start));
                        this.pendingTimes.delete(event.data.id);
                    }
                });
            }
        };
    })()`;
async function pageMemoryMetrics(send, { collect = false } = {}) {
    if (collect) await send('HeapProfiler.collectGarbage');
    const [heap, dom] = await Promise.all([send('Runtime.getHeapUsage'), send('Memory.getDOMCounters')]);
    return { heap, dom };
}

async function chromiumPage(sharedContextId) {
    const browserContextId = sharedContextId ?? (await connector.send('Target.createBrowserContext')).browserContextId;
    const { targetId } = await connector.send('Target.createTarget', { url: 'about:blank', browserContextId });
    const { sessionId } = await connector.send('Target.attachToTarget', { targetId, flatten: true });
    const send = (method, params) => connector.send(method, params, sessionId);
    await send('Page.enable');
    const setViewport = (width, height, deviceScaleFactor = 1) =>
        send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor, mobile: false });
    await setViewport(1440, 1000);
    await send('Page.addScriptToEvaluateOnNewDocument', { source: initializeFixture });
    async function evaluate(expression) {
        const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        if (result.exceptionDetails) throw new Error('browser expression failed');
        return result.result.value;
    }
    return { evaluate, setViewport, context: browserContextId,
        memoryMetrics: options => pageMemoryMetrics(send, options),
        navigate: url => send('Page.navigate', { url }),
        pressEnter: async () => {
            await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
            await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
        },
        activate: () => connector.send('Target.activateTarget', { targetId }),
        async allowDownload(downloadPath) {
            await connector.send('Browser.setDownloadBehavior', { behavior: 'allow', browserContextId, downloadPath });
        },
        async chooseFile(selector, file) {
            const { root: documentRoot } = await send('DOM.getDocument');
            const { nodeId } = await send('DOM.querySelector', { nodeId: documentRoot.nodeId, selector });
            await send('DOM.setFileInputFiles', { nodeId, files: [file] });
        },
        close: () => sharedContextId
            ? connector.send('Target.closeTarget', { targetId })
            : connector.send('Target.disposeBrowserContext', { browserContextId }),
    };
}

async function playwrightPage(origin, sharedContext) {
    const context = sharedContext ?? await playwrightBrowser.newContext({ viewport: { width: 1440, height: 1000 } });
    if (!sharedContext) await context.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.origin === origin) return route.continue();
        if (url.protocol === 'file:') {
            const directory = path.relative(fixtureScratch, fileURLToPath(url));
            if (directory && !directory.startsWith('..') && !path.isAbsolute(directory)) return route.continue();
        }
        return route.abort();
    });
    const page = await context.newPage();
    await page.addInitScript({ content: initializeFixture });
    let pageCdp;
    let downloadPath;
    const pendingDownloads = new Set();
    page.on('download', (download) => {
        const filename = download.suggestedFilename();
        const job = downloadPath && /^[a-z0-9][a-z0-9.-]{0,127}$/i.test(filename)
            ? download.saveAs(path.join(downloadPath, filename)) : download.cancel();
        pendingDownloads.add(job);
        void job.catch(() => undefined);
    });
    return {
        context, evaluate: expression => page.evaluate(expression),
        async memoryMetrics(options) {
            pageCdp ??= await context.newCDPSession(page);
            return pageMemoryMetrics(method => pageCdp.send(method), options);
        },
        navigate: url => page.goto(url, { waitUntil: 'domcontentloaded' }),
        setViewport: (width, height) => page.setViewportSize({ width, height }),
        pressEnter: () => page.keyboard.press('Enter'),
        activate: () => page.bringToFront(),
        async allowDownload(directory) {
            const relative = path.relative(fixtureScratch, directory);
            assert.ok(relative && !relative.startsWith('..') && !path.isAbsolute(relative));
            downloadPath = directory;
        },
        chooseFile: (selector, file) => page.locator(selector).setInputFiles(file),
        async close() {
            try { await Promise.all(pendingDownloads); }
            finally { await (sharedContext ? page.close() : context.close()); }
        },
    };
}

async function newPage(origin, sharedContext) {
    const driver = playwrightBrowser ? await playwrightPage(origin, sharedContext) : await chromiumPage(sharedContext);
    const { evaluate } = driver;
    return {
        ...driver,
        newTab: () => newPage(origin, driver.context),
        async open(route) {
            await driver.navigate(origin + route);
            await waitFor(() => evaluate(`location.origin === ${JSON.stringify(origin)} && location.pathname === ${JSON.stringify(route)}
                && document.readyState !== 'loading'`));
            await evaluate(initializeFixture);
        },
        async openLocalFile(file) {
            const url = pathToFileURL(file).href;
            await driver.navigate(url);
            await waitFor(() => evaluate(`location.href === ${JSON.stringify(url)} && document.readyState !== 'loading'`));
        },
        async fill(selector, value) {
            await waitFor(() => evaluate(`Boolean(document.querySelector(${JSON.stringify(selector)}))`));
            await evaluate(`(() => {
                const input = document.querySelector(${JSON.stringify(selector)});
                const prototype = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
                Object.getOwnPropertyDescriptor(prototype, 'value').set.call(input, ${JSON.stringify(value)});
                input.dispatchEvent(new Event('input', {bubbles:true}));
            })()`);
        },
        async click(selector, text) {
            const expression = `Array.from(document.querySelectorAll(${JSON.stringify(selector)})).find(
                node => !node.disabled && node.getBoundingClientRect().width && (!${JSON.stringify(text ?? '')}
                    ||node.textContent.includes(${JSON.stringify(text ?? '')})))`;
            await waitFor(() => evaluate(`(() => {
                const button = ${expression};
                if (!button) return false;
                button.click();
                return true;
            })()`));
        },
        async openAccountMenu() {
            await this.openMenu('[aria-label="Open account menu"]');
        },
        async openMenu(selector) {
            await evaluate(`document.querySelector(${JSON.stringify(selector)}).focus()`);
            await driver.pressEnter();
            await this.wait('[role="menuitem"]');
        },
        async wait(selector) {
            // Several client KDFs plus server verification run before the unlock form.
            await waitFor(() => evaluate(`Boolean(document.querySelector(${JSON.stringify(selector)}))`), 300_000);
        },
        async chooseFile(selector, file) {
            await this.wait(selector);
            await driver.chooseFile(selector, file);
        },
    };
}

async function checkVault(page, credentials, { compareMainThread = false } = {}) {
    if (releaseDist) {
        const { status, data } = await api(page, '/api/auth/kdf/profile/status');
        const material = data?.kdfMaterial;
        if (status !== 200 || material?.rootGeneration !== 1 || material.masterWrapProfile?.salt === material.recoveryWrapProfile?.salt
            || material.kdfSalt === material.masterWrapProfile?.salt) return false;
        const directory = mkdtempSync(path.join(fixtureScratch, 'profile-check-'));
        const snapshot = path.join(directory, 'profile.json');
        const reader = path.join(directory, 'verify-local.html');
        writeFileSync(snapshot, JSON.stringify(material), { flag: 'wx', mode: 0o600 });
        const { buildRecoveryPreflight } = await import('../../frontend/scripts/build-recovery-preflight.mjs');
        await buildRecoveryPreflight(snapshot, reader);
        const offline = await newPage(await page.evaluate('location.origin'));
        try {
            await offline.openLocalFile(reader);
            await offline.chooseFile('#snapshot', snapshot);
            await offline.fill('#master', credentials.master);
            await offline.fill('#account', credentials.account);
            await offline.fill('#recovery', credentials.recovery);
            await offline.click('#verify');
            const result = await waitFor(() => offline.evaluate(`document.querySelector('#status').dataset.result === 'checking'
                ? null : document.querySelector('#status').dataset.result`), 120_000);
            return result === 'verified';
        } finally {
            await offline.close();
        }
    }
    return page.evaluate(`(async () => {
        const crypto = await import('/src/lib/vaultCrypto.ts');
        const {master,recovery,account} = ${JSON.stringify(credentials)};
        const device = localStorage.getItem('zerokey_device_id') ?? '';
        const result = await fetch('/api/auth/kdf/profile/status', { headers: {'X-Device-Id': device} });
        if (!result.ok) return false;
        const {kdfMaterial:material} = await result.json();
        if (!(material.masterWrapProfile.salt !== material.recoveryWrapProfile.salt
            && material.kdfSalt !== material.masterWrapProfile.salt && material.rootGeneration === 1
            && await crypto.verifyOriginalRecoveryKey(master,recovery,material,account))) return false;
        if (!${compareMainThread}) return true;
        const original = window.Worker;
        window.Worker = undefined;
        try {
            const offline = await import('/src/lib/vaultCrypto.ts?fixture-main-thread');
            return await offline.verifyOriginalRecoveryKey(master,recovery,material,account);
        } finally {
            window.Worker = original;
        }
    })()`);
}

async function api(page, endpoint, body) {
    return page.evaluate(`(async () => {
        const csrf = document.cookie.split('; ').find(entry=>entry.startsWith('zk_csrf='))?.slice(8);
        const headers = {'Content-Type':'application/json','X-CSRF-Token': csrf ?? '',
            'X-Device-Id':localStorage.getItem('zerokey_device_id') ?? ''};
        const response = await fetch(${JSON.stringify(endpoint)}, ${body === undefined ? '{headers}' : `{
            method:'POST', headers,
            body:JSON.stringify(${JSON.stringify(body)})
        }`});
        return {status:response.status, data:await response.json()};
    })()`);
}

async function unlock(page, credentials) {
    await prepareUnlock(page, credentials);
    const started = performance.now();
    await measureWorkflow('vault-unlock', async () => {
        await page.click('button[type=submit]', 'Unlock your vault');
        await page.wait('[aria-label="Open account menu"]');
    });
    const milliseconds = Math.round(performance.now() - started);
    workflows.unlock.push(milliseconds);
    console.log('Isolated vault unlock milliseconds ' + milliseconds);
}

async function prepareUnlock(page, credentials) {
    await page.wait('#workspace-passphrase');
    await page.fill('#workspace-passphrase', credentials.master);
    await page.fill('#workspace-account-key', credentials.account);
}

async function submitUnlockWithOutcome(page) {
    await page.click('button[type=submit]', 'Unlock your vault');
    return waitFor(() => page.evaluate(`document.querySelector('[aria-label="Open account menu"]') ? 'unlocked'
        : document.querySelector('[data-sonner-toast][data-type="error"]') ? 'rejected' : null`), 60_000);
}

async function checkSameAccountTabAdmission(page, second, credentials) {
    const result = { minimumMiB: unlockMinimumMiB, availableMiB: null, completed: 0, rejected: 0, sequentialRetry: false };
    await second.open('/dashboard');
    await page.click('button[aria-label="Lock vault"]');
    const tabs = [page, second];
    await Promise.all(tabs.map(tab => prepareUnlock(tab, credentials)));
    const repliesBefore = await Promise.all(tabs.map(tab => tab.evaluate('window.fixtureArgonWorkerReplies')));
    result.availableMiB = Math.floor(availableMemoryBytes() / 1048576);
    let denied;
    if (result.availableMiB >= result.minimumMiB) {
        await measureWorkflow('simultaneous-vault-unlock-admission', async () => {
            result.availableMiB = Math.floor(availableMemoryBytes() / 1048576);
            if (result.availableMiB < result.minimumMiB) return;
            const started = performance.now();
            const outcomes = await Promise.all(tabs.map(submitUnlockWithOutcome));
            result.milliseconds = Math.round(performance.now() - started);
            result.completed = outcomes.filter(outcome => outcome === 'unlocked').length;
            result.rejected = outcomes.filter(outcome => outcome === 'rejected').length;
            assert.equal(result.completed, 1, 'The same account must have one admitted browser unlock');
            assert.equal(result.rejected, 1);
            const index = outcomes.indexOf('rejected');
            denied = tabs[index];
            assert.equal(await denied.evaluate('window.fixtureArgonWorkerReplies'), repliesBefore[index],
                'A tab denied by the account lock must not derive');
        });
    }
    if (!result.completed) {
        console.log(`Host memory guard deferred simultaneous browser unlock at ${result.availableMiB} MiB free.`);
        await unlock(page, credentials);
        await unlock(second, credentials);
    } else {
        await unlock(denied, credentials);
        result.sequentialRetry = true;
        console.log('PASS: same-account concurrent unlock admitted one derivation and allowed the other tab to retry afterward.');
    }
    return result;
}

async function verifyIndependentAccountUnlockCapacity(origin, availableBeforeBrowserMiB) {
    const report = { browserEngine, releaseInventorySha256, browser: browserVersion, browserWasm: qualifyBrowserWasm, minimumMiB: unlockMinimumMiB, completed: 0,
        admission: { phase: 'browser launch', availableMiB: availableBeforeBrowserMiB } };
    const accounts = [];
    const available = () => Math.floor(availableMemoryBytes() / 1048576);
    try {
        for (const number of [1, 2]) {
            report.admission = { phase: 'setup', availableMiB: available(), minimumMiB: browserMinimumMiB };
            if (report.admission.availableMiB < browserMinimumMiB) return;
            const account = await register(origin, number);
            accounts.push(account);
            await account.page.click('button[aria-label="Lock vault"]');
            await account.page.wait('#workspace-passphrase');
        }
        await Promise.all(accounts.map(({ page, credentials }) => prepareUnlock(page, credentials)));
        report.admission = { phase: 'concurrent unlocks', availableMiB: available(), minimumMiB: unlockMinimumMiB };
        if (report.admission.availableMiB < report.minimumMiB) return;
        assert.notEqual(accounts[0].credentials.email, accounts[1].credentials.email);
        if (!qualifyBrowserWasm) for (const { page } of accounts) assert.equal(await page.evaluate('window.fixtureWasmReplies || 0'), 0);
        report.admission.availableMiB = available();
        if (report.admission.availableMiB < report.minimumMiB) return;
        const started = performance.now();
        let minAvailableMiB = report.admission.availableMiB;
        const sampler = setInterval(() => { minAvailableMiB = Math.min(minAvailableMiB, available()); }, 100);
        try {
            const outcomes = await Promise.all(accounts.map(({ page }) => submitUnlockWithOutcome(page)));
            report.completed = outcomes.filter(outcome => outcome === 'unlocked').length;
            assert.equal(report.completed, 2);
        } finally {
            clearInterval(sampler);
            report.wallMs = Math.round(performance.now() - started);
            report.minAvailableMiB = Math.min(minAvailableMiB, available());
        }
    } finally {
        await Promise.allSettled(accounts.map(({ page }) => page.close()));
        writeFileSync(path.join(fixtureScratch, 'independent-unlock-capacity.json'), JSON.stringify(report, null, 2), { flag: 'wx' });
        if (!report.completed) console.log(`Independent unlock workload stopped at ${report.admission.phase} with ${report.admission.availableMiB} MiB available.`);
    }
}

async function goToVault(page) {
    if (await page.evaluate("location.pathname !== '/dashboard/vault'")) {
        await page.click('a[href="/dashboard/vault"]');
        await waitFor(() => page.evaluate("location.pathname === '/dashboard/vault'"));
    }
}

async function createNote(page) {
    const title = 'Encrypted fixture ' + randomUUID();
    await goToVault(page);
    stage += ' / open new note menu';
    await page.click('button[aria-controls="vault-new-item-menu"]');
    await page.click('#vault-new-item-menu button', 'Note');
    stage += ' / fill note';
    await page.fill('#vault-note-form-title', title);
    await page.fill('#vault-note-form-notes', noteText);
    await measureWorkflow('vault-encrypt-and-save', async () => {
        await page.click('button', 'Save item');
        stage += ' / decrypt saved title';
        await waitFor(() => page.evaluate(`!document.querySelector('#vault-note-form-title') && document.body.innerText.includes(${JSON.stringify(title)})`));
    });
    return title;
}

async function verifyNote(page, title, text = noteText) {
    await goToVault(page);
    await waitFor(() => page.evaluate(`document.body.innerText.includes(${JSON.stringify(title)})`));
    await measureWorkflow('vault-open-and-decrypt', async () => {
        await page.click('.zk-vault-row-open', title);
        await waitFor(() => page.evaluate(`document.querySelector('.zk-vault-item-details')?.innerText
            .includes(${JSON.stringify(text)})`));
    });
    await page.click('.zk-vault-item-details button', 'Close');
}

async function createHistoricalRestoreFixture(page, credentials) {
    if (!requireBrowserMemory()) throw new Error('Historical item fixture reached the browser RAM floor.');
    const resolver = registerHooks({ resolve(specifier, context, next) {
        return next(specifier.startsWith('@/')
            ? new URL(`../../frontend/src/${specifier.slice(2)}.ts`, import.meta.url).href : specifier, context);
    } });
    const crypto = await import('../../frontend/src/lib/vaultCrypto.ts').finally(() => resolver.deregister());
    const { status, data } = await api(page, '/api/auth/kdf/profile/status');
    assert.equal(status, 200);
    const material = data.kdfMaterial;
    const rootBytes = await crypto.unwrapVaultKeyBytesWithMaster(credentials.master, material, credentials.account);
    const { itemKey, envelope } = await crypto.createVaultItemCryptoContext(rootBytes).finally(() => rootBytes.fill(0));
    const title = 'Historical encrypted fixture ' + randomUUID();
    const text = 'Synthetic historical field for authenticated restore';
    const draft = {
        ...envelope, clientItemId: randomUUID(), rootGeneration: material.rootGeneration,
        itemEncVersion: crypto.PERSONAL_ITEM_ENVELOPE_LEGACY, itemType: 'note',
    };
    for (const [field, value] of Object.entries({ site: title, username: '', password: '', notes: text,
        url: '__zerokey_note__:' + JSON.stringify({ itemType: 'note', folder: '', reprompt: false }) })) {
        // Historical item fields used AES-GCM without the later field AAD binding.
        const encrypted = await crypto.encryptSecretWithKey(value, itemKey);
        draft[field + 'Encrypted'] = encrypted.ciphertext;
        draft[field + 'Nonce'] = encrypted.nonce;
    }
    const saved = await api(page, '/api/vault', draft);
    assert.equal(saved.status, 200);
    assert.equal(saved.data.id, draft.clientItemId);
    assert.equal(saved.data.itemEncVersion, crypto.PERSONAL_ITEM_ENVELOPE_LEGACY);
    return { id: saved.data.id, title, text };
}

function observeRestoreResponse(upstream, probe) {
    const chunks = [];
    let bytes = 0;
    upstream.on('data', chunk => {
        bytes += chunk.length;
        if (bytes <= 16_384) chunks.push(chunk);
    });
    upstream.once('end', () => {
        let data;
        if (bytes <= 16_384) {
            try { data = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { /* Assert malformed replies in the fixture. */ }
        }
        probe.response = { status: upstream.statusCode, data };
    });
}

async function verifyVaultRestore(page, fixture, factor) {
    const { id, title, text } = fixture;
    await goToVault(page);
    const original = await prisma.vaultPassword.findUniqueOrThrow({ where: { id }, include: { itemKeyEnvelope: true } });
    assert.equal(original.deletedAt, null);
    assert.ok(original.itemKeyEnvelope);
    const selector = `button[aria-label=${JSON.stringify('Actions for ' + title)}]`;
    const rowExists = `Boolean(document.querySelector(${JSON.stringify(selector)}))`;
    const phase = stage;
    stage = phase + ' / move encrypted item to Trash';
    await page.click(selector);
    await page.click('.zk-vault-row-menu button', 'Delete');
    await page.click('[role="alertdialog"] button', 'Move to Trash');
    await page.fill('#stepup-code', await freshTotpCode(factor));
    await page.click('[role="dialog"] button', 'Verify identity');
    await waitFor(() => page.evaluate('!' + rowExists));
    const trashed = await prisma.vaultPassword.findUniqueOrThrow({ where: { id }, select: { deletedAt: true } });
    assert.ok(trashed.deletedAt);

    stage = phase + ' / verify the untouched restore response';
    await page.click('.zk-vault-filter-trash button', 'Trash');
    await page.click(selector);
    await page.click('.zk-vault-row-menu button', 'Restore');
    const probe = { path: `/api/vault/${id}/restore` };
    activeRestoreProbe = probe;
    try {
        await page.click('[role="alertdialog"] button', 'Restore');
        const { status, data } = await waitFor(() => probe.response);
        assert.equal(status, 200);
        assert.ok(data?.id === id && data.userId === original.userId, 'Restore returned the wrong item identity.');
        for (const field of ['wrappedItemKey', 'itemKeyWrapNonce', 'itemEncVersion']) {
            assert.ok(data[field] === original.itemKeyEnvelope[field], `Restore did not preserve ${field}.`);
        }
        for (const field of ['siteEncrypted', 'siteNonce', 'notesEncrypted', 'notesNonce']) {
            assert.ok(data[field] === original[field], `Restore did not preserve ${field}.`);
        }
    } finally {
        activeRestoreProbe = undefined;
    }
    await waitFor(() => page.evaluate('!' + rowExists));
    const restored = await prisma.vaultPassword.findUniqueOrThrow({ where: { id }, select: { deletedAt: true } });
    assert.equal(restored.deletedAt, null);
    stage = phase + ' / decrypt restored item in the client';
    await page.click('.zk-vault-filter-home button', 'My vault');
    await verifyNote(page, title, text);
    return original.itemKeyEnvelope.itemEncVersion;
}

async function logout(page, fromMenu = false) {
    const phase = stage;
    const deviceId = await page.evaluate("localStorage.getItem('zerokey_device_id')");
    assert.ok(deviceId);
    const devices = await prisma.userDevice.findMany({ where: { deviceId }, select: { id: true } });
    assert.ok(devices.length > 0);
    const sessions = await prisma.userSession.findMany({
        where: { deviceId: { in: devices.map(device => device.id) }, revokedAt: null }, select: { id: true },
    });
    assert.equal(sessions.length, 1);
    if (fromMenu) {
        stage = phase + ' / sign out from account menu';
        await page.openAccountMenu();
        await page.evaluate(`(() => {
            window.fixtureSawLockOnLogout = false;
            window.fixtureLogoutObserver?.disconnect();
            window.fixtureLogoutObserver = new MutationObserver(() => {
                if (document.querySelector('#workspace-passphrase')) window.fixtureSawLockOnLogout = true;
            });
            window.fixtureLogoutObserver.observe(document.body, { childList: true, subtree: true });
        })()`);
        await page.click('[role="menuitem"]', 'Sign out');
    } else {
        stage = phase + ' / open lock screen';
        await page.click('button[aria-label="Lock vault"]');
        stage = phase + ' / switch account';
        await page.click('.zk-unlock-links button', 'Switch account');
    }
    stage = phase + ' / leave protected page';
    try {
        await waitFor(() => page.evaluate("location.pathname === '/login' && Boolean(document.querySelector('#login-email'))"));
        if (fromMenu) assert.equal(await page.evaluate('window.fixtureSawLockOnLogout'), false);
    } catch (error) {
        const state = await page.evaluate(`({
            atPublicRoute: !location.pathname.startsWith('/dashboard'),
            lockForm: Boolean(document.querySelector('#workspace-passphrase')),
            errorCategories: window.fixtureErrors ?? [],
            logoutHttpStatus: performance.getEntriesByType('resource')
                .findLast(entry => entry.name.endsWith('/api/auth/logout'))?.responseStatus ?? null,
        })`).catch(() => null);
        console.error('Redacted logout state ' + JSON.stringify(state));
        throw error;
    } finally {
        if (fromMenu) await page.evaluate('window.fixtureLogoutObserver?.disconnect(); delete window.fixtureLogoutObserver;').catch(() => undefined);
    }
    stage = phase + ' / verify revoked session';
    await waitFor(() => page.evaluate(`fetch('/api/auth/session/status', {
        headers:{'X-Device-Id':localStorage.getItem('zerokey_device_id') ?? ''}
    }).then(response => response.status === 401)`));
    await waitFor(async () => await prisma.userSession.count({ where: { id: sessions[0].id, revokedAt: null } }) === 0);
}

async function verifyThreeDomains(page) {
    const owner = await prisma.user.findFirstOrThrow({ select: { id: true } });
    const createOrganization = (name, role) => prisma.organization.create({
        data: { name, slug: 'router-fixture-' + randomUUID(), createdByUserId: owner.id,
            members: { create: { userId: owner.id, role, status: 'active' } } },
        select: { id: true },
    });
    const orgOwner = await createOrganization('Routing fixture owner', 'owner');
    const orgMember = await createOrganization('Routing fixture member', 'member');
    const changeDomain = async pathname => {
        await page.openMenu('.zk-w-workspace-button');
        const link = pathname === '/dashboard' ? '[href="/dashboard"]' : `[href^="${pathname}?"]`;
        await page.click(`[role="menuitem"]${link}`);
        await waitFor(() => page.evaluate(`location.pathname === ${JSON.stringify(pathname)}`));
    };
    stage = 'workspace selector and organization route';
    await changeDomain('/dashboard/organization');
    const selector = '.zk-org-home-controls select';
    await waitFor(() => page.evaluate(`document.querySelector(${JSON.stringify(selector)})?.options.length === 3`));
    const select = async id => {
        await page.evaluate(`(() => {
            const field = document.querySelector(${JSON.stringify(selector)});
            field.value = ${JSON.stringify(id)};
            field.dispatchEvent(new Event('change', {bubbles:true}));
        })()`);
        await waitFor(() => page.evaluate(`JSON.parse(localStorage.getItem('zerokey_org_workspace_context_v2') || '{}').organizationId === ${JSON.stringify(id)}`));
    };
    await select(orgMember.id);
    await select(orgOwner.id);
    stage = 'admin console and delegated role boundary';
    await changeDomain('/dashboard/admin');
    await waitFor(() => page.evaluate("document.querySelector('main')?.textContent.includes('Admin Console')"));
    assert.equal((await api(page, '/api/admin/organizations/' + orgOwner.id + '/overview')).status, 200);
    assert.equal((await api(page, '/api/admin/organizations/' + orgMember.id + '/overview')).status, 403);
    stage = 'return to Personal Vault';
    await changeDomain('/dashboard');
    await page.wait('[aria-label="Open account menu"]');
    console.log('PASS: Personal Vault, Organization selection and Admin Console routes preserve the scoped session and permissions.');
    return orgOwner.id;
}

async function verifyWorkspaceSession(origin) {
    const { page, credentials } = await register(origin, 1);
    let ownerNote;
    if (releaseDist) {
        stage = 'release create and decrypt a V2 vault item';
        ownerNote = await createNote(page);
        await verifyNote(page, ownerNote);
    }
    stage = 'authenticated prefix-only single and batch breach lookup';
    const single = await api(page, '/api/pwned/check', { prefix: 'AAAAA' });
    assert.equal(single.status, 200);
    assert.deepEqual(single.data.entries, [['0'.repeat(35), 0]]);
    const batch = await api(page, '/api/pwned/batch', { prefixes: ['AAAAA', 'BBBBB'] });
    assert.equal(batch.status, 200);
    assert.deepEqual(Object.keys(batch.data.ranges).sort(), ['AAAAA', 'BBBBB']);
    assert.equal((await api(page, '/api/pwned/check', { sha1Hash: '0'.repeat(40) })).status, 400);
    assert.equal((await api(page, '/api/pwned/batch', { sha1Hashes: ['0'.repeat(40)] })).status, 400);
    const ownerOrg = await verifyThreeDomains(page);
    const settings = () => page.click('a[href="/dashboard/settings"]');
    const openPrivacy = () => page.click('button[aria-controls="zk-settings-panel"]', 'Unlock & privacy');
    const serverPreferences = async () => (await api(page, '/api/preferences/security')).data.preferences;
    const simulateReturn = (elapsed) => page.evaluate(`(() => {
        const clock = Date.now;
        const time = clock() + ${elapsed};
        Date.now = () => time;
        try {
            document.dispatchEvent(new Event('visibilitychange'));
            window.dispatchEvent(new Event('focus'));
        } finally {
            Date.now = clock;
        }
    })()`);

    stage = 'settings save and background return with auto-lock off';
    await settings();
    await openPrivacy();
    await page.click('[aria-label="Auto Lock"][aria-checked="true"]');
    await waitFor(async () => (await serverPreferences()).autoLock === false);
    await simulateReturn(180_000);
    assert.equal(await page.evaluate('Boolean(document.querySelector(\'[aria-label="Open account menu"]\'))'), true);

    stage = 'foreground return before and after the configured idle deadline';
    await page.click('[aria-label="Auto Lock"][aria-checked="false"]');
    const timeoutInput = '[aria-label="Auto-lock timeout in minutes"]';
    await page.evaluate(`document.querySelector(${JSON.stringify(timeoutInput)}).focus()`);
    await page.fill(timeoutInput, '1');
    await page.evaluate(`document.querySelector(${JSON.stringify(timeoutInput)}).blur()`);
    await waitFor(async () => {
        const prefs = await serverPreferences();
        return prefs.autoLock && prefs.autoLockMinutes === 1;
    });
    await simulateReturn(20_000);
    assert.equal(await page.evaluate('Boolean(document.querySelector(\'[aria-label="Open account menu"]\'))'), true);
    await simulateReturn(65_000);
    await waitFor(() => page.evaluate("!!document.querySelector('#workspace-passphrase')"));
    await unlock(page, credentials);
    console.log('PASS: persisted Auto-Lock Off survives foreground return. Auto-Lock On honors its configured deadline.');

    const lockSamples = [];
    for (let sample = 0; sample < 3; sample++) {
        await page.evaluate(`(() => {
          window.fixtureLock = {};
          const click = event => {
            if (!event.target.closest('button[aria-label="Lock vault"]')) return;
            document.removeEventListener('click', click, true);
            window.fixtureLock.click = performance.now();
          };
          document.addEventListener('click', click, true);
          window.addEventListener('zerokey:vault-locked', () => {
            window.fixtureLock.clear = performance.now();
            const observer = new MutationObserver(() => {
              if (!document.querySelector('#workspace-passphrase')) return;
              observer.disconnect();
              window.fixtureLock.render = performance.now();
            });
            observer.observe(document.body, { childList: true, subtree: true });
          }, { once: true });
        })()`);
        await page.click('button[aria-label="Lock vault"]');
        await page.wait('#workspace-passphrase');
        const times = await page.evaluate('window.fixtureLock');
        assert.ok(times.click <= times.clear && times.clear <= times.render);
        lockSamples.push({ clickToCleanupMs: times.clear - times.click, cleanupToLockFormMs: times.render - times.clear });
        await unlock(page, credentials);
    }

    stage = 'unlock a second tab under the same browser session';
    const otherTab = await page.newTab();
    let signout;
    let simultaneousUnlock;
    try {
        simultaneousUnlock = await checkSameAccountTabAdmission(page, otherTab, credentials);
        await otherTab.evaluate(`window.addEventListener('zerokey:vault-locked', () => {
            window.fixtureRevokedTabCleared = true;
        }, { once: true });`);
        await page.activate();
        stage = 'direct account-menu sign-out';
        const signoutStart = performance.now();
        await logout(page, true);
        signout = { revocationAndFixtureMs: performance.now() - signoutStart, responses: logoutResponses.slice() };
        assert.equal(signout.responses.length, 1);
        assert.equal(signout.responses[0].status, 200);
        stage = 'revoked session clears another tab';
        await otherTab.activate();
        await otherTab.evaluate("window.dispatchEvent(new Event('focus'))");
        await waitFor(() => otherTab.evaluate(`location.pathname === '/login'
            && window.fixtureRevokedTabCleared === true && !!document.querySelector('#login-email')`));
        console.log('PASS: sign-out cleared an unlocked second tab sharing the revoked session.');
    } finally {
        await otherTab.close();
    }
    await signIn(page, credentials);
    stage = 'switch account from locked workspace';
    await logout(page);
    if (releaseDist) {
        stage = 'switch to a different account in the same browser';
        const alternate = await register(origin, 2);
        await logout(alternate.page, true);
        await alternate.page.close();
        await signIn(page, alternate.credentials);
        const otherVault = await api(page, '/api/vault');
        assert.equal(otherVault.status, 200);
        assert.deepEqual(otherVault.data, []);
        const forbiddenTenant = await api(page, '/api/admin/organizations/' + ownerOrg + '/overview');
        assert.equal(forbiddenTenant.status, 404);
        assert.equal(forbiddenTenant.data?.code, 'ORG_NOT_FOUND');
        await logout(page);
    }
    stage = 'expired session blocks a protected domain';
    await signIn(page, credentials);
    if (ownerNote) {
        await verifyNote(page, ownerNote);
        console.log('PASS: switching accounts in one browser isolated private vault and administrative data and preserved the original item.');
    }
    await prisma.userSession.updateMany({ where: { revokedAt: null }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await simulateReturn(0);
    await waitFor(() => page.evaluate("location.pathname === '/login' && !!document.querySelector('#login-email')"));
    await page.close();
    writeFileSync(path.join(fixtureScratch, 'lock-logout-timing.json'), JSON.stringify({ browserEngine, qualifyingWasm: qualifyBrowserWasm,
        lockSamples, signout, simultaneousUnlock, distinctAccountIsolationVerified: Boolean(releaseDist) }, null, 2), { flag: 'wx' });
    console.log('PASS: both sign-out paths revoke their sessions, allow fresh sign-in, and expired sessions return to login.');
}

async function signIn(page, credentials, factor, beforeSecondFactor, alreadyAtLogin = false) {
    if (!alreadyAtLogin) await page.open('/login');
    await page.fill('#login-email', credentials.email);
    await page.fill('#login-password', credentials.master);
    if (await page.evaluate(`(() => {
        const keyInput = document.querySelector('#login-account-key');
        if (!keyInput) return false;
        keyInput.closest('details').open = true;
        return true;
    })()`)) {
        await page.fill('#login-account-key', credentials.account);
    }
    const started = performance.now();
    await measureWorkflow(factor ? 'login-to-mfa' : 'login-and-unlock', async () => {
        await page.click('button[type=submit]', 'Sign in');
        await page.wait(factor ? '#two-factor-code' : '[aria-label="Open account menu"]');
    });
    let challengeMs, secondFactorStart;
    if (factor) {
        challengeMs = Math.round(performance.now() - started);
        await beforeSecondFactor?.();
        await page.fill('#two-factor-password', credentials.master);
        await page.fill('#two-factor-code', await freshTotpCode(factor));
        secondFactorStart = performance.now();
        await measureWorkflow('mfa-and-unlock', async () => {
            await page.click('form[aria-label="Two-factor verification"] button[type=submit]', 'Verify & unlock');
            await page.wait('[aria-label="Open account menu"]');
        });
    }
    workflows.login.push(factor ? { challengeMs, mfaAndVaultMs: Math.round(performance.now() - secondFactorStart) }
        : { passwordAndVaultMs: Math.round(performance.now() - started) });
    if (!factor) console.log('Isolated login and vault unlock milliseconds ' + Math.round(performance.now() - started));
}

async function freshTotpCode(factor) {
    const nextStep = (factor.lastStep + 1) * 30_000;
    if (nextStep > Date.now()) await delay(nextStep - Date.now() + 250);
    const now = Date.now();
    factor.lastStep = Math.floor(now / 30_000);
    return generateTotpCode(factor.secret, now);
}

async function verifyMfaLayout(page, selector, label) {
    const viewports = [
        { width: 1440, height: 1000, zoom: 1 },
        { width: 1280, height: 800, zoom: 1 },
        { width: 1024, height: 640, zoom: 1.25 },
        { width: 960, height: 667, zoom: 1.5 },
        { width: 720, height: 500, zoom: 2 },
        { width: 360, height: 250, zoom: 4 },
        { width: 320, height: 568, zoom: 1 },
    ];
    try {
        for (const { width, height, zoom } of viewports) {
            await page.setViewport(width, height, zoom);
            const errors = await page.evaluate(`(async () => {
                await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
                const panel = document.querySelector(${JSON.stringify(selector)});
                if (!panel?.getBoundingClientRect().width) return ['panel unavailable'];
                const bounds = panel.getBoundingClientRect();
                const overflows = [];
                if (bounds.left < -2 || bounds.right > innerWidth + 2) overflows.push('panel exceeds viewport');
                if (panel.scrollWidth > panel.clientWidth + 2) overflows.push('panel content overflows');
                for (const control of panel.querySelectorAll('button, input, img, code')) {
                    const rect = control.getBoundingClientRect();
                    if (rect.width && (rect.left < bounds.left - 2 || rect.right > bounds.right + 2)) overflows.push(control.tagName);
                }
                return overflows;
            })()`);
            assert.deepEqual(errors, [], `${label} at ${width} CSS px and ${zoom * 100}% zoom-equivalent scale`);
        }
        console.log(`PASS: ${label} fits at seven desktop, mobile and zoom-equivalent viewports.`);
    } finally {
        await page.setViewport(1440, 1000);
    }
}

async function enrollTotp(page) {
    const setup = await api(page, '/api/auth/2fa/setup', {});
    assert.equal(setup.status, 200);
    const factor = { secret: setup.data.secret, lastStep: -1 };
    const enabled = await api(page, '/api/auth/2fa/enable', { code: await freshTotpCode(factor) });
    assert.equal(enabled.status, 200);
    return factor;
}

async function verifyTwoFactorManagement(origin) {
    const { page } = await register(origin, 1);
    const panel = '.zk-two-factor-manage';
    const otp = `${panel} input[autocomplete="one-time-code"]`;
    const recovery = `${panel} input[placeholder="Your unused backup code"]`;
    const state = () => api(page, '/api/auth/2fa/status');
    const openManagement = () => page.click(`${panel} summary`, 'Manage recovery codes or disable 2FA');
    const expectDisabled = async () => {
        await page.wait('.zk-two-factor-start');
        assert.equal((await state()).data.enabled, false);
        assert.equal(await page.evaluate('Boolean(document.querySelector(\'[role="dialog"]\'))'), false);
    };
    try {
        stage = 'one-code disable in the 2FA Settings panel';
        const factor = await enrollTotp(page);
        const enrollmentCode = generateTotpCode(factor.secret, factor.lastStep * 30_000);
        await page.click('a[href="/dashboard/settings"]');
        await page.click('button[aria-controls="zk-settings-panel"]', 'Sign-in & recovery');
        await openManagement();
        await verifyMfaLayout(page, '.zk-two-factor', '2FA enabled management');
        await page.fill(otp, enrollmentCode);
        await page.click(`${panel} button`, 'Disable 2FA');
        await waitFor(() => page.evaluate(`Boolean(document.querySelector('[data-sonner-toast][data-type="error"]')?.textContent.includes('Wait for the next code'))`));
        assert.equal((await state()).data.enabled, true);
        await page.fill(otp, await freshTotpCode(factor));
        await page.click(`${panel} button`, 'Disable 2FA');
        await expectDisabled();
        await verifyMfaLayout(page, '.zk-two-factor', '2FA disabled');
        console.log('PASS: the enrollment OTP cannot be reused. One fresh authenticator code disables 2FA from Settings without a second prompt.');

        stage = 'one-backup-code disable in the 2FA Settings panel';
        await page.click('.zk-two-factor-start button', 'Start 2FA setup');
        await page.wait('#zk-enable-otp');
        await page.click('.zk-two-factor-manual summary');
        await verifyMfaLayout(page, '.zk-two-factor', 'QR setup, manual key and enrollment confirmation');
        const secret = await page.evaluate(`document.querySelector('input[aria-label="Authenticator setup secret"]').value`);
        await page.fill('#zk-enable-otp', generateTotpCode(secret));
        await page.click('.zk-two-factor-verify button', 'Verify & enable');
        await page.wait('.zk-two-factor-backup li code');
        await verifyMfaLayout(page, '.zk-two-factor', '2FA backup codes');
        const unusedBackup = await page.evaluate("document.querySelector('.zk-two-factor-backup li code').textContent");
        await openManagement();
        await page.fill(recovery, unusedBackup);
        await page.click(`${panel} button`, 'Disable 2FA');
        await expectDisabled();
        console.log('PASS: one unused recovery code disables 2FA from Settings without another prompt or submit.');
        for (const action of ['two_factor_enabled', 'two_factor_disabled']) {
            const events = await prisma.activityEvent.findMany({ where: { action }, select: { targetType: true } });
            assert.equal(events.length, 2, 'Two completed operations must produce two server audit events.');
            assert.ok(events.every(event => event.targetType === null), 'Settings must not duplicate authoritative audit events.');
        }
        await logout(page);
    } finally {
        await page.close();
    }
}

async function verifyFreshMfaAudit(origin) {
    const { page, credentials } = await register(origin, 1);
    let fresh;
    try {
        const title = await createNote(page);
        const user = await prisma.user.findFirstOrThrow({ select: { id: true } });
        stage = 'MFA audit fixture enrollment';
        const factor = await enrollTotp(page);
        const enrollment = await prisma.userTwoFactor.findUniqueOrThrow({ where: { userId: user.id },
            select: { isEnabled: true, enabledAt: true, lastUsedStep: true } });
        assert.equal(enrollment.isEnabled, true);
        assert.ok(enrollment.enabledAt && Number.isInteger(enrollment.lastUsedStep));
        await logout(page);
        const sessionsBefore = await prisma.userSession.count({ where: { userId: user.id } });
        const authAuditWhere = { userId: user.id, category: 'auth', action: 'login_2fa_verified', status: 'success' };
        assert.equal(await prisma.activityEvent.count({ where: authAuditWhere }), 0);
        fresh = await newPage(origin);
        let challenge;
        stage = 'MFA audit fixture fresh sign-in';
        await signIn(fresh, credentials, factor, async () => {
            challenge = await prisma.loginTwoFactorChallenge.findFirstOrThrow({
                where: { userId: user.id, purpose: 'login', consumedAt: null }, select: { id: true },
            });
            assert.equal(await prisma.userSession.count({ where: { userId: user.id } }), sessionsBefore);
            assert.equal(await prisma.activityEvent.count({ where: authAuditWhere }), 0);
            await verifyMfaLayout(fresh, '.zk-login-verify', 'Fresh MFA sign-in confirmation');
            await fresh.click('.zk-login-methods button', 'Recovery code');
            await verifyMfaLayout(fresh, '.zk-login-verify', 'MFA backup-code sign-in');
            await fresh.click('.zk-login-methods button', 'Authenticator');
        });
        stage = 'MFA audit fixture committed factor, session and authentication event';
        const persisted = await prisma.userTwoFactor.findUniqueOrThrow({ where: { userId: user.id },
            select: { isEnabled: true, lastUsedStep: true } });
        assert.equal(persisted.isEnabled, true);
        assert.equal(persisted.lastUsedStep, factor.lastStep);
        assert.ok(persisted.lastUsedStep > enrollment.lastUsedStep);
        assert.equal(await prisma.loginTwoFactorChallenge.count({ where: { id: challenge.id } }), 0);
        assert.equal(await prisma.userSession.count({ where: { userId: user.id } }), sessionsBefore + 1);
        const event = await prisma.activityEvent.findMany({ where: authAuditWhere, select: { metadataJson: true } });
        assert.equal(event.length, 1);
        assert.equal(JSON.parse(event[0].metadataJson).method, 'totp');
        await verifyNote(fresh, title);
        if (releaseDist) {
            const entry = readFileSync(path.join(releaseDist, 'index.html'));
            writeFileSync(path.join(fixtureScratch, 'release-mfa-audit-result.json'), JSON.stringify({
                fixture: 'synthetic-postgresql-release-preview',
                browserEngine,
                entrySha256: createHash('sha256').update(entry).digest('hex'),
                activeEnrollment: true, challengeConsumed: true, freshSessions: 1, matchingSuccessEvents: 1,
                itemDecrypted: true,
            }, null, 2), { flag: 'wx' });
        }
        console.log('PASS: Fresh TOTP sign-in persisted enrollment, advanced the consumed time step, cleaned up the challenge, issued one session, recorded one TOTP success event and decrypted the fixture note.');
    } finally {
        await fresh?.close();
        await page.close();
    }
}

async function stepUpWithTotp(page, action, factor) {
    const challenge = await api(page, '/api/auth/step-up/challenge', { action });
    assert.equal(challenge.status, 200);
    const verification = await api(page, '/api/auth/step-up/verify', {
        challengeId: challenge.data.challengeId, code: await freshTotpCode(factor),
    });
    assert.equal(verification.status, 200);
}

async function upgradeProfile(page, credentials, factor) {
    const before = await api(page, '/api/auth/kdf/profile/status');
    assert.equal(before.status, 200);
    assert.equal(before.data.kdfUpgrade?.required, true);
    let submitUpgrade;
    if (releaseDist) {
        stage = 'open compiled Settings KDF upgrade';
        await page.click('a[href="/dashboard/settings"]');
        await page.click('button[aria-controls="zk-settings-panel"]', 'Keys & encryption');
        const upgradeForm = '#zk-settings-panel .items-end:has(button):has(input[autocomplete="current-password"])';
        await page.fill(upgradeForm + ' input[autocomplete="current-password"]', credentials.master);
        const accountInput = upgradeForm + ' label input[autocomplete="off"]';
        if (await page.evaluate(`Boolean(document.querySelector(${JSON.stringify(accountInput)}))`)) await page.fill(accountInput, credentials.account);
        await page.click('#zk-settings-panel button', 'Upgrade vault profile');
        stage = 'compiled Settings KDF upgrade step-up';
        await page.fill('#stepup-code', await freshTotpCode(factor));
        submitUpgrade = async () => {
            await page.click('[role="dialog"] button', 'Verify identity');
            const state = await waitFor(() => page.evaluate(`(() => {
                if (document.querySelector('[data-sonner-toast][data-type="error"]')) return 'rejected';
                return Array.from(document.querySelectorAll('[data-sonner-toast]'))
                    .some(toast => toast.textContent.includes('Vault profile upgraded and verified.')) ? 'verified' : null;
            })()`), 120_000);
            assert.equal(state, 'verified');
        };
    } else {
        await stepUpWithTotp(page, 'upgrade_kdf_profile', factor);
        submitUpgrade = async () => assert.equal(await page.evaluate(`(async () => {
            const { master, account } = ${JSON.stringify(credentials)};
            const {upgradeKdfProfile} = await import('/src/lib/kdfUpgrade.ts');
            return upgradeKdfProfile(master, account);
        })()`), true);
    }
    const [derivationsBefore, readbackBefore] = await page.evaluate(
        '[window.fixtureArgonTimings.length, window.fixtureReadbackRequests.length]');
    const startedAt = performance.now();
    await measureWorkflow('kdf-upgrade', submitUpgrade);
    await assertWebsiteReadbackSelection(page, readbackBefore);
    const argonMs = await page.evaluate(`window.fixtureArgonTimings.slice(${derivationsBefore})`);
    const derivations = argonMs.length;
    assert.equal(derivations, 3, 'KDF upgrade must derive the current wrap, next wrap and auth proof only once.');
    const profile = { derivations, milliseconds: Math.round(performance.now() - startedAt) };
    workflows.upgrade.push(profile);
    if (comparePerformance) upgradeProfiles.push({ ...profile, argonMs });
    console.log('KDF upgrade confirmation evidence ' + JSON.stringify(profile));
    const after = await api(page, '/api/auth/kdf/profile/status');
    const previous = before.data.kdfMaterial;
    const next = after.data.kdfMaterial;
    assert.equal(next.keyVersion, previous.keyVersion + 1);
    assert.equal(next.rootGeneration, previous.rootGeneration);
    assert.equal(next.masterWrapProfile.generation, previous.masterWrapProfile.generation + 1);
    assert.deepEqual(next.recoveryWrapProfile, previous.recoveryWrapProfile);
    assert.equal(next.vaultKeyWrappedByRecovery, previous.vaultKeyWrappedByRecovery);
    stage = 'read back upgraded wrapping profile and verify both envelopes';
    assert.equal(await checkVault(page, credentials), true);
}

async function assertWebsiteReadbackSelection(page, offset) {
    if (expectedReadback === undefined) return;
    const requests = await page.evaluate(`window.fixtureReadbackRequests.slice(${Number(offset)})`);
    assert.deepEqual(requests, expectedReadback === 'rust' ? ['init', 0, 1] : [],
        'The compiled website used an unexpected vault readback verifier.');
}

async function recoverPassphrase(page, credentials) {
    const phase = stage;
    recoveryResponses.clear();
    stage = phase + ' / open recovery form';
    await page.open('/login');
    await page.click('button', 'Forgot password?');
    const master = 'orbital ephemera limestone ' + randomUUID() + ' Ω';
    await page.fill('#recovery-email', credentials.email);
    await page.fill('#recovery-key', credentials.recovery);
    await page.fill('#recovery-password', master);
    await page.fill('#recovery-confirm', master);
    await page.fill('#recovery-account-key', credentials.account);
    assert.equal(await page.evaluate('document.querySelector("#recovery-password").form.checkValidity()'), true);
    stage = phase + ' / submit recovery form';
    const profile = { databaseAndProof: [], workers: [], ...(comparePerformance && { poolCheckout: [] }) };
    activeRecoveryProfile = profile;
    const startedAt = performance.now();
    try {
        await page.click('[role=dialog] button[type=submit]', 'Change Password');
        const state = await waitFor(() => page.evaluate(`!document.querySelector("#recovery-password") ? 'closed'
            : document.querySelector('[data-sonner-toast][data-type="error"]') ? 'error' : null`), 300_000);
        assert.equal(state, 'closed');
        await assertWebsiteReadbackSelection(page, 0);
        profile.wallMs = Math.round(performance.now() - startedAt);
        profile.client = await page.evaluate(`({
            argonMs: window.fixtureArgonTimings,
            firstWorkerReplyMs: window.fixtureFirstWorkerReplyMs,
            requests: performance.getEntriesByType('resource')
                .filter(entry => ['/api/auth/recovery/unlock', '/api/auth/recovery/reset', '/api/auth/prelogin'].includes(new URL(entry.name).pathname))
                .map(entry => ({ route: new URL(entry.name).pathname, milliseconds: Math.round(entry.duration),
                    responseWaitMs: Math.round(Math.max(0, entry.responseStart-entry.requestStart)) })),
        })`);
        recoveryProfiles.push(profile);
    } catch (error) {
        const state = await page.evaluate(`(() => {
            const failure = [...document.querySelectorAll('[data-sonner-toast][data-type="error"]')]
                .map(toast => toast.innerText).join(' ');
            return {
                pending: document.querySelector('[role=dialog] button[type=submit]')?.disabled ?? false,
                timeout: /timed out|timeout/i.test(failure),
                payloadTimeout: /Recovery payload generation timed out/i.test(failure),
                proofTimeout: /Recovery key derivation timed out|New key derivation timed out/i.test(failure),
                networkTimeout: /timeout of \d+ms exceeded/i.test(failure),
                passwordPolicy: /passphrase.*(longer|character|weak|personal|pattern|breach)/i.test(failure),
                mismatch: /not match|fill all recovery fields/i.test(failure),
                readback: /could not be verified|authenticate the vault/i.test(failure),
                genericRecoveryFailure: /recovery failed|server error/i.test(failure),
                throttleUnavailable: /Authentication is temporarily unavailable/i.test(failure),
                hashingBusy: /Authentication is temporarily busy/i.test(failure),
            };
        })()`).catch(() => ({}));
        console.error('Redacted recovery state ' + JSON.stringify({
            ...state,
            unlockStatus: recoveryResponses.get('/api/auth/recovery/unlock') ?? null,
            resetStatus: recoveryResponses.get('/api/auth/recovery/reset') ?? null,
        }));
        throw error;
    } finally {
        activeRecoveryProfile = undefined;
    }
    return { ...credentials, master };
}

async function exportEncryptedBackup(source, title, factor) {
    const passphrase = 'Fixture archive ' + randomUUID();
    const downloadPath = mkdtempSync(path.join(fixtureScratch, 'encrypted-download-'));
    await source.allowDownload(downloadPath);
    stage = 'download a protected archive from the app';
    await source.click('a[href="/dashboard/import-export"]');
    await source.click('button', 'Take a copy out');
    await source.click('button', 'Encrypted archive');
    await source.fill('#export-archive-passphrase', passphrase);
    await stepUpWithTotp(source, 'export_vault', factor);
    const file = await measureWorkflow('encrypted-backup-export', async () => {
        await source.click('button', 'Prepare & download export');
        return waitFor(() => {
            const name = readdirSync(downloadPath).find(entry => /^zerokey-export-.*\.zkx$/.test(entry));
            return name && path.join(downloadPath, name);
        });
    });
    const raw = readFileSync(file, 'utf8');
    assert.ok(!raw.includes(title) && !raw.includes('Synthetic text for authenticated decryption'));
    assert.ok(JSON.parse(raw).ciphertext);
    return { file, title, passphrase };
}

async function importEncryptedBackup(destination, { file, title, passphrase }) {
    stage = 'restore the encrypted archive into a separate account';
    await destination.click('a[href="/dashboard/import-export"]');
    await destination.click('button', 'ZeroKey backup');
    await destination.chooseFile('input[type=file][aria-label="Import file"]', file);
    await destination.fill('#restore-archive-passphrase', passphrase);
    await measureWorkflow('encrypted-backup-restore', async () => {
        await destination.click('button', 'Analyze & build preview');
        await waitFor(() => destination.evaluate(`document.querySelector('.zk-import-preview')?.innerText.includes(${JSON.stringify(title)})`));
        await destination.click('button', 'Import 1 items');
        await waitFor(() => destination.evaluate(`document.querySelector('.zk-import-result-counts')?.textContent.includes('1Created')`));
    });
    await verifyNote(destination, title);
}

async function verifyEncryptedBackup(origin) {
    const { page: source } = await register(origin, 1);
    stage = 'backup source note and MFA';
    const title = await createNote(source);
    const factor = await enrollTotp(source);
    const archive = await exportEncryptedBackup(source, title, factor);
    await logout(source);
    await source.close();
    const { page: destination } = await register(origin, 2);
    await importEncryptedBackup(destination, archive);
    await logout(destination);
    await destination.close();
    console.log('PASS: authenticated browser downloaded an encrypted archive and restored its note into a separate account.');
}

const SELECT_KIT = '#kit-file';
const KIT_STATUS = '.zk-kit-download [role=status]';
const registrationBlocked = `Array.from(document.querySelectorAll('button'))
    .find(button => button.textContent.includes('Complete account setup')).disabled`;

async function readKitOffline(origin, readerPath, file, passphrase) {
    const offline = await newPage(origin);
    try {
        await offline.openLocalFile(readerPath);
        await offline.chooseFile(SELECT_KIT, file);
        await offline.fill('#protection-passphrase', passphrase);
        await measureWorkflow('recovery-kit-offline-read', async () => {
            await offline.click('#open-kit');
            await offline.wait('#kit-keys:not([hidden])');
        });
        const keys = await offline.evaluate(`({ account: document.querySelector('#account-key').value,
            recovery: document.querySelector('#recovery-key').value })`);
        assert.ok(keys?.account && keys?.recovery);
        assert.equal(await offline.evaluate(`performance.getEntriesByType('resource').length`), 0);
        await offline.click('#clear-kit');
        assert.equal(await offline.evaluate(`document.querySelector('#kit-keys').hidden
            && !document.querySelector('#account-key').value && !document.querySelector('#recovery-key').value`), true);
        return keys;
    } finally {
        await offline.close();
    }
}

async function confirmEncryptedRecoveryKit(page, origin) {
    const beforeAccounts = await prisma.user.count();
    const passphrase = 'quilt nebula saffron lantern ' + randomUUID();
    const wrongPassphrase = 'misplaced summer barley hourglass ' + randomUUID();

    stage = 'encrypted kit download in real signup';
    const download = mkdtempSync(path.join(fixtureScratch, 'recovery-kit-download-'));
    await page.allowDownload(download);
    await page.click('.zk-kit-download summary');
    await page.fill('#kit-protection', passphrase);
    await page.fill('#kit-confirmation', passphrase);
    const prepareStarted = performance.now();
    await measureWorkflow('recovery-kit-create', async () => {
        await page.click('button', 'Prepare encrypted kit');
        await page.wait('a[download="ZeroKey-Recovery-Kit.zkr"]');
    });
    const profile = { prepareMs: Math.round(performance.now() - prepareStarted) };
    await page.click('a[download="ZeroKey-Recovery-Kit.zkr"]', 'Download encrypted kit');
    const file = path.join(download, 'ZeroKey-Recovery-Kit.zkr');
    await waitFor(() => existsSync(file));
    assert.equal(readFileSync(file).length, 113);
    assert.equal(await page.evaluate(registrationBlocked), true);

    const readerPath = path.join(download, 'recovery-kit-reader.html');
    const reader = releaseDist ? readFileSync(path.join(releaseDist, 'recovery-kit-reader.html'))
        : await (await import('../../frontend/scripts/build-recovery-kit-reader.mjs')).buildRecoveryKitReader();
    writeFileSync(readerPath, reader, { flag: 'wx' });
    async function reopen(selected, password, message) {
        await page.chooseFile(SELECT_KIT, selected);
        await page.fill('#kit-protection', password);
        await page.click('button', 'Verify saved file');
        await waitFor(() => page.evaluate(`document.querySelector(${JSON.stringify(KIT_STATUS)})
            ?.textContent.includes(${JSON.stringify(message)})`), 180_000);
    }
    if (comparePerformance) {
        const keys = await copySyntheticKitKeys(page);
        await measureWorkflow('recovery-kit-verify', () => reopen(file, passphrase, 'Both keys match'));
        assert.equal(await page.evaluate(registrationBlocked), false);
        // Qualify the standalone reader after closing the application context.
        performanceKit = { readerPath, file, passphrase, keys };
        return keys;
    }

    stage = 'authenticate downloaded kit in the standalone offline reader';
    const opened = performance.now();
    const kitKeys = await readKitOffline(origin, readerPath, file, passphrase);
    profile.offlineOpenMs = Math.round(performance.now() - opened);

    stage = 'build unrelated authenticated kit for saved-copy check';
    const foreign = await newPage(origin);
    const wrongDownload = mkdtempSync(path.join(fixtureScratch, 'unrelated-kit-'));
    const wrongFile = path.join(wrongDownload, 'ZeroKey-Recovery-Kit.zkr');
    try {
        await openSignupKit(foreign, `unrelated-${randomUUID()}@example.test`, `flint quasar mangrove Ω ${randomUUID()}`);
        await foreign.allowDownload(wrongDownload);
        await foreign.click('.zk-kit-download summary');
        await foreign.fill('#kit-protection', passphrase);
        await foreign.fill('#kit-confirmation', passphrase);
        await foreign.click('button', 'Prepare encrypted kit');
        await foreign.click('a[download="ZeroKey-Recovery-Kit.zkr"]', 'Download encrypted kit');
        await waitFor(() => existsSync(wrongFile));
        assert.equal(readFileSync(wrongFile).length, 113);
    } finally {
        await foreign.close();
    }

    stage = 'reject wrong protection passphrase in real signup';
    await reopen(file, wrongPassphrase, 'Could not open the kit');
    assert.equal(await page.evaluate(registrationBlocked), true);
    stage = 'reject valid kit for unrelated exact keys in real signup';
    await reopen(wrongFile, passphrase, 'This kit belongs to a different setup');
    assert.equal(await page.evaluate(registrationBlocked), true);
    assert.equal(await prisma.user.count(), beforeAccounts);
    stage = 'confirm both exact keys from downloaded kit in real signup';
    const reopenStarted = performance.now();
    await reopen(file, passphrase, 'Both keys match');
    profile.selectAndVerifyMs = Math.round(performance.now() - reopenStarted);
    workflows.kit.push(profile);
    assert.equal(await page.evaluate(registrationBlocked), false);
    console.log('PASS: actual download stayed gated, offline reader supplied both keys, wrong passphrase and unrelated kit were rejected, and the exact saved file enabled registration.');
    return kitKeys;
}

async function copySyntheticKitKeys(page) {
    await page.click('button', 'Copy kit');
    const kit = await waitFor(() => page.evaluate('navigator.clipboard.readText()'));
    const account = /^Account Secret Key: (.+)$/m.exec(kit)?.[1];
    const recovery = /^Recovery Key: (.+)$/m.exec(kit)?.[1];
    assert.ok(account && recovery);
    return { account, recovery };
}

async function confirmManualRecoveryKit(page) {
    const { account, recovery } = await copySyntheticKitKeys(page);
    await waitFor(() => page.evaluate('!document.querySelector("#signup-saved-account-key").disabled'));
    await page.click('.zk-kit-confirm [role=checkbox]');
    await page.fill('#signup-saved-account-key', account);
    assert.equal(await page.evaluate(registrationBlocked), true);
    await page.fill('#signup-saved-recovery-key', recovery);
    return { account, recovery };
}

async function openSignupKit(page, email, master) {
    await page.open('/signup');
    await page.wait('#signup-name');
    await page.fill('#signup-name', 'Disposable browser vault');
    await page.fill('#signup-email', email);
    await page.fill('#signup-password', master);
    await page.fill('#signup-confirm', master);
    await page.click('#terms');
    await page.click('button[type=submit]', 'Continue setup');
    await page.click('button', 'Create my recovery kit');
}

async function register(origin, number, existingPage) {
    const page = existingPage ?? await newPage(origin);
    const email = `vault-browser-${randomUUID()}@example.test`;
    const master = `flint quasar mangrove Ω ${randomUUID()}`;
    try {
        stage = `account ${number} signup form`;
        await openSignupKit(page, email, master);
        const encrypted = (qualifyRecoveryKit || (comparePerformance && releaseDist)) && number === 1;
        stage = `account ${number} confirm saved kit`;
        const kit = encrypted ? await confirmEncryptedRecoveryKit(page, origin) : await confirmManualRecoveryKit(page);
        stage = `account ${number} registration and vault unlock`;
        const signupStart = performance.now();
        const credentials = { email, master, ...kit };
        await measureWorkflow('registration', async () => {
            await page.click('button', 'Complete account setup');
            await page.wait('#workspace-passphrase');
        });
        const signupArgon = await page.evaluate('window.fixtureArgonTimings.length');
        if (qualifyBrowserWasm) assert.ok(await page.evaluate('window.fixtureWasmReplies > 0'), 'WASM was not used by signup');
        else if (comparePerformance) assert.equal(await page.evaluate('window.fixtureWasmReplies || 0'), 0, 'Noble rollback dispatched WASM');
        assert.equal(signupArgon, encrypted ? (comparePerformance ? 6 : 8) : 4,
            'Signup must derive its wraps, proofs and requested kit operations once each.');
        const profile = { account: number, derivations: signupArgon, submitToUnlockMs: Math.round(performance.now() - signupStart) };
        workflows.signupToLock.push({ ...profile, encrypted });
        if (comparePerformance) {
            signupProfiles.push({ ...profile, ...await page.evaluate('({ argonMs: window.fixtureArgonTimings, firstWorkerReplyMs: window.fixtureFirstWorkerReplyMs })') });
        }
        console.log('Signup confirmation evidence ' + JSON.stringify(profile));
        await unlock(page, credentials);
        if (!releaseDist) {
            stage = `account ${number} authenticated envelope readback`;
            assert.equal(await checkVault(page, credentials, { compareMainThread: number === 1 }), true);
        }
        console.log(`PASS: real browser signup ${number}, ${encrypted ? 'encrypted' : 'manual'} kit confirmation and unlock${releaseDist ? '.' : ' with same-root verification.'}`);
        return { page, credentials };
    } catch (error) {
        const kitState = await page.evaluate(`({
            onSignup: location.pathname === '/signup',
            hasKit: Boolean(document.querySelector('.zk-kit-secrets')),
            copyButton: [...document.querySelectorAll('button')].some(button=>button.textContent.includes('Copy kit')),
            clipboardShim: Object.hasOwn(navigator,'clipboard'),
            savedKitEnabled: document.querySelector('#signup-saved-account-key')?.disabled === false
            ,errors:window.fixtureErrors ?? []
            ,preparingVault:document.body.innerText.includes('Creating your ZeroKey vault')
            ,signupSafetyStatus:performance.getEntriesByType('resource')
                .findLast(entry => entry.name.endsWith('/api/pwned/public-check'))?.responseStatus ?? null
            ,signupFormMounted:!!document.querySelector('#signup-name')
            ,failedResources:performance.getEntriesByType('resource').filter(entry=>entry.responseStatus>=400).length
            ,argonMilliseconds:window.fixtureArgonTimings ?? []
        })`).catch(() => ({}));
        console.error('Redacted signup fixture state ' + JSON.stringify(kitState));
        await page.close();
        throw error;
    }
}

function hostCounters() {
    return cpus().reduce((counts, { times }) => {
        counts.idle += times.idle;
        counts.total += Object.values(times).reduce((milliseconds, time) => milliseconds + time, 0);
        return counts;
    }, { idle: 0, total: 0 });
}

async function verifyBrowserMemorySoak(origin, availableBeforeBrowserMiB) {
    const mib = 1024 ** 2;
    const minimumMiB = browserMinimumMiB;
    const result = { node: process.version, browser: browserVersion, browserWasm: qualifyBrowserWasm,
        browserEngine, releaseInventorySha256,
        requestedSeconds: browserSoakSeconds, minimumMiB, availableBeforeBrowserMiB, completedCycles: 0,
        phases: [], hostSamples: [], stopped: null, complete: false };
    const receipt = path.join(fixtureScratch, 'browser-memory-soak.json');
    const checkpoint = () => writeFileSync(receipt, JSON.stringify(result, null, 2));
    const start = performance.now();
    const observedCpu = new Map();
    const samples = [];
    const metrics = channel('zerokey.secret-hash.timing');
    const lag = monitorEventLoopDelay({ resolution: 20 });
    const abortForMemory = new Error('Soak memory admission stopped');
    const record = ({ queueMs, activeWorkers, queuedJobs }) => samples.push({ queueMs, activeWorkers, queuedJobs });
    let page, reader, timer;

    function rejectLowMemory(phase, availableMiB = Math.floor(availableMemoryBytes() / mib)) {
        if (availableMiB < minimumMiB) result.stopped ??= { reason: 'memory', phase, availableMiB };
    }
    function admit(phase) {
        rejectLowMemory(phase);
        if (result.stopped) throw abortForMemory;
    }
    async function snapshot(phase, extra = {}) {
        const { processInfo } = await connector.send('SystemInfo.getProcessInfo');
        for (const { id, cpuTime } of processInfo) observedCpu.set(id, cpuTime);
        const memory = await reader.read(processInfo);
        const { targetInfos } = await connector.send('Target.getTargets');
        const scopes = page ? await page.memoryMetrics(extra) : null;
        const documentEpoch = page ? await page.evaluate('performance.timeOrigin') : null;
        const point = { phase, cycle: result.completedCycles, elapsedMs: Math.round(performance.now() - start), documentEpoch,
            availableMiB: Math.floor(availableMemoryBytes() / mib), browser: memory, page: scopes, browserCpuMs: Math.round(
                1000 * [...observedCpu.values()].reduce((sum, value) => sum + value, 0)),
            workerTargets: targetInfos.filter(target => ['worker', 'shared_worker', 'service_worker'].includes(target.type)).length,
            nodeRssMiB: Math.round(process.memoryUsage.rss() / mib), host: hostCounters(), ...extra };
        result.phases.push(point);
        if (!memory) result.unsampledProcessPhases = (result.unsampledProcessPhases ?? 0) + 1;
        rejectLowMemory(phase, point.availableMiB);
        checkpoint();
    }
    const previousMeasure = measureWorkflow;
    try {
        admit('before opening a context');
        reader = createBrowserMemoryReader({ byType: true });
        await snapshot('idle browser before app context');
        if (result.unsampledProcessPhases) return;
        admit('before app context');
        page = await newPage(origin);
        await snapshot('blank page in the same context');
        timer = setInterval(() => {
            const point = { elapsedMs: Math.round(performance.now() - start), availableMiB: Math.floor(availableMemoryBytes() / mib) };
            result.hostSamples.push(point);
            rejectLowMemory('during admitted work', point.availableMiB);
        }, 1000);
        measureWorkflow = async (name, work) => {
            admit(name);
            const before = performance.now();
            const value = await work();
            result.timings ??= [];
            result.timings.push({ cycle: result.completedCycles + 1, phase: name, ms: Math.round(performance.now() - before) });
            return value;
        };
        stage = 'browser soak account setup';
        admit(stage);
        const { credentials } = await register(origin, 1, page);
        admit('create the fixed-size vault note');
        const title = await createNote(page);
        await verifyNote(page, title);
        await snapshot('first unlocked vault');
        admit('first logout');
        await logout(page, true);
        await delay(1000);
        await snapshot('first logged-out baseline');
        const workStart = performance.now();
        metrics.subscribe(record);
        lag.enable();
        try {
            while (performance.now() - workStart < browserSoakSeconds * 1000 || result.completedCycles < 6) {
                if (performance.now() - workStart >= 2 * browserSoakSeconds * 1000) break;
                const cycle = result.completedCycles + 1;
                stage = `browser soak cycle ${cycle}`;
                admit('login');
                await signIn(page, credentials, undefined, undefined, true);
                await verifyNote(page, title);
                const note = 'Synthetic text for authenticated decryption ' + (cycle % 2 ? 'A' : 'B');
                await measureWorkflow('vault-edit-and-resave', async () => {
                    await page.click('.zk-vault-row-open', title);
                    await page.click('.zk-vault-item-details button', 'Edit item');
                    await page.fill('#vault-note-form-notes', note);
                    await page.click('button', 'Save changes');
                    await waitFor(() => page.evaluate("!document.querySelector('#vault-note-form-title')"));
                    await page.click('.zk-vault-row-open', title);
                    await waitFor(() => page.evaluate(`document.querySelector('.zk-vault-item-details')?.innerText.includes(${JSON.stringify(note)})`));
                    await page.click('.zk-vault-item-details button', 'Close');
                });
                await snapshot('unlocked after edit');
                await measureWorkflow('vault-lock', async () => {
                    await page.click('button[aria-label="Lock vault"]');
                    await page.wait('#workspace-passphrase');
                });
                await delay(500);
                await snapshot('locked');
                await unlock(page, credentials);
                await verifyNote(page, title);
                await measureWorkflow('logout', () => logout(page, true));
                await delay(1000);
                result.completedCycles++;
                await snapshot('settled after logout');
                console.log(`Same-context resource sample ${cycle}, ${result.phases.at(-1).availableMiB} MiB available.`);
            }
        } finally {
            metrics.unsubscribe(record);
            lag.disable();
            result.activeDurationMs = Math.round(performance.now() - workStart);
            result.eventLoopP99Ms = lag.count ? Math.round(lag.percentile(99) / 1e6 * 10) / 10 : null;
            result.server = { jobs: samples.length, peakQueue: Math.max(0, ...samples.map(value => value.queuedJobs)),
                peakWorkers: Math.max(0, ...samples.map(value => value.activeWorkers)),
                maxQueueWaitMs: Math.round(Math.max(0, ...samples.map(value => value.queueMs))) };
        }
        clearInterval(timer);
        await delay(10_000);
        await snapshot('same context idle for ten seconds');
        if (!result.stopped) await snapshot('same context after diagnostic GC', { collect: true });
        await page.close();
        page = undefined;
        await delay(3000);
        await snapshot('browser after disposing the app context');
        result.sameDocumentDuringCycles = new Set(result.phases
            .filter(point => ['first logged-out baseline', 'unlocked after edit', 'locked', 'settled after logout'].includes(point.phase))
            .map(point => point.documentEpoch)).size === 1;
        result.complete = !result.stopped && !result.unsampledProcessPhases && result.completedCycles >= 6
            && result.activeDurationMs >= browserSoakSeconds * 1000 && result.sameDocumentDuringCycles
            && result.hostSamples.length >= 2;
    } catch (error) {
        if (error !== abortForMemory) {
            result.failureStage = stage;
            throw error;
        }
    } finally {
        clearInterval(timer);
        measureWorkflow = previousMeasure;
        try { await page?.close().catch(() => undefined); }
        finally { reader?.close(); checkpoint(); }
    }
}

async function verifyControlledPerformance(origin) {
    const resources = [];
    const latency = monitorEventLoopDelay({ resolution: 25 });
    const observedBrowserCpu = new Map();
    const metrics = channel('zerokey.secret-hash.timing');
    let repeat = 1;
    let completedRepeats = 0;
    let admissionStopped = null;
    let simultaneousUnlock = null;
    let processSamplingErrors = 0;
    let browserMemory;
    let archive;
    let failureStage;
    const minimumMiB = browserMinimumMiB;
    const mib = 1048576;
    const writeReceipt = () => writeFileSync(path.join(fixtureScratch, 'controlled-performance.json'), JSON.stringify({
        node: process.version, browser: browserVersion, provider: process.env.ZEROKEY_ARGON2_PROVIDER,
        browserEngine, browserWasm: qualifyBrowserWasm, releaseInventorySha256,
        logicalCpuCount: cpus().length, totalMemoryMiB: Math.floor(totalMemoryBytes() / mib), completedRepeats, admissionStopped,
        simultaneousUnlock, processSamplingErrors, failureStage, signupProfiles, recoveryProfiles, resetResponses: recoveryDurations,
        upgradeProfiles, resources,
    }, null, 2));

    async function snapshot() {
        const host = hostCounters();
        const point = { availableMiB: Math.floor(availableMemoryBytes() / mib), nodeRssBytes: process.memoryUsage.rss(), host };
        try {
            const { processInfo } = await connector.send('SystemInfo.getProcessInfo');
            for (const { id, cpuTime } of processInfo) observedBrowserCpu.set(id, cpuTime);
            point.browserObservedCpuMs = Math.round(1000 * [...observedBrowserCpu.values()].reduce((sum, value) => sum + value, 0));
            const memory = await browserMemory.read(processInfo);
            if (memory) Object.assign(point, memory);
            else processSamplingErrors++;
        } catch {
            processSamplingErrors++;
        }
        return point;
    }

    const stop = (phase, availableMiB) => {
        admissionStopped = { nextRepeat: repeat, phase, availableMiB, minimumMiB };
        console.log(`Host memory guard deferred ${phase} in repeat ${repeat} at ${availableMiB} MiB free.`);
    };
    const checkAdmission = phase => {
        const availableMiB = Math.floor(availableMemoryBytes() / mib);
        if (availableMiB >= minimumMiB) return true;
        stop(phase, availableMiB);
        return false;
    };
    const memoryStop = Symbol('resource admission deferred');
    const ensureAdmission = name => { if (!checkAdmission(name)) throw memoryStop; };

    try {
        if (!checkAdmission('browser workflow')) return;
        browserMemory = createBrowserMemoryReader();
        await snapshot();
        if (processSamplingErrors) return;
        measureWorkflow = async (name, operation) => {
            const before = await snapshot();
            if (name !== 'settle-after-logout-and-context-close') ensureAdmission(name);
            const points = [];
            const queue = [];
            const record = ({ queueMs, activeWorkers, queuedJobs }) => queue.push({ queueMs, activeWorkers, queuedJobs });
            let pending;
            const sample = setInterval(() => {
                if (!pending) pending = snapshot().then(point => points.push(point)).finally(() => { pending = undefined; });
            }, 1000);
            const cpu = process.cpuUsage();
            const started = performance.now();
            let passed = false;
            latency.reset();
            latency.enable();
            metrics.subscribe(record);
            try {
                const result = await operation();
                passed = true;
                return result;
            } finally {
                const wallMs = Math.round(performance.now() - started);
                const used = process.cpuUsage(cpu);
                metrics.unsubscribe(record);
                clearInterval(sample);
                latency.disable();
                await pending;
                const after = await snapshot();
                const all = [before, ...points, after];
                const peak = key => all.reduce((max, point) => Math.max(max, point[key] ?? 0), 0) || null;
                const mean = key => {
                    const values = all.map(point => point[key]).filter(Number.isFinite);
                    return values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : null;
                };
                const delta = (end, start) => end === undefined || start === undefined ? null : Math.max(0, end - start);
                const hostElapsed = after.host.total - before.host.total;
                resources.push({ repeat, name, passed, wallMs, before, after, intervalSamples: points.length,
                    minAvailableMiB: Math.min(...all.map(point => point.availableMiB)),
                    peakBrowserWorkingSetBytes: peak('browserWorkingSetBytes'),
                    peakBrowserPrivateCommitBytes: peak('browserPrivateCommitBytes'),
                    meanBrowserWorkingSetBytes: mean('browserWorkingSetBytes'),
                    meanBrowserPrivateCommitBytes: mean('browserPrivateCommitBytes'),
                    peakNodeRssBytes: peak('nodeRssBytes'), peakNodePrivateCommitBytes: peak('nodePrivateCommitBytes'),
                    browserObservedCpuMs: delta(after.browserObservedCpuMs, before.browserObservedCpuMs),
                    apiAndFixtureProcessCpuMs: Math.round((used.user + used.system) / 1000),
                    hostCpuBusyPercent: hostElapsed > 0 ? Math.round(100 * (1 - (after.host.idle - before.host.idle) / hostElapsed)) : null,
                    eventLoopDelayP99Ms: latency.count ? Math.round(latency.percentile(99) / 1e6) : null,
                    serverHashJobs: queue.length, maxServerWaitMs: queue.length ? Math.round(Math.max(...queue.map(job => job.queueMs))) : null,
                    peakServerHashWorkers: Math.max(0, ...queue.map(job => job.activeWorkers)),
                    peakServerHashQueue: Math.max(0, ...queue.map(job => job.queuedJobs)),
                });
                console.log(`${passed ? 'PASS' : 'FAIL'}: measured ${name} in repeat ${repeat} (${wallMs} ms).`);
                writeReceipt();
            }
        };

        for (; repeat <= 2; repeat++) {
            if (!checkAdmission('next account')) break;
            let initialPage, recoveredPage;
            try {
                const { page, credentials } = await register(origin, repeat);
                initialPage = page;
                if (archive) await importEncryptedBackup(page, archive);
                const title = await createNote(page);
                const factor = await measureWorkflow('mfa-enrollment', () => enrollTotp(page));
                if (repeat === 1) archive = await exportEncryptedBackup(page, title, factor);
                await measureWorkflow('vault-lock', async () => {
                    await page.click('button[aria-label="Lock vault"]');
                    await page.wait('#workspace-passphrase');
                });
                await unlock(page, credentials);
                await measureWorkflow('logout', () => logout(page, true));
                await page.close();
                initialPage = null;
                await measureWorkflow('settle-after-logout-and-context-close', () => delay(2000));
                recoveredPage = await newPage(origin);
                stage = `controlled recovery repeat ${repeat}`;
                const updated = await measureWorkflow('account-recovery', () => recoverPassphrase(recoveredPage, credentials));
                assert.equal(recoveryDurations.length, repeat, 'Each normal recovery should send exactly one reset.');
                assert.equal(recoveryDurations.at(-1).status, 200);
                await signIn(recoveredPage, updated, factor);
                await verifyNote(recoveredPage, title);
                stage = `controlled KDF upgrade repeat ${repeat}`;
                await upgradeProfile(recoveredPage, updated, factor);
                await verifyNote(recoveredPage, title);
                if (repeat === 2) {
                    stage = 'same-account two-tab unlock admission';
                    const second = await recoveredPage.newTab();
                    try { simultaneousUnlock = await checkSameAccountTabAdmission(recoveredPage, second, updated); }
                    finally { await second.close(); }
                }
                await measureWorkflow('logout', () => logout(recoveredPage, true));
                await recoveredPage.close();
                recoveredPage = null;
                await measureWorkflow('settle-after-logout-and-context-close', () => delay(2000));
                completedRepeats++;
                console.log(`PASS: controlled repeat ${repeat} recovered the vault, upgraded its KDF and signed out.`);
            } finally {
                await initialPage?.close();
                await recoveredPage?.close();
            }
        }
        if (!admissionStopped && performanceKit) {
            stage = 'standalone Recovery Kit with app contexts closed';
            const { readerPath, file, passphrase, keys } = performanceKit;
            assert.deepEqual(await readKitOffline(origin, readerPath, file, passphrase), keys);
        }
    } catch (error) {
        if (error !== memoryStop) {
            failureStage = stage;
            throw error;
        }
    } finally {
        measureWorkflow = (_name, work) => work();
        browserMemory?.close();
        writeReceipt();
    }
}

let blockedReason;
try {
    if (combinedBrowser) checkBrowserCapability(workload, browserEngine);
    const [identity] = await prisma.$queryRaw`SELECT current_database() db,current_user AS role,inet_server_port() AS port,
        host(inet_server_addr()) AS address, current_setting('unix_socket_directories') AS sockets,
        current_setting('data_directory') AS directory`;
    assert.equal(identity.db, 'kdf_profile_fixture');
    assert.equal(identity.role, 'zk_fixture');
    assert.equal(identity.port, Number(postgres.port));
    assert.equal(identity.address, '127.0.0.1');
    assert.equal(identity.sockets, '');
    assert.equal(path.resolve(identity.directory), path.resolve(process.env.ZEROKEY_PROFILE_PG_DATA));
    assert.equal(await prisma.user.count(), 0);
    if (!httpLoad && !releaseSmoke && !playwrightModule) assert.ok(existsSync(chromium));
    const registry = await initializeAccountIdentityRegistry(prisma, { apply: true });
    assert.equal(registry.applied, true);
    stage = 'isolated browser runtime role grants';
    await configureRuntimeRole();

    stage = 'isolated frontend and backend startup';
    const frontend = previewRoot ?? path.join(runtimeRelease || root, 'frontend');
    const frontendRequire = createRequire(path.join(frontend, 'package.json'));
    if (previewRoot) {
        for (const name of ['vite', '@vitejs/plugin-react', 'kimi-plugin-inspect-react']) {
            assert.ok(realpathSync(frontendRequire.resolve(name)).startsWith(path.join(frontend, 'node_modules', name) + path.sep));
        }
    }
    const { createServer: createVite, preview } = await import(pathToFileURL(frontendRequire.resolve('vite')).href);
    const { default: react } = await import(pathToFileURL(frontendRequire.resolve('@vitejs/plugin-react')).href);
    const uiPort = await freePort();
    const cacheDir = process.env.ZEROKEY_FIXTURE_VITE_CACHE_DIR || path.join(fixtureScratch, 'vite-cache');
    if (process.env.ZEROKEY_FIXTURE_VITE_CACHE_DIR) {
        const relative = path.relative(path.join(root, 'runtime'), path.resolve(cacheDir));
        assert.ok(relative && !relative.startsWith('..') && !path.isAbsolute(relative), 'Shared fixture cache must stay under runtime.');
    }
    const origin = 'http://127.0.0.1:' + uiPort;
    process.env.APP_ORIGINS = origin;
    process.env.ROOT_KEY_TARGET_WRAP_MEMORY_KIB = '66560';
    process.env.ROOT_KEY_TARGET_WRAP_ITERATIONS = '4';
    process.env.ROOT_KEY_TARGET_WRAP_PARALLELISM = '2';
    globalThis.fetch = ((originalFetch) => (url, options) => {
        if (typeof url === 'string' && /^https:\/\/api\.pwnedpasswords\.com\/range\/[A-F0-9]{5}$/.test(url)) {
            return Promise.resolve(new Response('0'.repeat(35) + ':0\n'));
        }
        if (new URL(String(url)).hostname !== '127.0.0.1') throw new Error('Unexpected fixture network request');
        return originalFetch(url, options);
    })(globalThis.fetch);
    backend = await requireRuntime('./server').startServer(0, '127.0.0.1');
    if (!backend.listening) await once(backend, 'listening');
    // Diagnostic categories only: never log SQL, subjects, hashes or requests.
    const throttle = requireRuntime('./lib/authThrottle').getAuthThrottle();
    const reserve = throttle.reserve.bind(throttle);
    throttle.reserve = async (...args) => {
        try { return await reserve(...args); }
        catch (error) {
            const code = /^(P\d{4}|[0-9A-Z]{5})$/.test(error?.code || '') ? error.code : 'unclassified';
            console.error('Fixture durable throttle failure ' + JSON.stringify({ code }));
            throw error;
        }
    };
    let dropRegistrationResponse = false;
    let dropped = 0;
    let dropRecoveryResponse = false;
    let droppedRecovery = 0;
    const requestStarted = new WeakMap();
    process.chdir(frontend);
    const proxyOptions = {
            '/api': { target: 'http://127.0.0.1:' + backend.address().port, selfHandleResponse: true,
                configure(proxy) {
                    proxy.on('proxyReq', (_upstream, req) => { requestStarted.set(req, performance.now()); });
                    proxy.on('proxyRes', (upstream, req, res) => {
                        if (req.method === 'POST' && req.url === activeRestoreProbe?.path) {
                            observeRestoreResponse(upstream, activeRestoreProbe);
                        }
                        if (req.method === 'POST' && ['/api/auth/recovery/unlock', '/api/auth/recovery/reset'].includes(req.url)) {
                            recoveryResponses.set(req.url, upstream.statusCode);
                        }
                        if (req.method === 'POST' && req.url === '/api/auth/recovery/reset') {
                            recoveryDurations.push({ status: upstream.statusCode, milliseconds: Math.round(performance.now() - requestStarted.get(req)) });
                        }
                        if (req.method === 'POST' && req.url === '/api/auth/logout' && workloadName === 'browser-session') {
                            logoutResponses.push({ status: upstream.statusCode, milliseconds: Math.round(performance.now() - requestStarted.get(req)) });
                        }
                        if (dropRecoveryResponse && req.method === 'POST'
                            && req.url === '/api/auth/recovery/reset' && upstream.statusCode === 200) {
                            dropRecoveryResponse = false;
                            droppedRecovery++;
                            upstream.resume();
                            res.writeHead(503, { 'content-type': 'application/json' });
                            res.end('{}');
                        } else if (dropRegistrationResponse && req.method === 'POST'
                            && req.url === '/api/auth/register' && upstream.statusCode === 201) {
                            dropRegistrationResponse = false;
                            dropped++;
                            upstream.resume();
                            res.writeHead(503, { 'content-type': 'application/json' });
                            res.end('{}');
                        } else {
                            res.writeHead(upstream.statusCode, upstream.headers);
                            upstream.pipe(res);
                        }
                    });
                },
            },
    };
    const listener = { host: '127.0.0.1', port: uiPort, strictPort: true, proxy: proxyOptions };
    if (releaseDist) {
        const release = await preview({
            root: frontend, configFile: path.join(frontend, 'vite.config.ts'), configLoader: 'native', envDir: false,
            build: { outDir: releaseDist }, preview: listener,
            ...(expectedReadback && { plugins: [readbackCspFixture()] }),
        });
        vite = { close: () => new Promise(resolve => {
            release.httpServer.close(resolve);
            release.httpServer.closeAllConnections();
        }) };
    } else {
        vite = await createVite({
            configFile: false, root: frontend, envDir: false, mode: qualifyBrowserWasm ? 'test' : 'crypto-noble-baseline',
            worker: { format: 'es' },
            optimizeDeps: httpLoad ? { noDiscovery: true, include: [] }
                : { include: ['@noble/hashes/argon2.js', '@noble/hashes/blake2.js'] },
            cacheDir,
            plugins: [react()],
            define: { __ZEROKEY_DOCS_PREVIEW__: false, 'import.meta.env.VITE_API_BASE_URL': '""' },
            resolve: { alias: { '@': path.join(frontend, 'src') } },
            server: { ...listener, hmr: false, fs: { allow: [
                frontend, path.resolve(frontend, '../backend/lib/vaultProfileContract.mjs'),
                path.resolve(frontend, '../crypto/policy/generated-v1.mjs'),
                path.resolve(frontend, '../backend/org/v3/organizationEnvelopePolicy.mjs'),
                path.resolve(frontend, '../backend/org/v3/organizationSignatureContract.mjs'),
            ] } },
        });
        await vite.listen();
    }
    if (releaseStage && !httpLoad) {
        stage = 'packaged frontend response and authorization checks';
        const verifier = previewRoot ? path.join(root, 'scripts/verify-local-release.mjs') : path.join(releaseStage, 'verify-local-release.mjs');
        const smoke = spawn(process.execPath, [verifier, origin, releaseDist], {
            stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true, timeout: 120_000,
        });
        let report = '';
        smoke.stdout.setEncoding('utf8');
        smoke.stdout.on('data', chunk => { report += chunk; });
        const [status] = await once(smoke, 'close');
        assert.equal(status, 0, 'Staged smoke verification failed.');
        const summary = { ...JSON.parse(report), releaseInventorySha256 };
        if (previewRoot) {
            summary.previewSource = 'aligned-tools';
            summary.runtimeLockSha256 = createHash('sha256').update(readFileSync(path.join(releaseStage, 'backend/package-lock.json'))).digest('hex');
            summary.previewLockSha256 = createHash('sha256').update(readFileSync(path.join(previewRoot, 'package-lock.json'))).digest('hex');
        }
        if (expectedReadback) {
            const document = await fetch(origin + '/login', { headers: { Accept: 'text/html' } });
            assert.equal(document.headers.get('content-security-policy'), cspPolicy);
            if (previewRoot) {
                assert.equal(document.status, 200);
                summary.releaseVariant = expectedReadback === 'rust' ? 'candidate' : 'rollback';
                summary.entryHtmlSha256 = createHash('sha256').update(Buffer.from(await document.arrayBuffer())).digest('hex');
                assert.equal(summary.entryHtmlSha256, createHash('sha256')
                    .update(readFileSync(path.join(releaseDist, 'index.html'))).digest('hex'));
            } else await document.body?.cancel();
            const cspProbe = await fetch(origin + cspPath);
            assert.equal(cspProbe.status, 200);
            assert.equal(cspProbe.headers.get('content-security-policy'), cspPolicy);
            const script = await fetch(origin + cspPath + '.js');
            assert.match(script.headers.get('content-type'), /^text\/javascript\b/);
            await Promise.all([cspProbe.body?.cancel(), script.body?.cancel()]);
            summary.readbackDocumentCspHeaders = true;
        }
        writeFileSync(path.join(fixtureScratch, 'packaged-http-smoke.json'), JSON.stringify(summary, null, 2), { flag: 'wx' });
        console.log(`PASS: ${summary.htmlRoutes} staged pages, ${summary.verifiedModuleHashes} module hashes and ${summary.protectedRoutes} protected routes.`);
    }
    const availableBeforeBrowserMiB = Math.floor(availableMemoryBytes() / 1048576);
    if (combinedBrowser) {
        stage = 'before isolated browser launch';
        if (!requireBrowserMemory()) throw new Error('Browser launch stopped at the RAM floor.');
        memoryTimer = setInterval(() => {
            if (requireBrowserMemory()) return;
            clearInterval(memoryTimer);
            browser?.close().catch(() => undefined);
            if (playwrightBrowser) playwrightClose = playwrightBrowser.close().catch(() => undefined);
        }, 200);
        memoryTimer.unref();
    }
    if (playwrightModule) {
        stage = 'isolated Playwright startup';
        const engines = await import(pathToFileURL(playwrightModule).href);
        playwrightBrowser = await engines[browserEngine].launch({
            headless: true,
            ...(browserEngine === 'chromium' && { chromiumSandbox: true }),
        });
        if (!requireBrowserMemory()) throw new Error('Browser startup stopped at the RAM floor.');
        browserVersion = playwrightBrowser.version();
        if (workload.cdp) connector = await playwrightBrowser.newBrowserCDPSession().catch(() => {
            throw new QualificationBlocked('cdp-unavailable', 'Chromium launched but its CDP resource session could not be established.');
        });
    } else if (combinedBrowser) {
        const profile = mkdtempSync(path.join(fixtureScratch, 'chromium-'));
        browser = startChromium({ executable: chromium, profile });
        connector = await browser.attach(AbortSignal.timeout(45_000));
        browserVersion = (await connector.send('Browser.getVersion')).product;
    }
    if (releaseSmoke) {
        assert.ok(releaseStage, 'HTTP-only verification requires the staged pair.');
    } else if (httpLoad) {
        stage = 'disposable login and recovery HTTP load';
        const { checkAuthHttpLoad } = await import('./postgresql-auth-http-load.mjs');
        if (sustainedSeconds) {
            const file = path.join(fixtureScratch, 'auth-http-sustained.json');
            await checkAuthHttpLoad(origin, prisma, { seconds: sustainedSeconds,
                checkpoint: report => writeFileSync(file, JSON.stringify({ ...report, releaseInventorySha256 }, null, 2)) });
        } else {
            const results = await checkAuthHttpLoad(origin, prisma);
            writeFileSync(path.join(fixtureScratch, 'auth-http-load.json'), JSON.stringify({ ...results, releaseInventorySha256 }, null, 2), { flag: 'wx' });
        }
    } else if (workloadName === 'browser-backup') {
        await verifyEncryptedBackup(origin);
        writeFileSync(path.join(fixtureScratch, 'browser-backup-result.json'), JSON.stringify({
            passed: true, browserEngine, browserVersion, releaseInventorySha256, encryptedExportAndDecryption: true,
        }, null, 2), { flag: 'wx' });
    } else if (workloadName === 'browser-session') {
        await verifyWorkspaceSession(origin);
    } else if (workloadName === 'browser-mfa-management') {
        await verifyTwoFactorManagement(origin);
    } else if (workloadName === 'browser-mfa-audit') {
        await verifyFreshMfaAudit(origin);
    } else if (comparePerformance) {
        await verifyControlledPerformance(origin);
    } else if (browserSoakSeconds) {
        await verifyBrowserMemorySoak(origin, availableBeforeBrowserMiB);
    } else if (workloadName === 'browser-unlock-capacity') {
        await verifyIndependentAccountUnlockCapacity(origin, availableBeforeBrowserMiB);
    } else {
        if (expectedReadback) {
            stage = 'browser enforcement of the readback document policy';
            const page = await newPage(origin);
            try {
                await page.open(cspPath);
                assert.equal(await waitFor(() => page.evaluate('document.body.dataset.wasmPolicy')), 'blocked');
            } finally {
                await page.close();
            }
        }
        const accounts = [];
        const restoredVersions = [];
        for (const number of [1, 2]) {
            dropRegistrationResponse = number === 2;
            const { page, credentials } = await register(origin, number);
            stage = `account ${number} encrypted note write`;
            const title = await createNote(page);
            stage = `account ${number} lock and unlock`;
            const lockStarted = performance.now();
            await page.click('button[aria-label="Lock vault"]');
            await page.wait('#workspace-passphrase');
            workflows.lock.push(Math.round(performance.now() - lockStarted));
            await unlock(page, credentials);
            await verifyNote(page, title);
            stage = `account ${number} MFA enrollment`;
            const enrollmentStarted = performance.now();
            const factor = await enrollTotp(page);
            workflows.enroll.push(Math.round(performance.now() - enrollmentStarted));
            const restoredItems = [];
            if (qualifyVaultRestore) {
                stage = `account ${number} restore fixture`;
                const listed = await api(page, '/api/vault');
                assert.equal(listed.status, 200);
                assert.equal(listed.data.length, 1);
                if (number === 1) {
                    restoredItems.push({ id: listed.data[0].id, title, text: noteText });
                } else {
                    restoredItems.push(await createHistoricalRestoreFixture(page, credentials));
                    await goToVault(page);
                    await page.click('.zk-vault-filter-trash button', 'Trash');
                    await page.click('.zk-vault-filter-home button', 'My vault');
                }
                restoredVersions.push(await verifyVaultRestore(page, restoredItems[0], factor));
            }
            stage = `account ${number} logout`;
            const logoutStarted = performance.now();
            await logout(page);
            workflows.logout.push(Math.round(performance.now() - logoutStarted));
            await page.close();
            accounts.push({ number, credentials, title, factor, restoredItems });
        }
        stage = 'two committed accounts and their registry claims';
        assert.equal(dropped, 1);
        assert.equal(await prisma.user.count(), 2);
        assert.equal(await prisma.userKdfMaterial.count(), 2);
        assert.equal(await prisma.userKeyEnvelope.count(), 2);
        await assertAccountIdentityRegistryReady(prisma);
        console.log('PASS: lost signup response reconciled with exactly two accounts, envelope pairs and identity claims.');
        // Recovery latency must be verified at the actual default server work
        // factors, not the cheaper login hashes used to set up these fixtures.
        process.env.AUTH_VERIFIER_ARGON2_MEMORY_KIB = '65536';
        process.env.AUTH_VERIFIER_ARGON2_ITERATIONS = '3';
        process.env.AUTH_VERIFIER_ARGON2_PARALLELISM = '1';
        for (const { number, credentials, title, factor, restoredItems } of accounts) {
            stage = `account ${number} fresh context MFA and note decryption`;
            const fresh = await newPage(origin);
            await signIn(fresh, credentials, factor);
            await verifyNote(fresh, title);
            for (const item of restoredItems) {
                if (item.title !== title) await verifyNote(fresh, item.title, item.text);
            }
            await logout(fresh);
            await fresh.close();
            console.log(`PASS: encrypted note ${number} opened after lock, logout and fresh-context MFA sign-in.`);

            stage = `account ${number} recovery and MFA sign-in`;
            const recover = await newPage(origin);
            dropRecoveryResponse = number === 1;
            const updated = await recoverPassphrase(recover, credentials);
            assert.equal(recoveryDurations.length, number === 1 ? 1 : 3, 'An uncertain reset must not be replayed');
            stage = `account ${number} sign in with recovered credentials`;
            await signIn(recover, updated, factor);
            stage = `account ${number} verify recovery note and envelopes`;
            await verifyNote(recover, title);
            assert.equal(await checkVault(recover, updated), true);
            console.log(`PASS: account ${number} recovered the same root and note with a new passphrase and existing MFA.`);

            stage = `account ${number} browser KDF profile upgrade`;
            await upgradeProfile(recover, updated, factor);
            await verifyNote(recover, title);
            assert.ok(await recover.evaluate('window.fixtureArgonWorkerReplies > 0'));
            await logout(recover);
            await recover.close();
            console.log(`PASS: KDF upgrade ${number} advanced the master profile and preserved recovery, root generation and item access.`);
            let finalCredentials = updated;
            if (number === 1) {
                stage = 'repeat recovery after independent KDF upgrade';
                const repeated = await newPage(origin);
                finalCredentials = await recoverPassphrase(repeated, updated);
                await signIn(repeated, finalCredentials, factor);
                await verifyNote(repeated, title);
                assert.equal(await checkVault(repeated, finalCredentials), true);
                await logout(repeated);
                await repeated.close();
                console.log('PASS: repeated recovery after KDF upgrade retained the original recovery root, item and MFA.');
            }
            stage = `account ${number} final fresh login after recovery, upgrade, lock and logout`;
            const finalPage = await newPage(origin);
            await signIn(finalPage, finalCredentials, factor);
            await verifyNote(finalPage, title);
            await logout(finalPage);
            await finalPage.close();
            console.log(`PASS: account ${number} final fresh login and note decryption after the complete lifecycle.`);
        }
        assert.equal(droppedRecovery, 1);
        assert.equal(recoveryDurations.length, 3);
        assert.ok(recoveryDurations.every(result => result.status === 200));
        if (qualifyVaultRestore) assert.deepEqual(restoredVersions, [2, 1]);
        if (!requireBrowserMemory()) throw new Error('Browser lifecycle reached the RAM floor.');
        await browser?.close();
        if (!requireBrowserMemory()) throw new Error('Browser teardown reached the RAM floor.');
        console.log('Recovery reset response evidence ' + JSON.stringify({ defaultServerProfile: true, committedResponseLost: droppedRecovery, resetResponses: recoveryDurations }));
        writeFileSync(path.join(fixtureScratch, 'browser-lifecycle-result.json'), JSON.stringify({
            passed: true, browserEngine, syntheticAccounts: 2, browserWasm: qualifyBrowserWasm, defaultRecoveryHashing: true,
            ...(releaseStage && { releaseInventorySha256, browserVersion,
                entrySha256: createHash('sha256').update(readFileSync(path.join(releaseDist, 'index.html'))).digest('hex') }),
            ...(expectedReadback && { websiteReadback: expectedReadback, documentWasmBlocked: true }),
            interruptedResetReconciled: true,
            ...(qualifyVaultRestore && { vaultRestore: { envelopeVersions: restoredVersions, decryptedAfterFreshMfa: true } }),
            ...(qualifyRecoveryKit && { encryptedAndManualSignup: true, rejectedWrongKitAndPassphrase: true,
                recoveredWithOfflineReaderKeys: true, interruptedSignupReconciled: true }),
            repeatedRecoveryAfterUpgrade: true, finalFreshMfaLoginAndDecryption: true,
            resetResponses: recoveryDurations, recoveryProfiles, workflows, completedAt: new Date().toISOString(),
        }, null, 2), { flag: 'wx' });
    }
    if (workload.receipt) {
        stage = 'qualification evidence validation';
        verifyWorkloadEvidence(workload, JSON.parse(readFileSync(path.join(fixtureScratch, workload.receipt), 'utf8')));
    }
    if (memoryStopped) throw new QualificationBlocked('memory-admission', 'The browser fixture reached the runtime RAM floor.');
} catch (error) {
    if (memoryStopped) {
        writeFileSync(path.join(fixtureScratch, 'browser-runtime-admission.json'), JSON.stringify(memoryStopped, null, 2), { flag: 'wx' });
        console.error(`Browser lifecycle stopped by the 700 MiB RAM floor at ${memoryStopped.availableMiB} MiB free.`);
    }
    if (memoryStopped) blockedReason = 'memory-admission';
    else if (error instanceof QualificationBlocked) {
        blockedReason = error.reason;
        console.error(error.message);
    } else if (stage === 'isolated Playwright startup' && browserEngine === 'chromium' && chromiumSandboxUnavailable(error)) {
        blockedReason = 'chromium-sandbox-unavailable';
        console.error('Sandboxed Chromium could not start. Retry on a supported host with working user namespaces.');
    }
    const location = /postgresql-browser-lifecycle\.mjs:(\d+):\d+/.exec(String(error?.stack || ''));
    console.error('Browser lifecycle stopped at ' + stage + (location ? ' (line ' + location[1] + ')' : '') + '.');
    process.exitCode = blockedReason ? 2 : 1;
} finally {
    clearInterval(memoryTimer);
    const cleanup = await Promise.allSettled([
        Promise.resolve().then(() => browser?.close()),
        Promise.resolve().then(() => playwrightClose ?? playwrightBrowser?.close()),
        Promise.resolve().then(() => vite?.close()),
        backend && new Promise((resolve, reject) => {
            backend.close(error => error ? reject(error) : resolve());
            backend.closeAllConnections();
        }),
    ]);
    cleanup.push(...await Promise.allSettled([
        Promise.resolve().then(() => runtimePrisma?.$disconnect()),
        Promise.resolve().then(() => prisma.$disconnect()),
    ]));
    if (cleanup.some(result => result.status === 'rejected')) {
        console.error('Fixture cleanup did not complete.');
        process.exitCode = 1;
    }
    if (process.exitCode) writeFileSync(path.join(fixtureScratch, 'browser-runtime-result.json'), JSON.stringify({
        workload: workloadName, engine: combinedBrowser ? browserEngine : null, stage, releaseInventorySha256,
        status: process.exitCode === 2 ? 'blocked' : 'failed', reason: blockedReason,
    }, null, 2), { flag: 'wx' });
}
