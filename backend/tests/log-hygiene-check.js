const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT_DIR = path.join(__dirname, '..', '..');
const BACKEND_SCAN_TARGETS = [
    path.join(ROOT_DIR, 'backend', 'routes'),
    path.join(ROOT_DIR, 'backend', 'middleware'),
    path.join(ROOT_DIR, 'backend', 'lib'),
];
const FRONTEND_SCAN_TARGET = path.join(ROOT_DIR, 'frontend', 'src');

const CODE_FILE_EXTENSIONS = new Set(['.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx']);

function walkFiles(rootDir, accumulator = []) {
    const entries = fs.readdirSync(rootDir, { withFileTypes: true });
    for (const entry of entries) {
        const fullPath = path.join(rootDir, entry.name);
        if (entry.isDirectory()) {
            walkFiles(fullPath, accumulator);
            continue;
        }
        if (CODE_FILE_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
            accumulator.push(fullPath);
        }
    }
    return accumulator;
}

function scanLines(filePath, lines, findings) {
    lines.forEach((line, index) => {
        const lineNo = index + 1;
        const trimmed = line.trim();
        if (trimmed.startsWith('//')) return;

        if (/console\.(log|info|warn|error)\s*\([^)]*req\.body/i.test(line)) {
            findings.push({
                filePath,
                lineNo,
                reason: 'Direct req.body logging detected.',
            });
        }

        if (/console\.(log|info|warn|error)\s*\([^)]*JSON\.stringify\(\s*req\.body/i.test(line)) {
            findings.push({
                filePath,
                lineNo,
                reason: 'JSON.stringify(req.body) logging detected.',
            });
        }

        if (
            /frontend[\\/]src|backend[\\/]routes[\\/]admin\.js/i.test(filePath)
            && /console\.(log|info|warn|error)\s*\([^)]*,\s*(err|error)\b/i.test(line)
        ) {
            findings.push({
                filePath,
                lineNo,
                reason: 'Console logging with raw error object detected.',
            });
        }
    });
}

function formatFinding(entry) {
    return `${path.relative(ROOT_DIR, entry.filePath)}:${entry.lineNo} ${entry.reason}`;
}

function run() {
    const findings = [];
    const files = [
        ...BACKEND_SCAN_TARGETS.flatMap((target) => walkFiles(target)),
        ...walkFiles(FRONTEND_SCAN_TARGET),
    ];

    files.forEach((filePath) => {
        const raw = fs.readFileSync(filePath, 'utf8');
        scanLines(filePath, raw.split(/\r?\n/), findings);
    });

    assert.equal(
        findings.length,
        0,
        `Log hygiene violations found:\n${findings.map(formatFinding).join('\n')}`
    );

    console.log('PASS: log hygiene scan verified (no raw secret-prone logging patterns).');
}

run();
