// Test fixtures only. These artifacts were qualified together in ALIGNED_QUALIFICATION.md.
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const { basename, dirname, join } = require('node:path');

const schemaSHA256 = 'f7bcbb8fbbd3f79f92c48b9698ec65206ca168cf69ef11cf3e021095fad29967';
const ddlSHA256 = 'c2c15580e75623d77245d967fb9ae333fc4fe2be72adbad3f307f9b4584574b3';
const bindingSHA256 = 'f83faac0db0c2737b259073402d83e05eafdde7ff046582ecee280a66056586e';
const digest = data => createHash('sha256').update(data).digest('hex');
const ddlPath = api => join(api, 'prisma/m02-fixture.sql');
const driver = api => join(api, 'node_modules/better-sqlite3');
const binding = api => join(driver(api), 'build/Release/better_sqlite3.node');

function bytes(file) {
    assert.equal(fs.realpathSync(file), file);
    assert.ok(fs.lstatSync(file).isFile());
    return fs.readFileSync(file);
}

function reviewedSql(file) {
    const sql = bytes(file).toString('utf8').replace(/\r\n/g, '\n').trim();
    assert.equal(digest(sql), ddlSHA256, 'Unreviewed SQLite fixture SQL.');
    return sql;
}

function assertStage(api) {
    assert.equal(basename(api), 'backend');
    assert.match(basename(dirname(api)), /^m02-api-runtime-[a-zA-Z0-9]+$/);
    assert.equal(basename(dirname(dirname(api))), 'runtime');
    assert.equal(fs.realpathSync(api), api);
}

function stageSchema(root, aligned, api, create) {
    assertStage(api);
    assert.equal(digest(bytes(join(root, 'backend/prisma/schema.prisma'))), schemaSHA256, 'SQLite schema drift.');
    const files = fs.readdirSync(aligned).filter(name => /^sqlite-new-[\da-f-]{36}\.sql$/.test(name));
    assert.equal(files.length, 1, 'Expected one reviewed SQLite diff.');
    const sql = reviewedSql(join(aligned, files[0]));
    if (create) fs.writeFileSync(ddlPath(api), sql, { flag: 'wx' });
    reviewedSql(ddlPath(api));
    return ddlSHA256;
}

function checkPlatform() {
    assert.deepEqual([process.platform, process.arch, process.versions.modules], ['win32', 'x64', '127']);
    assert.equal(process.version, 'v22.18.0');
}

function reviewedBinding(source) {
    checkPlatform();
    const data = bytes(binding(source));
    assert.equal(digest(data), bindingSHA256, 'Unexpected SQLite binding.');
    return data;
}

function installBinding(source, api) {
    assertStage(api);
    const data = reviewedBinding(source);
    // Stage only into a fresh script-free installation. Never replace an existing build.
    const parent = driver(api);
    assert.equal(fs.realpathSync(parent), parent);
    fs.mkdirSync(join(parent, 'build'));
    fs.mkdirSync(join(parent, 'build/Release'));
    fs.writeFileSync(binding(api), data, { flag: 'wx' });
}

function verifyBinding(api) {
    assertStage(api);
    checkPlatform();
    const dir = driver(api);
    assert.equal(JSON.parse(bytes(join(dir, 'package.json'))).version, '12.6.2');
    assert.deepEqual(fs.readdirSync(join(dir, 'build')), ['Release']);
    assert.deepEqual(fs.readdirSync(join(dir, 'build/Release')), ['better_sqlite3.node']);
    assert.equal(digest(bytes(binding(api))), bindingSHA256, 'SQLite binding drift.');
    const local = createRequire(join(api, 'package.json'));
    assert.equal(local.resolve('better-sqlite3'), join(dir, 'lib/index.js'));
    const fromDriver = createRequire(join(dir, 'lib/database.js'));
    assert.equal(fromDriver.resolve('bindings'), join(api, 'node_modules/bindings/bindings.js'));
    const selected = fromDriver('bindings')({ module_root: dir, bindings: 'better_sqlite3.node', path: true });
    assert.equal(selected, binding(api));
    return bindingSHA256;
}

module.exports = { reviewedBinding, installBinding, reviewedSql, stageSchema, verifyBinding, ddlPath };
