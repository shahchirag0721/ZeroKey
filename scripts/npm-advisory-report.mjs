// Count advisories independently from the package versions and paths they affect.
import { createHash } from 'node:crypto';
import { lstat, readFile, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const semver = createRequire(new URL('../frontend/package.json', import.meta.url))('semver');
const registry = 'https://registry.npmjs.org/';
export const endpoint = registry + '-/npm/v1/security/advisories/bulk';
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const distinct = rows => new Set(rows.map(row => row.url)).size;

function publicPackage(name, entry) {
  if (!/^(@[a-z0-9._-]+\/)?[a-z0-9._-]+$/i.test(name) || !semver.valid(entry.version)
    || typeof entry.resolved !== 'string' || !entry.resolved.startsWith(registry)
    || !entry.integrity || entry.link || entry.private) return false;
  try {
    const path = decodeURIComponent(new URL(entry.resolved).pathname);
    return path.startsWith('/' + name + '/-/') && path.endsWith('.tgz');
  } catch {
    return false;
  }
}

export function inventory(bytes) {
  const lock = JSON.parse(bytes);
  if (lock?.lockfileVersion !== 3 || !isObject(lock.packages) || !isObject(lock.packages[''])) {
    throw new Error('invalid-lock');
  }
  const entries = [];
  const classes = { dev: 0, devOptional: 0, runtime: 0 };
  let excluded = 0;
  for (const [path, entry] of Object.entries(lock.packages)) {
    if (!path) continue;
    if (!isObject(entry)) throw new Error('invalid-lock-entry');
    const name = entry.name ?? path.slice(path.lastIndexOf('node_modules/') + 'node_modules/'.length);
    if (!path.startsWith('node_modules/') || typeof name !== 'string' || !publicPackage(name, entry)) {
      excluded++;
      continue;
    }
    // devOptional can be pulled into an omit-dev install through an optional peer.
    const scope = entry.devOptional ? 'devOptional' : entry.dev ? 'dev' : 'runtime';
    classes[scope]++;
    entries.push({ name, version: entry.version, scope, path });
  }
  return { lockSha256: digest(bytes), entries, classes, excluded };
}

// Comparison candidates must be the reviewed manifest and lock pair. Never
// downgrade a missing digest to an unconstrained checkout scan.
export async function reviewedInventory(directory, expected) {
  async function checked(name, sha) {
    const file = join(directory, name);
    if (!/^[a-f0-9]{64}$/.test(sha) || await realpath(file) !== file || !(await lstat(file)).isFile()) {
      throw new Error('invalid-comparison-input');
    }
    const bytes = await readFile(file);
    if (digest(bytes) !== sha) throw new Error('unreviewed-comparison-' + name);
    return bytes;
  }
  await checked('package.json', expected?.manifestSHA256);
  return inventory(await checked('package-lock.json', expected?.lockSHA256));
}

function validateResponse(payload, advisories) {
  if (!isObject(advisories)) throw new Error('invalid-registry-result');
  for (const [name, rows] of Object.entries(advisories)) {
    if (!Object.hasOwn(payload, name) || !Array.isArray(rows)) throw new Error('invalid-registry-package');
    for (const row of rows) {
      if (!isObject(row) || !Number.isSafeInteger(row.id) || row.id < 1
        || typeof row.url !== 'string' || !/^https:\/\/github\.com\/advisories\/GHSA-[\w-]+$/.test(row.url)
        || !['info', 'low', 'moderate', 'high', 'critical'].includes(row.severity)) {
        throw new Error('invalid-advisory');
      }
      const range = row.vulnerable_versions;
      if (typeof range !== 'string' || !range.trim() || !semver.validRange(range)) throw new Error('invalid-advisory-range');
    }
  }
}

function assess({ entries, ...meta }, advisories) {
  const matches = new Map();
  for (const { name, version, path, scope } of entries) {
    if (!Object.hasOwn(advisories, name)) continue;
    for (const { id, url, severity, vulnerable_versions: affected } of advisories[name]) {
      if (!semver.satisfies(version, affected, { includePrerelease: true })) continue;
      const key = JSON.stringify([name, version, id, url, affected, severity]);
      if (!matches.has(key)) matches.set(key, { name, version, id, url, severity, affected, paths: [], scopes: [], devOnly: true });
      const match = matches.get(key);
      if (!match.paths.includes(path)) match.paths.push(path);
      if (!match.scopes.includes(scope)) match.scopes.push(scope);
      if (scope !== 'dev') match.devOnly = false;
    }
  }
  const affected = [...matches.values()];
  return { ...meta, entries: entries.length, distinctAdvisories: distinct(affected), affected };
}

export async function audit(projects, transport = fetch) {
  const packages = new Map();
  for (const { entries } of Object.values(projects)) {
    for (const { name, version } of entries) {
      if (!packages.has(name)) packages.set(name, new Set());
      packages.get(name).add(version);
    }
  }
  if (!packages.size) throw new Error('no-public-packages');
  const payload = Object.fromEntries([...packages.keys()].sort().map(name => [name, [...packages.get(name)].sort()]));
  const body = JSON.stringify(payload);
  const response = await transport(endpoint, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body,
    redirect: 'error', signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error('registry-http-' + response.status);
  const bytes = Buffer.from(await response.arrayBuffer());
  const advisories = JSON.parse(bytes.toString('utf8'));
  validateResponse(payload, advisories);
  const results = Object.fromEntries(Object.entries(projects).map(([name, project]) => [name, assess(project, advisories)]));
  const partial = Object.values(results).some(result => result.excluded);
  return {
    status: partial ? 'incomplete' : 'completed', endpoint,
    registryDate: response.headers.get('date'), requestSha256: digest(body), responseSha256: digest(bytes),
    packagesSubmitted: packages.size, versionsSubmitted: Object.values(payload).reduce((n, versions) => n + versions.length, 0),
    distinctAdvisories: distinct(Object.values(results).flatMap(project => project.affected)), results,
  };
}
