// Local PostgreSQL-only comparison on top of a reviewed generated runtime.
// Both input and output are pinned. No version resolution, npm scripts or production edits.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { generatedGraphs } from './m02-generated-runtime.mjs';

export const postgresGraphs = Object.freeze({
    '7.4.2': Object.freeze({
        manifestSHA256: '0686e25d8034549aed9540c266f9f7415581d14f5951775fd4ea2a162fb407c3',
        lockSHA256: 'ed686bc1fafb4677db967d765945eb30f44cfc55e7cdc51bfe2df6e6b677663d',
        installedWindows: 92,
    }),
    '7.10.1': Object.freeze({
        manifestSHA256: '55bf71429036a1ddfd5c53255973ea6a942a18fab27d3aa4ad480cac59c0ab2b',
        lockSHA256: '0e6601d918aaf5c54325a26d26c01c0f4cc79b99d543e1cca720e0a7a9f2f6c2',
        installedWindows: 95,
    }),
});

const sqlite = ['@prisma/adapter-better-sqlite3', 'better-sqlite3'];
const hash = data => createHash('sha256').update(data).digest('hex');
const fields = [['package.json', 'manifestSHA256'], ['package-lock.json', 'lockSHA256']];

export function postgresFiles(inputs, version) {
    assert.ok(Object.hasOwn(postgresGraphs, version), 'Unreviewed PostgreSQL runtime.');
    for (const [file, field] of fields) {
        assert.equal(hash(inputs[file]), generatedGraphs[version][field], 'Unexpected generated input: ' + file);
    }
    const manifest = JSON.parse(inputs['package.json']);
    const lock = JSON.parse(inputs['package-lock.json']);
    for (const name of sqlite) delete manifest.dependencies[name];
    lock.packages[''].dependencies = manifest.dependencies;
    // Reviewed SQLite-only closure for both pinned locks. Shared packages stay byte-for-byte identical.
    const removed = [...sqlite, 'base64-js', 'bindings', 'bl', 'buffer', 'chownr', 'decompress-response',
        'deep-extend', 'detect-libc', 'end-of-stream', 'expand-template', 'file-uri-to-path', 'fs-constants',
        'github-from-package', 'ieee754', 'ini', 'mimic-response', 'minimist', 'mkdirp-classic', 'napi-build-utils',
        'node-abi', 'prebuild-install', 'pump', 'rc', 'readable-stream', 'safe-buffer', 'semver', 'simple-concat',
        'simple-get', 'string_decoder', 'strip-json-comments', 'tar-fs', 'tar-stream', 'tunnel-agent', 'util-deprecate'];
    for (const name of removed) {
        const key = 'node_modules/' + name;
        assert.ok(Object.hasOwn(lock.packages, key));
        delete lock.packages[key];
    }
    const output = {};
    for (const [file, field] of fields) {
        const data = file === 'package.json' ? manifest : lock;
        output[file] = Buffer.from(JSON.stringify(data, null, 2) + '\n');
        assert.equal(hash(output[file]), postgresGraphs[version][field], 'Unexpected PostgreSQL output: ' + file);
    }
    return output;
}

export function verifyPostgresOnly(api) {
    assert.ok(!existsSync(join(api, 'prisma/generated-client')), 'Unexpected SQLite client.');
    for (const source of ['prisma/client.js', 'lib/authThrottle.js', 'lib/disposableTestDatabase.js',
        'lib/protectedDatabaseBackup.js', 'tests/fixtures/m02-target.js']) {
        const local = createRequire(join(api, source));
        for (const name of sqlite) {
            assert.throws(() => local.resolve(name), { code: 'MODULE_NOT_FOUND' }, 'SQLite dependency visible from ' + source);
        }
    }
}
