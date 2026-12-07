import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

test('frozen v1 detects source, generated and coordinated changes', () => {
  const temporary = realpathSync(tmpdir());
  const fixture = mkdtempSync(join(temporary, 'zerokey-policy-test-'));
  const generator = 'scripts/generate-crypto-policy.mjs';
  const specification = 'crypto/policy/v1.json';
  const approval = 'crypto/policy/v1.sha256';
  const generated = 'crypto/policy/generated-v1.mjs';
  const run = (...args) => spawnSync(process.execPath, [generator, ...args], { cwd: fixture, encoding: 'utf8' });
  const git = (...args) => execFileSync('git', args, { cwd: fixture, encoding: 'utf8' });

  try {
    for (const file of [generator, specification, approval]) {
      mkdirSync(dirname(join(fixture, file)), { recursive: true });
      copyFileSync(fileURLToPath(new URL(`../${file}`, import.meta.url)), join(fixture, file));
    }
    mkdirSync(join(fixture, 'crypto/core/src'), { recursive: true });
    git('init', '-q', '--template=');
    git('add', '--', specification, approval);
    git('-c', 'user.name=ZeroKey Policy Fixture', '-c', 'user.email=fixture@example.test', '-c', 'commit.gpgSign=false',
      '-c', 'core.hooksPath=.git/hooks', 'commit', '-qm', 'Freeze v1 fixture');
    const baseline = git('rev-parse', 'HEAD').trim();
    const frozenDiff = () => spawnSync('git', ['diff', '--quiet', baseline, '--', `:(top)${specification}`, `:(top)${approval}`],
      { cwd: join(fixture, 'crypto/core') }).status;
    const generatedResult = run();
    assert.equal(generatedResult.status, 0, generatedResult.stderr);
    assert.equal(run('--check', '--baseline', baseline).status, 0);
    assert.equal(frozenDiff(), 0);

    const modulePath = join(fixture, generated);
    const cleanModule = readFileSync(modulePath, 'utf8');
    writeFileSync(modulePath, cleanModule.replace('262144', '524288'));
    assert.match(run('--check').stderr, /differs from deterministic policy generation/);
    writeFileSync(modulePath, cleanModule);

    const sourcePath = join(fixture, specification);
    const changed = readFileSync(sourcePath, 'utf8').replaceAll('\r\n', '\n').replace('262144', '524288');
    writeFileSync(sourcePath, changed);
    assert.match(run('--check').stderr, /does not match its approved fingerprint/);

    writeFileSync(join(fixture, approval), createHash('sha256').update(changed).digest('hex') + '\n');
    assert.equal(run().status, 0);
    assert.equal(frozenDiff(), 1);
    assert.match(run('--check', '--baseline', baseline).stderr, /Frozen crypto policy differs from base/);
  } finally {
    const resolved = realpathSync(fixture);
    assert.ok(resolved.startsWith(`${temporary}${sep}zerokey-policy-test-`));
    rmSync(resolved, { recursive: true, force: true });
  }
});
