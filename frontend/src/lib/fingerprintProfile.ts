import { buildFingerprintIdentity, generateFingerprintPhrase } from '@/lib/security/fingerprint';

type LoginLikePayload = {
  user?: {
    id?: string;
  } | null;
  kdfMaterial?: {
    kdfSalt?: string;
  } | null;
  fingerprintPhrase?: string | null;
};

export async function deriveFingerprintPhraseFromAuthPayload(payload: LoginLikePayload): Promise<string> {
  const userId = String(payload?.user?.id || '').trim();
  const kdfSalt = String(payload?.kdfMaterial?.kdfSalt || '').trim();

  if (userId && kdfSalt) {
    try {
      const identity = buildFingerprintIdentity(userId, kdfSalt);
      return await generateFingerprintPhrase(identity);
    } catch {
      // Fallback below.
    }
  }

  return String(payload?.fingerprintPhrase || '').trim();
}
