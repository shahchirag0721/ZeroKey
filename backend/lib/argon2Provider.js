const { argon2Sync } = require('node:crypto');
const { argon2id } = require('@noble/hashes/argon2.js');

function initializeArgon2Provider() {
    const provider = process.env.ZEROKEY_ARGON2_PROVIDER ?? 'noble';
    if (provider === 'noble') return argon2id;
    if (provider !== 'native') throw new Error('Invalid ZeroKey Argon2 provider configuration.');
    if (typeof argon2Sync !== 'function') throw new Error('Native Argon2 requires Node.js 24.7 or later.');

    const actual = argon2Sync('argon2id', {
        message: Buffer.alloc(32, 1), nonce: Buffer.alloc(16, 2), secret: Buffer.alloc(8, 3),
        associatedData: Buffer.alloc(12, 4), memory: 32, passes: 3, parallelism: 4, tagLength: 32,
    });
    // RFC 9106 §5.3. Reject unsupported runtime implementations before serving requests.
    if (actual.toString('hex') !== '0d640df58d78766c08c037a34a8b53c9d01ef0452d75b65eb52520e96b01e659') {
        throw new Error('Native Argon2 failed its compatibility self-test.');
    }
    return (input, salt, { m, t, p, dkLen, version }) => {
        if (version !== 19) throw new Error('Unsupported Argon2 version.');
        const message = Buffer.from(input, 'utf8');
        try {
            return argon2Sync('argon2id', {
                message, nonce: salt, memory: m, passes: t, parallelism: p, tagLength: dkLen,
            });
        } finally {
            message.fill(0);
        }
    };
}

let derive;
function ensureArgon2ProviderReady() {
    derive ??= initializeArgon2Provider();
}

function deriveArgon2id(input, salt, options) {
    ensureArgon2ProviderReady();
    return derive(input, salt, options);
}

module.exports = { deriveArgon2id, ensureArgon2ProviderReady };
