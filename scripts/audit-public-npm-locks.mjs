import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const endpoint = 'https://registry.npmjs.org/-/npm/v1/security/advisories/bulk';
const require = createRequire(new URL('../frontend/package.json', import.meta.url));
const semver = require('semver');
const root = process.argv[2] ? resolve(process.argv[2]) : fileURLToPath(new URL('..', import.meta.url));
const projects = {};
const packages = new Map();

for (const project of ['frontend', 'backend']) {
  const bytes = await readFile(resolve(root, project, 'package-lock.json'));
  const entries = [];
  let excluded = 0;
  for (const [path, entry] of Object.entries(JSON.parse(bytes).packages)) {
    if (!path) continue;
    const name = entry.name ?? path.slice(path.lastIndexOf('node_modules/') + 'node_modules/'.length);
    if (!/^(@[a-z0-9._-]+\/)?[a-z0-9._-]+$/i.test(name) || !semver.valid(entry.version)
      || !entry.resolved?.startsWith('https://registry.npmjs.org/') || !entry.integrity) {
      excluded++;
      continue;
    }
    entries.push({ name, version: entry.version, devOnly: entry.dev === true, path });
    if (!packages.has(name)) packages.set(name, new Set());
    packages.get(name).add(entry.version);
  }
  projects[project] = { lockSha256: createHash('sha256').update(bytes).digest('hex'), entries, excluded };
}

const payload = Object.fromEntries([...packages].map(([name, versions]) => [name, [...versions].sort()]));
try {
  const response = await fetch(endpoint, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload),
    redirect: 'error', signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`registry-http-${response.status}`);
  const advisories = await response.json();
  if (!advisories || typeof advisories !== 'object' || Array.isArray(advisories)) throw new Error('invalid-registry-result');
  const results = Object.fromEntries(Object.entries(projects).map(([project, { entries, ...meta }]) => {
    const matches = new Map();
    for (const entry of entries) {
      for (const advisory of advisories[entry.name] ?? []) {
        if (!semver.validRange(advisory.vulnerable_versions)) throw new Error('invalid-advisory-range');
        if (!semver.satisfies(entry.version, advisory.vulnerable_versions, { includePrerelease: true })) continue;
        const key = `${advisory.id}:${entry.name}:${entry.version}`;
        const devOnly = entry.devOnly && (matches.get(key)?.devOnly ?? true);
        const paths = [...(matches.get(key)?.paths ?? []), entry.path];
        matches.set(key, { name: entry.name, version: entry.version, paths, devOnly, id: advisory.id, severity: advisory.severity,
          url: advisory.url, affected: advisory.vulnerable_versions });
      }
    }
    return [project, { ...meta, entries: entries.length, affected: [...matches.values()] }];
  }));
  console.log(JSON.stringify({ status: 'completed', endpoint, packagesSubmitted: packages.size, results }, null, 2));
} catch (error) {
  console.log(JSON.stringify({ status: 'blocked', endpoint, error: error.cause?.code ?? error.message }));
  process.exitCode = 2;
}
