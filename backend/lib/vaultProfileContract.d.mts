export type Argon2Profile = { memoryKib: number; iterations: number; parallelism: number };
export type RootWrapPurpose = 'master' | 'recovery';
export type RootWrapProfile = Argon2Profile & {
  version: 0 | 1;
  algorithm: 'argon2id';
  purpose: RootWrapPurpose;
  salt: string;
  generation: number;
};
export type VaultKdfMaterial = {
  kdfAlgorithm: typeof LEGACY_KDF_ALGORITHM | typeof DUAL_SECRET_KDF_ALGORITHM;
  kdfSalt: string;
  argon2MemoryKib: number;
  argon2Iterations: number;
  argon2Parallelism: number;
  vaultKeyWrappedByMaster: string;
  masterWrapNonce: string;
  vaultKeyWrappedByRecovery: string;
  recoveryWrapNonce: string;
  keyVersion: number;
  rootGeneration?: number;
  masterWrapProfile?: RootWrapProfile;
  recoveryWrapProfile?: RootWrapProfile;
};

export const LEGACY_KDF_ALGORITHM: 'argon2id';
export const DUAL_SECRET_KDF_ALGORITHM: 'argon2id+account-key';
export const WRAP_SALT_BYTES: 16;
export const WRAP_NONCE_BYTES: 12;
export const WRAPPED_ROOT_BYTES: 48;
export const ROOT_FORMAT_LIMITS: Readonly<{ legacySaltMin: 8; legacySaltMax: 64; legacyNonceMax: 32 }>;
export const PERSONAL_ITEM_ENVELOPE_LEGACY: 1;
export const PERSONAL_ITEM_ENVELOPE_CURRENT: 2;
export type PersonalItemEnvelope = {
  wrappedItemKey: string;
  itemKeyWrapNonce: string;
  itemEncVersion: typeof PERSONAL_ITEM_ENVELOPE_LEGACY | typeof PERSONAL_ITEM_ENVELOPE_CURRENT;
};
export function isSupportedPersonalItemVersion(version: unknown): version is PersonalItemEnvelope['itemEncVersion'];
export function parsePersonalItemEnvelope(value: unknown, options?: { newWrap?: boolean }): PersonalItemEnvelope | null;
export function isSupportedArgonProfile(value: unknown): value is Argon2Profile;
export function sameArgonProfile(first: Argon2Profile, second: Argon2Profile): boolean;
export function historicalArgonProfile(material: VaultKdfMaterial): Argon2Profile;
export function isBoundedBase64(value: unknown, minBytes: number, maxBytes?: number, allowUnpadded?: boolean): value is string;
export function isFixedBase64(value: unknown, bytes: number): value is string;
export function parseRootWrapProfile(value: unknown, purpose: RootWrapPurpose, options?: { legacyRecovery?: boolean }): RootWrapProfile | null;
export function sameRootWrapProfile(first?: RootWrapProfile, second?: RootWrapProfile): boolean;
export function isValidVaultKdfMaterial(value: unknown): value is VaultKdfMaterial;
export function matchesVaultProfileReadback(expected: VaultKdfMaterial, actual: unknown, options?: { legacyGeneration?: boolean }): actual is VaultKdfMaterial;
