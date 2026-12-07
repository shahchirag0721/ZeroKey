import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../frontend/package.json', import.meta.url));
const semver = require('semver');
const [database, ...locks] = process.argv.slice(2);
assert.ok(database && locks.length, 'Pass the public RustSec advisory database directory and one or more Cargo lockfiles.');
const parser = String.raw`
import hashlib, json, pathlib, re, sys, tomllib
db = pathlib.Path(sys.argv[1], 'crates')
assert db.is_dir(), 'Missing public RustSec crate directory'
report = {}
for filename in sys.argv[2:]:
    data = pathlib.Path(filename).read_bytes()
    record = {'sha256': hashlib.sha256(data).hexdigest(), 'registry': [], 'other': []}
    for package in tomllib.loads(data.decode())['package']:
        name, version = package['name'], package['version']
        source = package.get('source')
        if source not in ('registry+https://github.com/rust-lang/crates.io-index', 'sparse+https://index.crates.io/'):
            record['other'].append({'name': name, 'version': version, 'sourceKind': 'git' if source else 'local'})
            continue
        assert re.fullmatch(r'[a-zA-Z0-9_-]+', name)
        advisories = []
        for file in (db / name).glob('RUSTSEC-*.md'):
            document = file.read_text('utf-8')
            header = re.match(r'^\x60{3}toml\s*\n(.*?)\n\x60{3}', document, re.S)
            assert header, f'Unrecognized RustSec advisory: {file.name}'
            item = tomllib.loads(header.group(1))
            advisory = item['advisory']
            assert advisory['package'] == name
            advisories.append({key: str(advisory[key]) for key in ('id', 'informational', 'withdrawn', 'date') if key in advisory}
                | {'safe': item.get('versions', {}).get('patched', []) + item.get('versions', {}).get('unaffected', [])})
        record['registry'].append({'name': name, 'version': version, 'advisories': advisories})
    report[filename] = record
print(json.dumps(report))
`;
const parsed = spawnSync('python', ['-c', parser, database, ...locks], { encoding: 'utf8', windowsHide: true, timeout: 20_000 });
assert.ifError(parsed.error);
assert.equal(parsed.status, 0, parsed.stderr);

const results = Object.fromEntries(Object.entries(JSON.parse(parsed.stdout)).map(([filename, lock]) => {
  const matches = [];
  for (const { name, version, advisories } of lock.registry) {
    for (const advisory of advisories) {
      if (advisory.withdrawn) continue;
      const patched = advisory.safe.some(safe => {
        const range = safe.split(',').map(condition => {
          const value = condition.trim();
          const compact = value.replace(/^(>=|<=|>|<|=|~|\^)\s+/, '$1');
          return /^\d/.test(compact) ? `^${compact}` : compact;
        }).join(' ');
        assert.ok(semver.validRange(range), `Unsupported range in ${advisory.id}`);
        return semver.satisfies(version, range);
      });
      if (!patched) matches.push({ name, version, id: advisory.id, date: advisory.date, informational: advisory.informational ?? null });
    }
  }
  return [filename, { sha256: lock.sha256, registryEntries: lock.registry.length, otherSources: lock.other, matches }];
}));
const commit = spawnSync('git', ['-C', database, 'rev-parse', 'HEAD'], { encoding: 'utf8', windowsHide: true, timeout: 5000 });
assert.ifError(commit.error);
assert.equal(commit.status, 0, commit.stderr);
console.log(JSON.stringify({ rustsecRevision: commit.stdout.trim(), targetReachabilityEvaluated: false, results }, null, 2));
