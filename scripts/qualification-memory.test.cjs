const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');

function fromHost({ platform, free, total, available, limit }) {
    const module = { exports: {} };
    runInNewContext(readFileSync(require.resolve('./qualification-memory.cjs'), 'utf8'), {
        module,
        process: { platform, availableMemory: () => available, constrainedMemory: () => limit },
        require: () => ({ freemem: () => free, totalmem: () => total }),
    });
    return module.exports;
}

test('Linux uses the smaller host and cgroup budgets', () => {
    const container = fromHost({ platform: 'linux', free: 8_000, total: 16_000, available: 800, limit: 2_000 });
    assert.equal(container.availableMemoryBytes(), 800);
    assert.equal(container.totalMemoryBytes(), 2_000);
    const host = fromHost({ platform: 'linux', free: 600, total: 16_000, available: 800, limit: 0 });
    assert.equal(host.availableMemoryBytes(), 600);
    assert.equal(host.totalMemoryBytes(), 16_000);
});

test('an exhausted cgroup yields no available memory', () => {
    const container = fromHost({ platform: 'linux', free: 8_000, total: 16_000, available: 0, limit: 2_000 });
    assert.equal(container.availableMemoryBytes(), 0);
});

test('Windows continues to report the existing host measurements', () => {
    const host = fromHost({ platform: 'win32', free: 800, total: 8_000 });
    assert.equal(host.availableMemoryBytes(), 800);
    assert.equal(host.totalMemoryBytes(), 8_000);
});
