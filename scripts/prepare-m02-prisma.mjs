// Stage candidate inputs or generated clients into a disposable aligned tree. No database URL is needed.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { constants, copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, statSync, readdirSync } from 'node:fs';
import { dirname, basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import sqliteFixture from '../backend/tests/fixtures/m02-projected-sqlite.cjs';
import { retainedInputs } from './m02-retained-locks.mjs';

const root = realpathSync(fileURLToPath(new URL('..', import.meta.url)));
const home = realpathSync(process.argv[2]);
const mode = process.argv[3];
assert.equal(dirname(home), join(root, 'runtime'));
assert.match(basename(home), /^m02-aligned-[a-zA-Z0-9]+$/);
assert.ok(['inputs', 'clients'].includes(mode));
const source = join(root, 'backend');
const tools = join(home, 'backend');
const runtime = join(home, 'runtime-backend');
const read = file => JSON.parse(readFileSync(file));
const hash = file => createHash('sha256').update(readFileSync(file)).digest('hex');
const evidence = join(root, 'docs/security/zerokey-v2-milestone-02');
const spec = read(join(evidence, 'aligned-lock-delta.json')).backend;
const projection = read(join(evidence, 'ALIGNED_RESULTS.json')).graphs['runtime-backend'];
const retained = retainedInputs(root, 'backend');
for (const file of ['package.json', 'package-lock.json']) {
    assert.equal(createHash('sha256').update(retained[file]).digest('hex'), spec[file].before);
    assert.equal(hash(join(tools, file)), spec[file].after);
}
assert.equal(realpathSync(tools), tools);
assert.equal(realpathSync(runtime), runtime);
for (const [name, digest] of [['package.json', projection.manifestSHA256],
    ['package-lock.json', projection.lockSHA256]]) {
    const file = join(runtime, name);
    assert.equal(realpathSync(file), file);
    assert.equal(hash(file), digest, 'Unexpected aligned runtime input: ' + name);
}
assert.ok(!existsSync(join(runtime, 'node_modules/prisma')));
function copy(from, to) {
    assert.equal(realpathSync(from), from);
    if (statSync(from).isDirectory()) {
        for (const entry of readdirSync(from)) copy(join(from, entry), join(to, entry));
        return;
    }
    assert.ok(statSync(from).isFile());
    mkdirSync(dirname(to), { recursive: true });
    assert.equal(realpathSync(dirname(to)), dirname(to));
    if (existsSync(to)) {
        assert.equal(realpathSync(to), to);
        assert.equal(hash(to), hash(from), 'Existing output differs, use a fresh candidate.');
    } else copyFileSync(from, to, constants.COPYFILE_EXCL);
}

if (mode === 'inputs') {
    sqliteFixture.reviewedBinding(source);
    for (const file of ['prisma/schema.prisma', 'prisma/databaseUrl.js', 'prisma/client.js',
        'prisma.config.ts', 'prisma.generate.config.ts', 'prisma.postgresql.config.ts',
        'scripts/generate-postgresql-client.js', 'lib/secretSecurity.js', 'lib/securityAlertSigning.js']) {
        copy(join(source, file), join(tools, file));
        if (/^(prisma|lib)\//.test(file)) copy(join(source, file), join(runtime, file));
    }
    const name = 'node_modules/better-sqlite3';
    const original = read(join(source, 'package-lock.json')).packages[name];
    const installed = read(join(runtime, 'node_modules/.package-lock.json')).packages[name];
    assert.equal(installed.integrity, original.integrity);
    assert.equal(installed.version, read(join(source, name, 'package.json')).version);
    const native = join(name, 'build/Release/better_sqlite3.node');
    copy(join(source, native), join(runtime, native));
    sqliteFixture.reviewedBinding(runtime);
    console.log('Local SQLite binding SHA-256', hash(join(runtime, native)));
} else {
    for (const dir of ['generated-client', 'generated-postgresql-client', 'postgresql']) {
        copy(join(tools, 'prisma', dir), join(runtime, 'prisma', dir));
    }
    for (const schema of ['schema.prisma', 'postgresql/schema.prisma']) {
        assert.equal(hash(join(runtime, 'prisma', schema)), hash(join(source, 'prisma', schema)));
    }
}
console.log('Verified candidate', mode);
