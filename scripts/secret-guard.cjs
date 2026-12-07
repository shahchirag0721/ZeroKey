const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { parseEnv } = require('node:util');
const { configuredCredentialValues } = require('../backend/lib/secretSecurity');

const root = path.resolve(__dirname, '..');
const MAX_BYTES = 64 * 1024 * 1024;
const CONTEXTS = [root, path.join(root, 'backend'), path.join(root, 'frontend')];

function configuredSecrets() {
    const values = new Set(configuredCredentialValues());
    for (const directory of CONTEXTS) {
        for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
            if (!entry.isFile() || !/^\.env(?:\.|$)/.test(entry.name) || /\.(?:example|sample|template)(?:\.|$)/.test(entry.name)) continue;
            const envFile = path.join(directory, entry.name);
            if (fs.statSync(envFile).size > MAX_BYTES) throw new Error('Environment input exceeds scan limit.');
            for (const value of configuredCredentialValues(parseEnv(fs.readFileSync(envFile, 'utf8')))) values.add(value);
        }
    }
    return [...values].map(value => Buffer.from(value, 'utf8'));
}

function git(args) {
    const result = spawnSync('git', ['-C', root, ...args], { maxBuffer: MAX_BYTES, windowsHide: true });
    if (result.status !== 0) throw new Error('Could not read Git inventory.');
    return result.stdout;
}

function report(label, match) {
    // Paths originating in Git and artifacts may themselves contain credential text.
    console.error('[secret-guard] ' + label + ' in inspected entry ' + match + '.');
}

function scan(mode, directory, secrets) {
    let failed = false;
    let inspected = 0;
    function check(name, buffer) {
        inspected += 1;
        if (secrets.some(secret => buffer.includes(secret) || Buffer.from(name).includes(secret))) {
            report('Configured credential match', inspected);
            failed = true;
        }
    }
    if (mode === 'bundle' || mode === 'logs') {
        function walk(current) {
            for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
                const filename = path.join(current, entry.name);
                if (mode === 'logs' && (entry.isSymbolicLink() || ['.git', 'node_modules'].includes(entry.name))) continue;
                if (entry.isSymbolicLink()) throw new Error('Artifact symlink is not permitted.');
                if (entry.isDirectory()) walk(filename);
                else if (entry.isFile()) {
                    if (mode === 'logs' && !/\.(?:log|ndjson)(?:\.\d+)?$/i.test(entry.name)) continue;
                    if (entry.name.endsWith('.map')) {
                        report('Public source map', inspected + 1);
                        failed = true;
                    }
                    if (fs.statSync(filename).size > MAX_BYTES) throw new Error('Artifact exceeds scan limit.');
                    check(filename, fs.readFileSync(filename));
                }
            }
        }
        walk(directory);
    } else {
        const args = mode === 'staged' ? ['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z']
            : ['ls-files', '--cached', '--others', '--exclude-standard', '-z'];
        for (const name of new Set(git(args).toString('utf8').split('\0').filter(Boolean))) {
            if (/(?:^|\/)(?:\.env(?:\.[^/]+)?|[^/]+\.(?:key|pfx|p12|sqlite3?|dump|db|pem))$/i.test(name)
                && !/(?:^|\/)\.env(?:\.[^/]+)?\.(?:example|sample|template)$/i.test(name)) {
                report('Protected configuration or data file', inspected + 1);
                failed = true;
            }
            if (mode === 'staged') {
                // Git resolves this blob from the index, including partially staged files.
                check(name, git(['cat-file', 'blob', ':' + name]));
            } else {
                const full = path.join(root, name);
                if (fs.existsSync(full)) {
                    const info = fs.lstatSync(full);
                    if (info.isSymbolicLink()) { check(name, Buffer.from(fs.readlinkSync(full))); continue; }
                    if (!info.isFile() || info.size > MAX_BYTES) throw new Error('Source entry exceeds scan limit or cannot be read safely.');
                    check(name, fs.readFileSync(full));
                }
            }
        }
    }
    console.log('[secret-guard] Scanned ' + inspected + ' ' + mode + ' entries.');
    return failed ? 1 : 0;
}

try {
    const [mode, directory] = process.argv.slice(2);
    if (!['source', 'staged', 'bundle', 'logs'].includes(mode) || (['bundle', 'logs'].includes(mode) && !directory)) throw new Error();
    process.exitCode = scan(mode, directory, configuredSecrets());
} catch {
    console.error('[secret-guard] Scan could not finish.');
    process.exitCode = 2;
}
