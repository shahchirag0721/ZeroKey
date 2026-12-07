use std::future::{Future, ready};

use base64ct::{Base64, Encoding};
use zeroize::Zeroizing;
use zerokey_crypto_core::{
    KdfInput,
    generated_policy_v1::{
        BACKUP_V1_ALGORITHM, BACKUP_V1_FORMAT, BACKUP_V1_VERSION, GCM_TAG_BYTES,
        LEGACY_KDF_ALGORITHM, WRAP_SALT_BYTES,
    },
    sdk::v1::{
        ArgonWorkFactors, BackupReadLimits, BackupV1Metadata, BackupV1Provider, BackupV1Writer,
        ContractError,
    },
};

use super::{NativeError, derive_key, open, profile, seal};

pub struct RestoredBackup(Zeroizing<Vec<u8>>);

impl RestoredBackup {
    pub fn as_bytes(&self) -> &[u8] {
        &self.0
    }
}

pub struct SealedBackup {
    salt: String,
    nonce: String,
    ciphertext: String,
}

impl SealedBackup {
    pub fn metadata(&self) -> BackupV1Metadata<'_> {
        BackupV1Metadata {
            format: BACKUP_V1_FORMAT,
            version: BACKUP_V1_VERSION,
            algorithm: BACKUP_V1_ALGORITHM,
            kdf: LEGACY_KDF_ALGORITHM,
            work: ArgonWorkFactors::BACKUP_V1,
            salt: &self.salt,
            nonce: &self.nonce,
            ciphertext: &self.ciphertext,
        }
    }
}

/// The native host supplies its bounded archive transport and schema
/// validator. It should validate locally without retaining plaintext copies.
pub struct NativeBackupCipher<'a, V> {
    passphrase: &'a str,
    limits: BackupReadLimits,
    validate: V,
}

impl<'a, V: FnMut(&[u8]) -> bool> NativeBackupCipher<'a, V> {
    pub fn new(passphrase: &'a str, limits: BackupReadLimits, validate: V) -> Self {
        Self {
            passphrase,
            limits,
            validate,
        }
    }

    fn key(&self, salt: &[u8]) -> Result<super::Key, NativeError> {
        derive_key(
            profile(ArgonWorkFactors::BACKUP_V1)?,
            KdfInput {
                password: self.passphrase.as_bytes(),
                salt,
                secret: &[],
                associated_data: &[],
            },
        )
    }
}

impl<V: FnMut(&[u8]) -> bool> BackupV1Provider for NativeBackupCipher<'_, V> {
    type RestoredBackup = RestoredBackup;
    type Error = NativeError;

    fn restore_backup(
        &mut self,
        frame: BackupV1Metadata<'_>,
        ciphertext_bytes: usize,
    ) -> impl Future<Output = Result<Self::RestoredBackup, Self::Error>> {
        ready((|| {
            let admitted = frame.validate_bounded(self.limits)?;
            if ciphertext_bytes != admitted {
                return Err(ContractError::InvalidEncoding.into());
            }
            let mut payload = Zeroizing::new(Vec::new());
            payload
                .try_reserve_exact(admitted)
                .map_err(|_| NativeError::Allocation)?;
            payload.resize(admitted, 0);
            let header = frame.decode_into(self.limits, &mut payload)?;
            let key = self.key(&header.salt)?;
            let body_len = admitted - GCM_TAG_BYTES;
            let (body, tag) = payload.split_at_mut(body_len);
            open(
                &key,
                &header.nonce,
                &[],
                body,
                (&*tag)
                    .try_into()
                    .map_err(|_| ContractError::InvalidEncoding)?,
            )?;
            payload.truncate(body_len);
            if !(self.validate)(&payload) {
                return Err(ContractError::InvalidProfile.into());
            }
            Ok(RestoredBackup(payload))
        })())
    }
}

impl<V: FnMut(&[u8]) -> bool> BackupV1Writer for NativeBackupCipher<'_, V> {
    type SealedBackup = SealedBackup;
    type Error = NativeError;

    fn seal_backup(
        &mut self,
        payload: &[u8],
    ) -> impl Future<Output = Result<Self::SealedBackup, Self::Error>> {
        ready((|| {
            let ciphertext_len = payload
                .len()
                .checked_add(GCM_TAG_BYTES)
                .ok_or(ContractError::InputLimit)?;
            let encoded_length = ciphertext_len
                .div_ceil(3)
                .checked_mul(4)
                .ok_or(ContractError::InputLimit)?;
            if ciphertext_len > self.limits.ciphertext_bytes
                || encoded_length > self.limits.encoded_field_bytes
            {
                return Err(ContractError::InputLimit.into());
            }
            if payload.is_empty() || !(self.validate)(payload) {
                return Err(ContractError::InvalidProfile.into());
            }
            let mut salt = [0; WRAP_SALT_BYTES];
            getrandom::fill(&mut salt).map_err(|_| NativeError::Randomness)?;
            let key = self.key(&salt)?;
            let mut ciphertext = Zeroizing::new(Vec::new());
            ciphertext
                .try_reserve_exact(ciphertext_len)
                .map_err(|_| NativeError::Allocation)?;
            ciphertext.extend_from_slice(payload);
            ciphertext.resize(ciphertext_len, 0);
            let nonce = seal(&key, &[], &mut ciphertext)?;
            Ok(SealedBackup {
                salt: Base64::encode_string(&salt),
                nonce: Base64::encode_string(&nonce),
                ciphertext: Base64::encode_string(&ciphertext),
            })
        })())
    }
}
