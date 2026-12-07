import axios from 'axios';
import { apiUrl } from '@/lib/apiBase';
import {
  fingerprintOrganizationKey,
  generateOrganizationPrivateKeys,
  importOrganizationPrivateKeys,
  openOrganizationVaultGrant,
  signOrganizationKeyRegistration,
  type OrganizationGrantBinding,
  type OrganizationPrivateKeys,
} from '@/lib/organizationSharedKeyCrypto';

type EncryptedIdentity = { ciphertext: string; nonce: string };
type UnsealIdentity = (ciphertext: string, nonce: string, aad: string) => Promise<string>;
type SealIdentity = (value: string, aad: string) => Promise<EncryptedIdentity>;
type Purpose = 'signing' | 'encryption';
type DirectoryEntry = {
  memberId: string;
  keyPurpose: Purpose;
  publicKey: string;
  fingerprint: string;
  status: string;
};

const STORE = 'memberIdentities';
const TIMEOUT_MS = 15000;

function identityScope(organizationId: string, memberId: string): string {
  return JSON.stringify(['zerokey-encrypted-organization-identity-v1', organizationId, memberId]);
}

function openIdentityDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('zerokey-organization-identities', 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error('This browser cannot open encrypted organization key storage.'));
  });
}

async function readEncryptedIdentity(scope: string): Promise<EncryptedIdentity | undefined> {
  const db = await openIdentityDb();
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction(STORE, 'readonly').objectStore(STORE).get(scope);
      request.onsuccess = () => resolve(request.result as EncryptedIdentity | undefined);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}

async function saveFirstEncryptedIdentity(scope: string, identity: EncryptedIdentity): Promise<void> {
  const db = await openIdentityDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(STORE, 'readwrite');
      const request = transaction.objectStore(STORE).add(identity, scope);
      request.onerror = (event) => {
        if (request.error?.name === 'ConstraintError') {
          // A concurrent tab may have persisted the same member's initial identity.
          event.preventDefault();
          event.stopPropagation();
        }
      };
      transaction.onabort = () => reject(transaction.error);
      transaction.oncomplete = () => resolve();
    });
  } finally {
    db.close();
  }
}

function organizationEndpoint(organizationId: string, path: string): string {
  return apiUrl(`/api/orgs/${encodeURIComponent(organizationId)}${path}`);
}

export async function fetchOrganizationMemberDirectory(organizationId: string, memberId: string) {
  const response = await axios.get<{ keyTransparency: { rootHash: string; entries: DirectoryEntry[] } }>(
    organizationEndpoint(organizationId, '/security/public-keys'),
    { params: { memberId }, timeout: TIMEOUT_MS },
  );
  const directory = response.data.keyTransparency;
  if (typeof directory?.rootHash !== 'string' || !Array.isArray(directory.entries)) {
    throw new Error('The organization key directory response is invalid.');
  }
  return {
    rootHash: directory.rootHash,
    entries: directory.entries.filter(entry => entry.memberId === memberId && entry.status === 'active'),
  };
}

export async function loadOrganizationIdentity(organizationId: string, memberId: string, unseal: UnsealIdentity): Promise<OrganizationPrivateKeys> {
  const scope = identityScope(organizationId, memberId);
  const encrypted = await readEncryptedIdentity(scope);
  if (!encrypted) throw new Error('This browser does not hold the encrypted keys for this organization membership.');
  return importOrganizationPrivateKeys(JSON.parse(await unseal(encrypted.ciphertext, encrypted.nonce, scope)) as unknown);
}

export async function enrollOrganizationIdentity(input: {
  organizationId: string;
  memberId: string;
  seal: SealIdentity;
  unseal: UnsealIdentity;
}): Promise<OrganizationPrivateKeys> {
  const { organizationId, memberId, seal, unseal } = input;
  const scope = identityScope(organizationId, memberId);
  const directory = await fetchOrganizationMemberDirectory(organizationId, memberId);
  if (!await readEncryptedIdentity(scope)) {
    if (directory.entries.some(entry => entry.keyPurpose === 'signing' || entry.keyPurpose === 'encryption')) {
      throw new Error('This membership already has organization keys. Use the enrolled browser or its approved recovery workflow.');
    }
    const keyRecord = await generateOrganizationPrivateKeys();
    await saveFirstEncryptedIdentity(scope, await seal(JSON.stringify(keyRecord), scope));
  }
  const keys = await loadOrganizationIdentity(organizationId, memberId, unseal);
  for (const keyPurpose of ['signing', 'encryption'] as const) {
    const publicKey = keyPurpose === 'signing' ? keys.signingPublicKey : keys.encryptionPublicKey;
    const existing = directory.entries.find(entry => entry.keyPurpose === keyPurpose);
    if (existing) {
      if (existing.publicKey !== publicKey || existing.fingerprint !== await fingerprintOrganizationKey(publicKey)) {
        throw new Error('The enrolled organization key does not match this browser.');
      }
      continue;
    }
    const registration = { organizationId, memberId, keyPurpose, publicKey, previousFingerprint: '' };
    const signature = await signOrganizationKeyRegistration(registration, keys.signingPrivateKey);
    await axios.post(organizationEndpoint(organizationId, '/security/public-keys'), {
      ...registration, signature,
    }, { timeout: TIMEOUT_MS });
  }
  return keys;
}

export async function fetchOwnOrganizationVaultGrant(organizationId: string, vaultId: string) {
  const response = await axios.get<OrganizationGrantBinding & {
    grantCiphertext: string;
    issuerMemberId: string;
    issuerSigningPublicKey: string;
  }>(organizationEndpoint(organizationId, `/vaults/${encodeURIComponent(vaultId)}/grants/me`), { timeout: TIMEOUT_MS });
  const grant = response.data;
  if (grant?.organizationId !== organizationId || grant.vaultId !== vaultId || !grant.memberId
      || !grant.grantCiphertext || !grant.issuerSigningPublicKey || !grant.issuerMemberId) {
    throw new Error('The organization vault grant response is invalid.');
  }
  return grant;
}

export async function openOwnOrganizationVaultGrant(input: {
  organizationId: string;
  vaultId: string;
  memberId?: string;
  unseal: UnsealIdentity;
}) {
  const grant = await fetchOwnOrganizationVaultGrant(input.organizationId, input.vaultId);
  if (input.memberId && input.memberId !== grant.memberId) throw new Error('Organization membership has changed.');
  const keys = await loadOrganizationIdentity(input.organizationId, grant.memberId, input.unseal);
  const sharedVaultKey = await openOrganizationVaultGrant({
    grantCiphertext: grant.grantCiphertext,
    binding: grant,
    recipientKeys: keys,
    issuerMemberId: grant.issuerMemberId,
    issuerSigningPublicKey: grant.issuerSigningPublicKey,
  });
  return { sharedVaultKey, keys, vaultKeyVersion: grant.vaultKeyVersion };
}
