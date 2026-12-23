const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

function build(t, epoch) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'zk-headers-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'dist'));
  const script = 'scripts/prepare-security-headers-artifacts.cjs';
  const inputs = [script, 'vercel.json', 'deploy/security-headers/netlify/_headers',
    'deploy/security-headers/cloudflare/response-headers-template.json'];
  for (const file of inputs) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.copyFileSync(path.resolve(__dirname, '..', file), path.join(root, file));
  }
  const env = { ...process.env };
  if (epoch === undefined) delete env.SOURCE_DATE_EPOCH;
  else env.SOURCE_DATE_EPOCH = epoch;
  const result = spawnSync(process.execPath, [script], { cwd: root, env, windowsHide: true });
  const manifest = path.join(root, 'dist/security-headers-artifacts.json');
  if (epoch === 'invalid') {
    assert.equal(result.status, 1);
    assert.deepEqual(fs.readdirSync(path.dirname(manifest)), []);
    return;
  }
  assert.equal(result.status, 0);
  const data = fs.readFileSync(manifest, 'utf8');
  const parsed = JSON.parse(data);
  if (epoch === undefined) assert.ok(Number.isFinite(Date.parse(parsed.generatedAt)));
  else assert.equal(parsed.generatedAt, '1970-01-01T00:00:00.000Z');
  assert.equal(parsed.artifacts.length, 3);
  for (const { source, target } of parsed.artifacts) {
    assert.ok(inputs.slice(1).includes(source));
    assert.equal(target, path.posix.basename(target));
    assert.doesNotMatch(target, /[\\:]/);
    assert.deepEqual(fs.readFileSync(path.join(root, source)), fs.readFileSync(path.join(root, 'dist', target)));
  }
  return data;
}

test('public header manifest is stable across clean checkout paths with a fixed epoch', t => {
  build(t);
  assert.equal(build(t, '0'), build(t, '0'));
});
test('malformed epoch fails before copying', t => {
  build(t, 'invalid');
});
