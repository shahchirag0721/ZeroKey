import { readFile, realpath } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { audit, endpoint, inventory } from './npm-advisory-report.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const [arg, aligned, projected, ...extra] = process.argv.slice(2);

async function load(dir, expected) {
  const project = inventory(await readFile(join(dir, 'package-lock.json')));
  if (expected && project.lockSha256 !== expected) throw new Error('unreviewed-comparison-lock');
  return project;
}

async function candidate(path, pattern) {
  if (!path) throw new Error('missing-comparison-directory');
  const dir = await realpath(path);
  if (resolve(path) !== dir || dirname(dir) !== await realpath(join(root, 'runtime')) || !pattern.test(basename(dir))) {
    throw new Error('invalid-comparison-directory');
  }
  return join(dir, 'backend');
}

try {
  const compare = arg === '--m02-comparison';
  if (extra.length || (!compare && (aligned || projected || arg?.startsWith('--')))) throw new Error('invalid-arguments');
  const projects = {};
  const base = compare || !arg ? root : resolve(arg);
  for (const name of ['frontend', 'backend']) projects[name] = await load(join(base, name));
  if (compare) {
    const record = join(root, 'docs/security/zerokey-v2-milestone-02/ALIGNED_RESULTS.json');
    const { graphs } = JSON.parse(await readFile(record));
    projects.tools = await load(await candidate(aligned, /^m02-aligned-[a-zA-Z0-9]+$/), graphs.backend.lockSHA256);
    projects.runtime = await load(await candidate(projected, /^m02-api-runtime-[a-zA-Z0-9]+$/), graphs['runtime-backend'].lockSHA256);
  }
  const report = await audit(projects);
  console.log(JSON.stringify(report, null, 2));
  if (report.status !== 'completed') process.exitCode = 2;
} catch (error) {
  const reason = error instanceof SyntaxError ? 'invalid-json' : error.cause?.code ?? error.code ?? error.message;
  console.log(JSON.stringify({ status: 'blocked', endpoint, error: reason }));
  process.exitCode = 2;
}
