import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import sqliteFixture from '../backend/tests/fixtures/m02-projected-sqlite.cjs';
import { verifyGeneratedClient, verifyWebHeaders } from './m02-aligned-package.mjs';

function fixture(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'zk-pair-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const put = (name, data = 'fixture') => {
    const path = join(root, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, data);
  };
  return { root, put };
}

test('generated client includes the full compiler, runtime and matching schema input', t => {
  const { root, put } = fixture(t);
  const client = '/prisma/generated-postgresql-client/';
  const check = () => verifyGeneratedClient(root, join(root, 'build'), join(root, 'api'));
  put('backend/prisma/schema.prisma');
  for (const dir of ['backend', 'build']) put(dir + '/prisma/postgresql/schema.prisma');
  for (const dir of ['build', 'api']) {
    for (const name of ['index.js', 'package.json', 'schema.prisma', 'runtime/client.js',
      'query_compiler_fast_bg.js', 'query_compiler_fast_bg.wasm', 'query_compiler_fast_bg.wasm-base64.js']) {
      put(dir + client + name);
    }
  }
  check();
  put('build' + client + 'runtime/new.js');
  assert.throws(check, /file list mismatch/);
  put('api' + client + 'runtime/new.js');
  put('api' + client + 'query_compiler_fast_bg.wasm', 'changed');
  assert.throws(check, /file mismatch/);
  put('api' + client + 'query_compiler_fast_bg.wasm');
  put('build/prisma/postgresql/schema.prisma', 'changed');
  assert.throws(check, /schema drift/);
});

test('header targets and mappings must match all reviewed sources', t => {
  const { root, put } = fixture(t);
  const artifacts = [
    { source: 'deploy/security-headers/netlify/_headers', target: '_headers' },
    { source: 'deploy/security-headers/cloudflare/response-headers-template.json', target: 'cloudflare-response-headers-template.json' },
    { source: 'vercel.json', target: 'vercel.json' },
  ];
  const save = () => put('dist/security-headers-artifacts.json', JSON.stringify({ artifacts }));
  const check = () => verifyWebHeaders(root, join(root, 'dist'));
  for (const { source, target } of artifacts) {
    put('frontend/' + source);
    put('dist/' + target);
  }
  save();
  check();
  for (const { target } of artifacts) {
    put('dist/' + target, 'changed');
    assert.throws(check, /Header mismatch/);
    put('dist/' + target);
  }
  artifacts[0].source = '../invalid';
  save();
  assert.throws(check, /mapping mismatch/);
});

test('identical stale generated schemas fail even when the trees match', t => {
  const { root, put } = fixture(t);
  const check = () => verifyGeneratedClient(root, join(root, 'build'), join(root, 'api'));
  put('backend/prisma/schema.prisma', 'provider = "sqlite"\nvalue   String @default("a  b")');
  for (const dir of ['backend', 'build']) {
    put(dir + '/prisma/postgresql/schema.prisma', 'provider = "postgresql"\nvalue   String @default("a  b")');
  }
  for (const dir of ['build', 'api']) {
    for (const name of ['index.js', 'package.json', 'runtime/client.js', 'query_compiler_fast_bg.js',
      'query_compiler_fast_bg.wasm', 'query_compiler_fast_bg.wasm-base64.js']) {
      put(dir + '/prisma/generated-postgresql-client/' + name);
    }
  }
  function writeSchemas(value) {
    for (const dir of ['build', 'api']) {
      put(dir + '/prisma/generated-postgresql-client/schema.prisma', 'provider = "postgresql"\r\n\r\nvalue String @default("' + value + '")');
    }
  }
  writeSchemas('a  b');
  check();
  writeSchemas('a b');
  assert.throws(check, /Generated schema differs/);
});

test('SQLite client must match the canonical schema and contain no nested dependencies', t => {
  const { root, put } = fixture(t);
  const client = '/prisma/generated-client/';
  const check = provider => verifyGeneratedClient(root, join(root, 'build'), join(root, 'api'), provider);
  for (const dir of ['backend', 'build']) put(dir + '/prisma/schema.prisma');
  for (const dir of ['build', 'api']) {
    for (const name of ['index.js', 'package.json', 'schema.prisma', 'runtime/client.js',
      'query_compiler_fast_bg.js', 'query_compiler_fast_bg.wasm', 'query_compiler_fast_bg.wasm-base64.js']) {
      put(dir + client + name);
    }
  }
  check('sqlite');
  assert.throws(() => check('other'), /provider/);
  put('build/prisma/schema.prisma', 'changed');
  assert.throws(() => check('sqlite'), /schema drift/);
  put('build/prisma/schema.prisma');
  for (const dir of ['build', 'api']) put(dir + client + 'runtime/node_modules/extra/index.js');
  assert.throws(() => check('sqlite'), /Nested modules/);
});

test('projected SQLite rejects arbitrary SQL, a checkout path and an extra binding', t => {
  const { root, put } = fixture(t);
  const file = 'backend/prisma/m02-fixture.sql';
  put(file, 'SELECT 1;');
  assert.throws(() => sqliteFixture.reviewedSql(join(root, file)), /Unreviewed/);
  assert.throws(() => sqliteFixture.verifyBinding(join(root, 'backend')), /match/);
  if (process.platform !== 'win32' || process.arch !== 'x64' || process.version !== 'v22.18.0') return;
  const api = 'runtime/m02-api-runtime-temp/backend';
  const pkg = api + '/node_modules/better-sqlite3/';
  put(pkg + 'package.json', JSON.stringify({ version: '12.6.2' }));
  put(pkg + 'build/Release/better_sqlite3.node');
  const check = () => sqliteFixture.verifyBinding(join(root, api));
  assert.throws(check, /binding drift/);
  put(pkg + 'build/better_sqlite3.node.js');
  assert.throws(check, /deep-equal/);
});
