const assert = require('node:assert/strict');

const { createSignedAlertHeaders } = require('../lib/securityAlertSigning');
const {
    verifySignedSecurityAlertRequest,
    createInMemoryReplayGuard,
} = require('../lib/securityAlertReceiver');

function run() {
    const secret = 'receiver-test-secret-0123456789-abcdefghijklmnop';
    const keyId = 'receiver-v1';
    const body = JSON.stringify({
        source: 'zerokey_test_suite',
        event: 'security_alert_signature_receiver_check',
        severity: 'warning',
    });
    const nowMs = Date.now();
    const timestamp = String(Math.floor(nowMs / 1000));

    const signed = createSignedAlertHeaders({
        body,
        secret,
        keyId,
        timestamp,
    });
    assert.ok(signed.signature, 'signed payload missing signature');

    const verified = verifySignedSecurityAlertRequest({
        headers: signed.headers,
        rawBody: body,
        secret,
        expectedKeyId: keyId,
        nowMs,
    });
    assert.equal(verified.ok, true, 'valid signature should verify');

    const mismatchedSignature = verifySignedSecurityAlertRequest({
        headers: {
            ...signed.headers,
            'x-zerokey-alert-signature': `v1${signed.signature}`,
        },
        rawBody: body,
        secret,
        expectedKeyId: keyId,
        nowMs,
    });
    assert.equal(mismatchedSignature.ok, false, 'invalid signature format must fail');
    assert.equal(mismatchedSignature.code, 'invalid_signature_format');

    const wrongSignature = verifySignedSecurityAlertRequest({
        headers: {
            ...signed.headers,
            'x-zerokey-alert-signature': `v1=${'0'.repeat(64)}`,
        },
        rawBody: body,
        secret,
        expectedKeyId: keyId,
        nowMs,
    });
    assert.equal(wrongSignature.ok, false, 'wrong signature should fail');
    assert.equal(wrongSignature.code, 'signature_mismatch');

    const staleTimestamp = verifySignedSecurityAlertRequest({
        headers: signed.headers,
        rawBody: body,
        secret,
        expectedKeyId: keyId,
        nowMs: nowMs + (15 * 60 * 1000),
        maxSkewSeconds: 120,
    });
    assert.equal(staleTimestamp.ok, false, 'stale timestamp should fail');
    assert.equal(staleTimestamp.code, 'timestamp_out_of_range');

    const keyIdMismatch = verifySignedSecurityAlertRequest({
        headers: signed.headers,
        rawBody: body,
        secret,
        expectedKeyId: 'another-key-id',
        nowMs,
    });
    assert.equal(keyIdMismatch.ok, false, 'mismatched key id should fail');
    assert.equal(keyIdMismatch.code, 'key_id_mismatch');

    const guard = createInMemoryReplayGuard({
        ttlSeconds: 300,
    });
    const firstWithGuard = verifySignedSecurityAlertRequest({
        headers: signed.headers,
        rawBody: body,
        secret,
        expectedKeyId: keyId,
        nowMs,
        replayGuard: guard,
    });
    assert.equal(firstWithGuard.ok, true, 'first replay-guarded request should pass');

    const secondWithGuard = verifySignedSecurityAlertRequest({
        headers: signed.headers,
        rawBody: body,
        secret,
        expectedKeyId: keyId,
        nowMs: nowMs + 1000,
        replayGuard: guard,
    });
    assert.equal(secondWithGuard.ok, false, 'replayed request should fail');
    assert.equal(secondWithGuard.code, 'replay_detected');

    console.log('PASS: security alert receiver signature validation checks verified');
}

run();
