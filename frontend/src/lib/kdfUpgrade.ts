import axios from 'axios';
import { apiUrl } from '@/lib/apiBase';
import {
  createKdfProfileUpgradePayload,
  storeVaultKdfMaterial,
  type Argon2Profile,
  type VaultKdfMaterial,
} from '@/lib/vaultCrypto';

type KdfUpgradeHint = {
  required: boolean;
  targetArgonProfileVersion: number;
  targetWrapProfile: Argon2Profile;
};

type KdfUpgradeResponse = {
  upgraded?: boolean;
  kdfMaterial?: VaultKdfMaterial;
};

function parseUpgradeHint(raw: unknown): KdfUpgradeHint | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  const required = Boolean(value.required);
  const targetArgonProfileVersion = Number(value.targetArgonProfileVersion);
  const profileRaw = value.targetWrapProfile as Partial<Argon2Profile> | undefined;
  const memoryKib = Number(profileRaw?.memoryKib);
  const iterations = Number(profileRaw?.iterations);
  const parallelism = Number(profileRaw?.parallelism);

  if (!required) return null;
  if (!Number.isInteger(targetArgonProfileVersion) || targetArgonProfileVersion < 1) return null;
  if (!Number.isInteger(memoryKib) || memoryKib < 1024) return null;
  if (!Number.isInteger(iterations) || iterations < 1) return null;
  if (!Number.isInteger(parallelism) || parallelism < 1) return null;

  return {
    required: true,
    targetArgonProfileVersion,
    targetWrapProfile: {
      memoryKib,
      iterations,
      parallelism,
    },
  };
}

function parseKdfMaterial(raw: unknown): VaultKdfMaterial | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Partial<VaultKdfMaterial>;
  if (typeof value.kdfAlgorithm !== 'string' || !value.kdfAlgorithm) return null;
  if (typeof value.kdfSalt !== 'string' || !value.kdfSalt) return null;
  if (!Number.isInteger(value.argon2MemoryKib) || Number(value.argon2MemoryKib) < 1024) return null;
  if (!Number.isInteger(value.argon2Iterations) || Number(value.argon2Iterations) < 1) return null;
  if (!Number.isInteger(value.argon2Parallelism) || Number(value.argon2Parallelism) < 1) return null;
  if (typeof value.vaultKeyWrappedByMaster !== 'string' || !value.vaultKeyWrappedByMaster) return null;
  if (typeof value.masterWrapNonce !== 'string' || !value.masterWrapNonce) return null;
  if (typeof value.vaultKeyWrappedByRecovery !== 'string' || !value.vaultKeyWrappedByRecovery) return null;
  if (typeof value.recoveryWrapNonce !== 'string' || !value.recoveryWrapNonce) return null;
  if (!Number.isInteger(value.keyVersion) || Number(value.keyVersion) < 1) return null;

  return {
    kdfAlgorithm: value.kdfAlgorithm,
    kdfSalt: value.kdfSalt,
    argon2MemoryKib: Number(value.argon2MemoryKib),
    argon2Iterations: Number(value.argon2Iterations),
    argon2Parallelism: Number(value.argon2Parallelism),
    vaultKeyWrappedByMaster: value.vaultKeyWrappedByMaster,
    masterWrapNonce: value.masterWrapNonce,
    vaultKeyWrappedByRecovery: value.vaultKeyWrappedByRecovery,
    recoveryWrapNonce: value.recoveryWrapNonce,
    keyVersion: Number(value.keyVersion),
  };
}

export async function tryUpgradeKdfProfileAfterLogin(params: {
  loginPayload: unknown;
  masterPassword: string;
  currentAuthSecret: string;
  accountKey?: string;
}): Promise<boolean> {
  const payload = params.loginPayload as Record<string, unknown> | null;
  const hint = parseUpgradeHint(payload?.kdfUpgrade);
  if (!hint) return false;

  const material = parseKdfMaterial(payload?.kdfMaterial);
  if (!material) return false;

  const upgradeWrap = await createKdfProfileUpgradePayload(
    params.masterPassword,
    material,
    hint.targetWrapProfile,
    params.accountKey
  );

  const res = await axios.post<KdfUpgradeResponse>(
    apiUrl('/api/auth/kdf/profile/upgrade'),
    {
      currentPassword: params.currentAuthSecret,
      targetArgonProfileVersion: hint.targetArgonProfileVersion,
      newVaultKeyWrappedByMaster: upgradeWrap.newVaultKeyWrappedByMaster,
      newMasterWrapNonce: upgradeWrap.newMasterWrapNonce,
      argon2MemoryKib: upgradeWrap.argon2MemoryKib,
      argon2Iterations: upgradeWrap.argon2Iterations,
      argon2Parallelism: upgradeWrap.argon2Parallelism,
    },
    {
      timeout: 15000,
    }
  );

  const nextMaterial = parseKdfMaterial(res.data?.kdfMaterial);
  if (nextMaterial) {
    storeVaultKdfMaterial(nextMaterial);
  }

  return Boolean(res.data?.upgraded);
}

