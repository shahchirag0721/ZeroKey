const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const test = require('node:test');
const { buildAdminSiemSequenceEnvelope, verifyAdminSiemSequenceEnvelope } = require('../admin/adminSiemSequenceService');
const { parsePublicHttpsUrl } = require('../lib/publicHttpsRequest');
const worker = require('../lib/secretHashWorker');

test('an enforce-mode verifier accepts signed events from monitor mode', () => {
    const secret = randomBytes(32).toString('hex');
    const event = { organizationId: 'example-org', actionType: 'settings_saved', metadata: { enabled: true } };
    const { envelope } = buildAdminSiemSequenceEnvelope({
        ...event,
        config: { mode: 'monitor', currentSecret: secret },
    });
    const verified = verifyAdminSiemSequenceEnvelope({
        ...event,
        envelope,
        config: { mode: 'enforce', verifySecrets: [secret] },
    });
    assert.equal(verified.mode, 'enforce');
    assert.equal(verified.valid, true);
});

test('outbound configuration accepts a public HTTPS address', () => {
    assert.equal(parsePublicHttpsUrl('https://service.example.org/path').hostname, 'service.example.org');
    assert.throws(() => parsePublicHttpsUrl('http://service.example.org/path'), /public HTTPS URL/);
});

test('a worker verifier keeps the event loop available and preserves stored format', async () => {
    process.env.AUTH_VERIFIER_PEPPER = randomBytes(32).toString('hex');
    const verifier = randomBytes(32).toString('base64');
    const hashing = worker.hashAuthVerifier(verifier);
    const first = await Promise.race([hashing.then(() => 'hash'), delay(0, 'timer')]);
    assert.equal(first, 'timer');
    const storedHash = await hashing;
    assert.match(storedHash, /^a2id\$v=19\$/);
    assert.equal(await worker.verifyAuthVerifier(verifier, storedHash), true);
});
