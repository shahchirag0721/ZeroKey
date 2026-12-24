// Local qualification only. Preview and verification tools stay outside this package.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { verifyPgDriver } from './m02-pg-compat.mjs';
import { verifyInstalledTree } from './m02-installed-tree.mjs';

const hash = path => {
  assert.equal(realpathSync(path), path);
  assert.ok(lstatSync(path).isFile());
  return createHash('sha256').update(readFileSync(path)).digest('hex');
};

// The inventory attests the staged bytes. Check their inputs independently too.
export function verifyGeneratedClient(root, build, api, provider = 'postgresql') {
  assert.ok(['postgresql', 'sqlite'].includes(provider), 'Unexpected client provider.');
  const sqlite = provider === 'sqlite';
  const schema = sqlite ? 'prisma/schema.prisma' : 'prisma/postgresql/schema.prisma';
  const input = join(build, schema);
  assert.equal(hash(input), hash(join(root, 'backend', schema)), 'Generation schema drift.');
  // Mirror the two substitutions in backend/scripts/generate-postgresql-client.js.
  const canonical = readFileSync(join(root, 'backend/prisma/schema.prisma'), 'utf8');
  const expected = sqlite ? canonical : canonical
    .replace('provider = "sqlite"', 'provider = "postgresql"')
    .replace('output     = "./generated-client"', 'output     = "../generated-postgresql-client"');
  assert.ok(readFileSync(input, 'utf8') === expected, 'Generation input differs from canonical schema.');
  const generated = sqlite ? 'prisma/generated-client' : 'prisma/generated-postgresql-client';
  const source = join(build, generated);
  const target = join(api, generated);
  function compare(from, to) {
    for (const dir of [from, to]) {
      assert.equal(realpathSync(dir), dir);
      assert.ok(lstatSync(dir).isDirectory());
    }
    const files = readdirSync(from).sort();
    assert.deepEqual(readdirSync(to).sort(), files, 'Generated file list mismatch.');
    for (const file of files) {
      assert.notEqual(file.toLowerCase(), 'node_modules', 'Nested modules in generated client.');
      const a = join(from, file);
      const b = join(to, file);
      if (lstatSync(a).isDirectory()) compare(a, b);
      else assert.equal(hash(a), hash(b), 'Generated file mismatch: ' + file);
    }
  }
  for (const file of ['index.js', 'package.json', 'schema.prisma', 'runtime/client.js',
    'query_compiler_fast_bg.js', 'query_compiler_fast_bg.wasm', 'query_compiler_fast_bg.wasm-base64.js']) {
    assert.ok(lstatSync(join(source, file)).isFile());
  }
  compare(source, target);
  // Prisma realigns columns and blank lines. Preserve token boundaries and quoted strings.
  const formatted = text => text.split(/\r?\n/).map(line => line.trim()
    .replace(/"(?:[^"\\]|\\.)*"|[ \t]+/g, token => token.startsWith('"') ? token : ' '))
    .filter(Boolean).join('\n');
  assert.ok(formatted(readFileSync(join(source, 'schema.prisma'), 'utf8')) === formatted(expected),
    'Generated schema differs from generation input.');
}

const headers = [
  ['deploy/security-headers/netlify/_headers', '_headers'],
  ['deploy/security-headers/cloudflare/response-headers-template.json', 'cloudflare-response-headers-template.json'],
  ['vercel.json', 'vercel.json'],
];

export function verifyWebHeaders(root, dist) {
  const path = join(dist, 'security-headers-artifacts.json');
  assert.equal(realpathSync(path), path);
  const { artifacts } = JSON.parse(readFileSync(path));
  assert.deepEqual(artifacts.map(({ source, target }) => [source, target]), headers, 'Header mapping mismatch.');
  for (const [source, target] of headers) {
    assert.equal(hash(join(dist, target)), hash(join(root, 'frontend', source)), 'Header mismatch: ' + target);
  }
}

export function alignedInputs(root, input, stage) {
  const home = realpathSync(input);
  assert.equal(home, resolve(input));
  assert.equal(dirname(home), join(root, 'runtime'));
  assert.match(basename(home), /^m02-aligned-[a-zA-Z0-9]+$/);
  assert.equal(dirname(stage), dirname(home));
  assert.match(basename(stage), /^m02-local-stage-[a-zA-Z0-9-]+$/);
  const record = JSON.parse(readFileSync(join(root, 'docs/security/zerokey-v2-milestone-02/ALIGNED_RESULTS.json')));
  const api = join(home, 'runtime-backend');
  const graph = record.graphs['runtime-backend'];

  function verifyGraph(dir, expected) {
    assert.equal(hash(join(dir, 'package.json')), expected.manifestSHA256, 'Manifest differs from reviewed graph.');
    assert.equal(hash(join(dir, 'package-lock.json')), expected.lockSHA256, 'Lock differs from reviewed graph.');
  }
  for (const name of ['backend', 'frontend', 'runtime-backend']) {
    verifyGraph(join(home, name), record.graphs[name]);
  }
  const checkBackend = (dir, staged) => {
    verifyGraph(dir, graph);
    const count = verifyInstalledTree(dir, { staged, resolve: ['express', '@prisma/adapter-pg', '@prisma/client', 'pg'] });
    assert.equal(count, graph.installedWindows);
    const client = 'prisma/generated-postgresql-client';
    verifyGeneratedClient(root, join(home, 'backend'), dir);
    const version = JSON.parse(readFileSync(join(dir, client, 'package.json'))).version;
    assert.equal(version, JSON.parse(readFileSync(join(dir, 'node_modules/@prisma/client/package.json'))).version);
    verifyPgDriver(dir, '8.16.3', version);
  };
  return {
    api,
    preflight(candidate, rollback) {
      assert.equal(candidate, join(home, 'candidate'));
      assert.equal(rollback, join(home, 'rollback'));
      for (const dist of [candidate, rollback]) {
        verifyWebHeaders(root, dist);
        const names = readdirSync(join(dist, 'assets'));
        assert.equal(names.some(name => /^websiteRustReadback-[\w-]{8}\.js$/.test(name)), dist === candidate);
      }
      assert.notEqual(hash(join(candidate, 'index.html')), hash(join(rollback, 'index.html')));
      checkBackend(api, false);
    },
    verify() {
      assert.deepEqual(readdirSync(stage).sort(),
        ['backend', 'crypto', 'crypto-release-inventory.json', 'frontend', 'rollback-dist']);
      assert.deepEqual(readdirSync(join(stage, 'frontend')), ['dist']);
      checkBackend(join(stage, 'backend'), true);
      assert.ok(!existsSync(join(stage, 'backend/node_modules/better-sqlite3/build/Release/better_sqlite3.node')));
      for (const [tree, input] of [['frontend/dist', 'candidate'], ['rollback-dist', 'rollback']]) {
        verifyWebHeaders(root, join(stage, tree));
        for (const file of ['index.html', 'recovery-kit-reader.html', 'security-headers-artifacts.json']) {
          assert.equal(hash(join(stage, tree, file)), hash(join(home, input, file)));
        }
      }
      console.log('PASS: isolated runtime package, generated client and paired web entry points.');
    },
  };
}
