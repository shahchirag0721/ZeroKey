const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const { parseArgs } = require('node:util');

function standardTestFiles() {
    const [guard, ...commands] = require('../package.json').scripts['test:internal:suites'].split(' && ');
    if (!guard.includes('assertDisposableSqliteTarget()')) throw new Error('Missing standard suite fixture attestation.');
    const files = commands.map(command => /^node (tests\/[a-z0-9-]+\.js)$/.exec(command)?.[1]);
    if (!files.length || files.some(file => !file) || new Set(files).size !== files.length) {
        throw new Error('The standard backend suite contains an unsupported or repeated command.');
    }
    return files;
}

const caseTimeoutMs = file => file === 'tests/vault-encryption-check.js' ? 300_000 : 120_000;

function runCase(file) {
    const started = performance.now();
    const script = path.join(__dirname, 'run-disposable-sqlite.js');
    return new Promise(resolve => {
        const child = spawn(process.execPath, [script, 'backend-case', file], {
            cwd: path.resolve(__dirname, '..'), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], timeout: caseTimeoutMs(file) + 60_000,
        });
        let diagnostic = '';
        const capture = chunk => { diagnostic = (diagnostic + chunk.toString()).slice(-32_000); };
        child.stdout.on('data', capture);
        child.stderr.on('data', capture);
        let spawnFailed = false;
        child.once('error', () => { spawnFailed = true; });
        child.once('close', (exitCode, signal) => {
            // Record locations and status codes only. Fixtures may emit ephemeral login material on failure.
            const match = /[\\/]tests[\\/]([a-z0-9-]+\.js):(\d+):\d+/.exec(diagnostic);
            const status = /\b([45]\d\d) !== (\d{3})\b/.exec(diagnostic);
            const failure = spawnFailed ? 'fixture-launch' : signal || diagnostic.includes('Disposable SQLite command timed out.') ? 'interrupted-or-timeout'
                : exitCode === 0 ? null : /AssertionError|ERR_ASSERTION/.test(diagnostic) ? 'assertion' : 'test-or-fixture-error';
            resolve({ file, passed: !failure, failure, durationMs: Math.round(performance.now() - started),
                location: match ? `${match[1]}:${match[2]}` : null,
                actualStatus: status ? Number(status[1]) : null, expectedStatus: status ? Number(status[2]) : null });
        });
    });
}

async function main() {
    const { values } = parseArgs({ options: {
        report: { type: 'string' }, workers: { type: 'string', default: '2' }, case: { type: 'string', multiple: true },
    } });
    const workers = Number(values.workers);
    if (!Number.isInteger(workers) || workers < 1 || workers > 4) throw new Error('Choose one to four disposable test workers.');
    const standard = standardTestFiles();
    const selected = new Set(values.case || standard);
    if ([...selected].some(file => !standard.includes(file))) throw new Error('Selected command is outside the standard backend suite.');
    const files = standard.filter(file => selected.has(file));
    try {
        const Database = require('better-sqlite3');
        new Database(':memory:').close();
    } catch (error) {
        if (error.code !== 'ERR_DLOPEN_FAILED' || !/NODE_MODULE_VERSION/.test(error.message)) throw error;
        const report = {
            fixture: 'separate-attested-sqlite-per-command', node: process.version, nodeModuleAbi: Number(process.versions.modules),
            total: files.length, executed: 0, passed: 0, failed: 0, blocked: files.length,
            cases: files.map(file => ({ file, status: 'blocked', reason: 'sqlite-native-addon-abi' })),
        };
        if (values.report) fs.writeFileSync(path.resolve(values.report), JSON.stringify(report, null, 2) + '\n');
        console.error(`SQLite regression blocked for ${process.version} (ABI ${process.versions.modules}). Use the Node installation that matches the installed SQLite addon.`);
        process.exitCode = 2;
        return;
    }
    const cases = [];
    let next = 0;
    async function worker() {
        while (next < files.length) {
            const index = next++;
            const result = await runCase(files[index]);
            cases[index] = result;
            console.log(`${result.passed ? 'PASS' : 'FAIL'} ${result.file}${result.location ? ' ' + result.location : ''}`);
        }
    }
    await Promise.all(Array.from({ length: workers }, worker));
    const passed = cases.filter(result => result.passed).length;
    const report = { fixture: 'separate-attested-sqlite-per-command', completeSuite: files.length === standard.length,
        node: process.version, nodeModuleAbi: Number(process.versions.modules),
        argon2Provider: process.env.ZEROKEY_ARGON2_PROVIDER ?? 'noble',
        total: cases.length, executed: cases.length, passed, failed: cases.length - passed, blocked: 0, cases };
    if (values.report) fs.writeFileSync(path.resolve(values.report), JSON.stringify(report, null, 2) + '\n');
    console.log(`${passed}/${cases.length} backend commands passed. ${report.failed} failed.`);
    if (report.failed) process.exitCode = 1;
}

if (require.main === module) main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
});

module.exports = { standardTestFiles, caseTimeoutMs };
