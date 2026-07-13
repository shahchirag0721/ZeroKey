const FOLDER_ENVELOPE_PREFIX = 'zkf2:';

export type VaultFolderEnvelope = {
  nonce: string;
  ciphertext: string;
};

export function encodeVaultFolderEnvelope(ciphertext: string, nonce: string): string {
  return `${FOLDER_ENVELOPE_PREFIX}${nonce}:${ciphertext}`;
}

export function decodeVaultFolderEnvelope(value: unknown): VaultFolderEnvelope | null {
  if (typeof value !== 'string') return null;
  const raw = value.trim();
  if (!raw.startsWith(FOLDER_ENVELOPE_PREFIX)) return null;
  const body = raw.slice(FOLDER_ENVELOPE_PREFIX.length);
  const separatorIndex = body.indexOf(':');
  if (separatorIndex <= 0) return null;
  const nonce = body.slice(0, separatorIndex).trim();
  const ciphertext = body.slice(separatorIndex + 1).trim();
  if (!nonce || !ciphertext) return null;
  return {
    nonce,
    ciphertext,
  };
}

export function isVaultFolderEnvelope(value: unknown): boolean {
  return Boolean(decodeVaultFolderEnvelope(value));
}

