import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { verifiedReleaseDirectory } from './m02-release-stage.mjs';

test('accepts the same pinned inventory by absolute and checkout-relative paths', t => {
    const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'zk-stage-')));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const stage = path.join(root, 'runtime', 'stage with spaces');
    const inventory = 'synthetic inventory';
    mkdirSync(stage, { recursive: true });
    writeFileSync(path.join(stage, 'crypto-release-inventory.json'), inventory);
    const digest = createHash('sha256').update(inventory).digest('hex');
    assert.equal(verifiedReleaseDirectory(root, stage, digest), stage);
    assert.equal(verifiedReleaseDirectory(root, path.relative(root, stage), digest), stage);
    assert.throws(() => verifiedReleaseDirectory(root, stage, 'bad'), /64 lowercase/);
    assert.throws(() => verifiedReleaseDirectory(root, stage, '0'.repeat(64)), /does not match/);
    assert.throws(() => verifiedReleaseDirectory(root, 'runtime/missing', digest), /does not exist/);
    assert.throws(() => verifiedReleaseDirectory(root, 'runtime', digest), /descendant/);
    const outside = path.join(root, 'runtime-outside');
    mkdirSync(outside);
    const outsideInventory = path.join(outside, 'crypto-release-inventory.json');
    writeFileSync(outsideInventory, inventory);
    assert.throws(() => verifiedReleaseDirectory(root, 'runtime/../runtime-outside', digest), /descendant/);
    const escape = path.join(root, 'runtime', 'escape');
    symlinkSync(outside, escape, process.platform === 'win32' ? 'junction' : 'dir');
    assert.throws(() => verifiedReleaseDirectory(root, escape, digest), /descendant/);
    if (process.platform !== 'win32') {
        const linked = path.join(root, 'runtime', 'linked-inventory');
        mkdirSync(linked);
        symlinkSync(outsideInventory, path.join(linked, 'crypto-release-inventory.json'));
        assert.throws(() => verifiedReleaseDirectory(root, linked, digest), /regular crypto-release-inventory/);
    }
});
