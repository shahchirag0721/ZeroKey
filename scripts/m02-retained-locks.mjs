// Preserve the exact historical inputs when deriving older qualification graphs.
// Never use reconstructed bytes for the check-current command.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const previousCheckout = {
  frontend: {
    packageManifestSha256: '16fb5b49b0177e4c20457762f57cc26f44b51bb541d41f63021e60a484f61a6d',
    packageLockSha256: '2cb878dfb423583b79bcc16aa50062aefc5262a754d0e2828987475a7da2eb79',
  },
  backend: {
    packageManifestSha256: 'b4b974585945485770b6b0fef67c8cdb777e5289fdcb4291c5cea1e40406554b',
    packageLockSha256: '79a550a7fe5eb70360bb591711814052d89a638eeb15f8e5fe59ca6b1537e45f',
  },
};
export const localCheckoutLocks = {
  frontend: {
    packageManifestSha256: '6da34201481ef2f5c2bcbc012098a13742226fd31e28d4abc7840d9e7deadd0e',
    packageLockSha256: 'e4eb345e820f5a1871121d3332a51834aae8e81a52df78117e9c9f593fd3d567',
  },
  backend: previousCheckout.backend,
};

export const localLockVariants = {
  'local-m02-2cb878d-79a550a': previousCheckout,
  'local-m02-e4eb345-79a550a': localCheckoutLocks,
};
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

export function retainedInputs(root, project) {
  assert.ok(Object.hasOwn(localCheckoutLocks, project));
  const manifest = readFileSync(join(root, project, 'package.json'));
  const lock = readFileSync(join(root, project, 'package-lock.json'));
  const docs = join(root, 'docs/security/zerokey-v2-milestone-02');
  const history = JSON.parse(readFileSync(join(docs, 'cloud-release-lineage.json')));
  const original = history.lockVariants['codespaces-fix'][project];
  for (const graph of [original, history.lockVariants[history.lockBase][project]]) {
    if (digest(manifest) === graph.packageManifestSha256 && digest(lock) === graph.packageLockSha256) {
      return { 'package.json': manifest, 'package-lock.json': lock };
    }
  }
  const current = Object.values(localLockVariants).map(pair => pair[project])
    .find(entry => entry.packageManifestSha256 === digest(manifest));
  assert.ok(current, 'Unknown project manifest.');
  assert.equal(digest(lock), current.packageLockSha256, 'Unknown project lock.');
  const pkg = JSON.parse(manifest);
  const graph = JSON.parse(lock);
  const delta = JSON.parse(readFileSync(join(docs, 'retained-' + project + '-delta.json')));
  pkg.devDependencies = delta.devDependencies;
  if (delta.overrides) pkg.overrides = delta.overrides;
  if (delta.scripts) Object.assign(pkg.scripts, delta.scripts);
  for (const name of delta.remove) delete graph.packages[name];
  Object.assign(graph.packages, delta.restore);
  if (project === 'frontend') pkg.dependencies = graph.packages[''].dependencies;
  graph.packages = Object.fromEntries(Object.keys(graph.packages).sort().map(name => [name, graph.packages[name]]));
  const encode = obj => Buffer.from(JSON.stringify(obj, null, 2) + '\n');
  const restored = { 'package.json': encode(pkg), 'package-lock.json': encode(graph) };
  assert.equal(digest(restored['package.json']), original.packageManifestSha256);
  assert.equal(digest(restored['package-lock.json']), original.packageLockSha256);
  return restored;
}
