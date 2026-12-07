const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const file = path.resolve(__dirname, '../../frontend/src/contexts/VaultKeyContext.tsx');
const source = fs.readFileSync(file, 'utf8');

function block(start, end) {
    const offset = source.indexOf(start);
    const boundary = source.indexOf(end, offset + start.length);
    assert.ok(offset >= 0 && boundary > offset, 'Expected vault operation definition');
    return source.slice(offset, boundary);
}

const retireVaultKey = block('const retireVaultKey = useCallback', 'const normalizeItemEnvelope');
for (const action of [
    'unlockGeneration.current += 1',
    'vaultKeyBytesRef.current?.fill(0)',
    'vaultKeyBytesRef.current = null',
    'vaultKeyRef.current = null',
    'rootGenerationRef.current = null',
    'legacyOrganizationKeyRef.current = null',
    'itemKeyCacheRef.current.clear()',
]) assert.ok(retireVaultKey.includes(action), 'Vault key retirement must ' + action);

const lock = block('const lock = useCallback', 'const encryptSecret = useCallback');
for (const action of [
    'retireVaultKey()',
    'cancelBrowserArgon2Work()',
    'setVaultKey(null)',
    "window.dispatchEvent(new Event('zerokey:vault-locked'))",
]) assert.ok(lock.includes(action), 'Lock must ' + action);

const scope = block('const captureVaultScope', 'const beginUnlock');
assert.match(scope, /generation === unlockGeneration\.current/);
assert.match(scope, /session === getAuthSessionGeneration\(\)/);

for (const [start, end] of [
    ['const encryptSecret = useCallback', 'const decryptSecret = useCallback'],
    ['const decryptSecret = useCallback', 'const getItemEncryptor'],
    ['const getItemEncryptor', 'const decryptItemSecret'],
    ['const decryptItemSecret', 'const withLegacyOrganizationKey'],
    ['const withLegacyOrganizationKey', 'const value: VaultKeyContextValue'],
]) {
    const operation = block(start, end);
    assert.match(operation, /captureVaultScope\(\)/);
    assert.match(operation, /runGuardedVaultOperation/);
}
console.log('PASS vault lock cleanup and guard wiring verified in current source.');
