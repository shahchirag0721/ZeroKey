import axios from 'axios';
import { apiUrl } from '@/lib/apiBase';
import { getAuthToken } from '@/lib/authToken';
import type { Argon2Profile } from '@/lib/vaultCrypto';

export type KdfProfileStatus = {
  kdfAlgorithm: string;
  kdfVersion: number;
  currentArgonProfileVersion: number;
  targetArgonProfileVersion: number;
  currentWrapProfile: Argon2Profile;
  targetWrapProfile: Argon2Profile;
  wrapVersion: number;
  keyVersion: number;
  argonCalibrationVersion: number;
  needsUpgrade: boolean;
  reason: 'argon_profile_version' | 'argon_wrap_profile' | 'legacy_wrap_format' | null;
  profileCreatedAt: string | null;
  profileUpdatedAt: string | null;
};

function toPositiveInt(value: unknown, fallback: number) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) return fallback;
  return parsed;
}

function parseProfile(value: unknown): Argon2Profile | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const memoryKib = Number(record.memoryKib);
  const iterations = Number(record.iterations);
  const parallelism = Number(record.parallelism);
  if (!Number.isInteger(memoryKib) || memoryKib < 1) return null;
  if (!Number.isInteger(iterations) || iterations < 1) return null;
  if (!Number.isInteger(parallelism) || parallelism < 1) return null;
  return {
    memoryKib,
    iterations,
    parallelism,
  };
}

function normalizeStatus(raw: unknown): KdfProfileStatus | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;
  const currentWrapProfile = parseProfile(record.currentWrapProfile);
  const targetWrapProfile = parseProfile(record.targetWrapProfile);
  if (!currentWrapProfile || !targetWrapProfile) return null;

  return {
    kdfAlgorithm: typeof record.kdfAlgorithm === 'string' && record.kdfAlgorithm
      ? record.kdfAlgorithm
      : 'argon2id',
    kdfVersion: toPositiveInt(record.kdfVersion, 1),
    currentArgonProfileVersion: toPositiveInt(record.currentArgonProfileVersion, 1),
    targetArgonProfileVersion: toPositiveInt(record.targetArgonProfileVersion, 1),
    currentWrapProfile,
    targetWrapProfile,
    wrapVersion: toPositiveInt(record.wrapVersion, 1),
    keyVersion: toPositiveInt(record.keyVersion, 1),
    argonCalibrationVersion: toPositiveInt(record.argonCalibrationVersion, 1),
    needsUpgrade: Boolean(record.needsUpgrade),
    reason: record.reason === 'argon_profile_version' || record.reason === 'argon_wrap_profile' || record.reason === 'legacy_wrap_format'
      ? record.reason
      : null,
    profileCreatedAt: typeof record.profileCreatedAt === 'string' ? record.profileCreatedAt : null,
    profileUpdatedAt: typeof record.profileUpdatedAt === 'string' ? record.profileUpdatedAt : null,
  };
}

export async function fetchKdfProfileStatus(): Promise<KdfProfileStatus | null> {
  const token = getAuthToken();
  if (!token) return null;
  const res = await axios.get(apiUrl('/api/auth/kdf/profile/status'));
  return normalizeStatus(res.data?.status || res.data);
}
