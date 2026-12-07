import {
  authenticateVaultRecoveryEnvelope, DUAL_SECRET_KDF_ALGORITHM, isValidVaultKdfMaterial, verifyOriginalRecoveryKey,
} from '../src/lib/vaultCrypto';
import { isValidNormalizedAccountKey } from '../src/lib/accountKey';

declare const PROFILE_SHA256: string;

const snapshot = document.querySelector<HTMLInputElement>('#snapshot')!;
const master = document.querySelector<HTMLInputElement>('#master')!;
const account = document.querySelector<HTMLInputElement>('#account')!;
const recovery = document.querySelector<HTMLInputElement>('#recovery')!;
const verify = document.querySelector<HTMLButtonElement>('#verify')!;
const verifyRecovery = document.querySelector<HTMLButtonElement>('#verify-recovery')!;
const status = document.querySelector<HTMLOutputElement>('#status')!;

const failureMessages = {
  'browser-context': 'Open this file directly in Edge InPrivate. The verifier needs local browser cryptography.',
  'snapshot-required': 'Select the protected owner-recovery-profile.json in this folder.',
  'snapshot-read': 'The selected file could not be read or exceeds the profile size limit.',
  'snapshot-mismatch': 'The selected file does not match the protected profile for this verifier.',
  'profile-invalid': 'The protected file contains an unsupported vault profile.',
  'credentials-required': 'Enter all credentials required by this vault profile.',
  'account-key-format': 'The Account Secret Key format is invalid.',
  'master-envelope': 'The master envelope could not be opened with the entered passphrase and Account Secret Key.',
  'recovery-envelope': 'The recovery envelope could not be authenticated with the entered Recovery Key.',
  'root-mismatch': 'Both envelopes opened, but they contain different vault roots.',
} as const;

function clearCredentials() {
  master.value = '';
  account.value = '';
  recovery.value = '';
}

window.addEventListener('pagehide', clearCredentials);

async function check(recoveryOnly: boolean) {
  verify.disabled = true;
  verifyRecovery.disabled = true;
  status.value = recoveryOnly ? 'Checking the recovery envelope…' : 'Checking the two vault envelopes…';
  status.dataset.result = 'checking';
  delete status.dataset.diagnostic;
  let phase: keyof typeof failureMessages = 'browser-context';
  try {
    if (location.protocol !== 'file:' || window.top !== window || !globalThis.crypto?.subtle) {
      throw new Error();
    }
    phase = 'snapshot-required';
    const file = snapshot.files?.[0];
    if (!file) throw new Error();
    phase = 'snapshot-read';
    if (file.size > 8192) throw new Error();
    const bytes = await file.arrayBuffer();
    const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
      .map(byte => byte.toString(16).padStart(2, '0')).join('');
    phase = 'snapshot-mismatch';
    if (hash !== PROFILE_SHA256) throw new Error();
    phase = 'profile-invalid';
    const material: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (!isValidVaultKdfMaterial(material)) throw new Error();
    const masterPassword = master.value;
    const recoveryKey = recovery.value;
    const accountKey = account.value;
    clearCredentials();
    phase = 'credentials-required';
    if (!recoveryKey.trim()) throw new Error();
    if (recoveryOnly) {
      phase = 'recovery-envelope';
      await authenticateVaultRecoveryEnvelope(recoveryKey, material);
      status.value = 'The Recovery Key opened its envelope. Master envelope and root comparison are pending. Keep migration on hold.';
      status.dataset.result = 'partial';
      status.dataset.diagnostic = 'recovery-envelope-opened';
      return;
    }
    const requiresAccountKey = material.kdfAlgorithm === DUAL_SECRET_KDF_ALGORITHM;
    if (!masterPassword || (requiresAccountKey && !accountKey)) {
      throw new Error();
    }
    phase = 'account-key-format';
    if (requiresAccountKey && !isValidNormalizedAccountKey(accountKey)) throw new Error();
    const rootsMatch = await verifyOriginalRecoveryKey(masterPassword, recoveryKey, material, accountKey || undefined,
      nextPhase => { phase = nextPhase; });
    phase = 'root-mismatch';
    if (!rootsMatch) throw new Error();
    status.value = 'Verified. The original Recovery Key opens the same vault root.';
    status.dataset.result = 'verified';
  } catch {
    status.value = `Recovery could not be verified. Stop the migration. ${failureMessages[phase]} [${phase}]`;
    status.dataset.result = 'failed';
    status.dataset.diagnostic = phase;
  } finally {
    clearCredentials();
    snapshot.value = '';
    verify.disabled = false;
    verifyRecovery.disabled = false;
  }
}

verify.addEventListener('click', () => { void check(false); });
verifyRecovery.addEventListener('click', () => { void check(true); });
