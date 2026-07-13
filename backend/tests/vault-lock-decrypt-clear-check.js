const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

function run() {
    const contextPath = path.resolve(__dirname, '../../frontend/src/contexts/VaultKeyContext.tsx');
    const source = fs.readFileSync(contextPath, 'utf8');

    assert.match(
        source,
        /const lock = \(options\?: \{ clearQuickUnlock\?: boolean \}\) => \{[\s\S]*?setVaultKey\(null\);[\s\S]*?setVaultKeyBytes\(null\);[\s\S]*?itemKeyCacheRef\.current\.clear\(\);[\s\S]*?sessionMasterPassphraseRef\.current = null;[\s\S]*?\}/,
        'lock() must clear vault key, vault key bytes, item key cache, and session passphrase'
    );
    assert.match(
        source,
        /const decryptSecret = async \([\s\S]*?if \(!vaultKey\) \{[\s\S]*?throw new Error\('Vault is locked\.'\);[\s\S]*?\}/,
        'decryptSecret must refuse to decrypt after lock by checking vaultKey presence'
    );
    assert.match(
        source,
        /const resolveItemCryptoKey = async \([\s\S]*?if \(!vaultKey\) \{[\s\S]*?throw new Error\('Vault is locked\.'\);[\s\S]*?\}/,
        'item-level decrypt path must refuse to resolve keys when vault is locked'
    );
    assert.match(
        source,
        /window\.dispatchEvent\(new Event\('zerokey:vault-locked'\)\);/,
        'lock() should emit vault-locked runtime event for UI cleanup listeners'
    );

    console.log('PASS: vault lock clears decrypt ability guards verified.');
}

try {
    run();
} catch (error) {
    console.error(`FAIL: ${error.stack || error.message}`);
    process.exit(1);
}
