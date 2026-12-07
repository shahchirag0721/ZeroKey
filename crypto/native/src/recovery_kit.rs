use std::future::{Future, ready};

use super::{Key, NativeError, derive_key, open, profile, seal_with_nonce, split_tag};
use zeroize::Zeroizing;
use zerokey_crypto_core::{
    KdfInput,
    generated_policy_v1::{
        ACCOUNT_CANONICAL_LEN, KIT_CONTEXT, RECOVERY_DISPLAY_LEN, WRAP_NONCE_BYTES, WRAP_SALT_BYTES,
    },
    recovery_kit::{
        RecoveryKitV1Frame, RecoveryKitV1Header, V1_CONTAINER_LEN, V1_CREDENTIAL_PAYLOAD_LEN,
        V1_HEADER_LEN, V1_WORK, admit_v1_passphrase,
    },
    sdk::v1::{
        ContractError, RecoveryKitProvider, RecoveryKitV1Writer, RecoveryKitWriteKeys,
        is_generated_recovery_key, normalize_account_key, normalize_recovery_key,
    },
};

/// An offline reader that borrows the local protection passphrase. No key or
/// passphrase is sent to any service or serialized by the SDK.
pub struct NativeKitReader<'a> {
    protection_passphrase: &'a str,
}

impl<'a> NativeKitReader<'a> {
    pub fn new(protection_passphrase: &'a str) -> Result<Self, NativeError> {
        admit_v1_passphrase(protection_passphrase)?;
        Ok(Self {
            protection_passphrase,
        })
    }
}

pub struct NativeKitCredentials(Zeroizing<[u8; V1_CREDENTIAL_PAYLOAD_LEN]>);

impl NativeKitCredentials {
    /// Borrow validated keys only within the native client process.
    pub fn account_key(&self) -> &str {
        std::str::from_utf8(&self.0[..ACCOUNT_CANONICAL_LEN]).expect("validated account key")
    }

    pub fn recovery_key(&self) -> &str {
        std::str::from_utf8(&self.0[ACCOUNT_CANONICAL_LEN..]).expect("validated recovery key")
    }
}

impl RecoveryKitProvider for NativeKitReader<'_> {
    type RecoveryCredentials = NativeKitCredentials;
    type Error = NativeError;

    fn open_kit(
        &mut self,
        frame: RecoveryKitV1Frame<'_>,
    ) -> impl Future<Output = Result<Self::RecoveryCredentials, Self::Error>> {
        ready((|| {
            let header = frame.header();
            let key = derive_kit_key(self.protection_passphrase, header.salt())?;
            let (ciphertext, tag) = split_tag(frame.ciphertext_and_tag())?;
            let mut credentials = Zeroizing::new([0; V1_CREDENTIAL_PAYLOAD_LEN]);
            credentials.copy_from_slice(ciphertext);
            open(
                &key,
                header.nonce(),
                header.header_bytes(),
                credentials.as_mut(),
                tag,
            )?;
            let native = NativeKitCredentials(credentials);
            let account = std::str::from_utf8(&native.0[..ACCOUNT_CANONICAL_LEN])
                .map_err(|_| ContractError::InvalidEncoding)?;
            let recovery = std::str::from_utf8(&native.0[ACCOUNT_CANONICAL_LEN..])
                .map_err(|_| ContractError::InvalidEncoding)?;
            let mut account_buffer = Zeroizing::new([0; ACCOUNT_CANONICAL_LEN]);
            if normalize_account_key(account, &mut account_buffer, ACCOUNT_CANONICAL_LEN)?
                != account
                || !is_generated_recovery_key(recovery)
            {
                return Err(ContractError::InvalidEncoding.into());
            }
            Ok(native)
        })())
    }
}

/// Borrows a local protection passphrase for creating the existing encrypted V1 container.
/// The application owns passphrase confirmation and independence from vault credentials.
pub struct NativeKitWriter<'a> {
    protection_passphrase: &'a str,
}

impl<'a> NativeKitWriter<'a> {
    pub fn new(protection_passphrase: &'a str) -> Result<Self, NativeError> {
        admit_v1_passphrase(protection_passphrase)?;
        Ok(Self {
            protection_passphrase,
        })
    }
}

impl RecoveryKitV1Writer for NativeKitWriter<'_> {
    type SealedKit = [u8; V1_CONTAINER_LEN];
    type Error = NativeError;

    fn seal_kit(
        &mut self,
        keys: RecoveryKitWriteKeys<'_>,
    ) -> impl Future<Output = Result<Self::SealedKit, Self::Error>> {
        ready((|| {
            let mut account_buffer = Zeroizing::new([0; ACCOUNT_CANONICAL_LEN]);
            let mut recovery_buffer = Zeroizing::new([0; RECOVERY_DISPLAY_LEN]);
            let account = normalize_account_key(
                keys.account_key,
                &mut account_buffer,
                zerokey_crypto_core::MAX_PASSWORD_BYTES,
            )?;
            let recovery = normalize_recovery_key(
                keys.recovery_key,
                &mut recovery_buffer,
                zerokey_crypto_core::MAX_PASSWORD_BYTES,
            )?;
            if !is_generated_recovery_key(recovery) {
                return Err(ContractError::InvalidEncoding.into());
            }

            let mut salt = [0; WRAP_SALT_BYTES];
            let mut nonce = [0; WRAP_NONCE_BYTES];
            getrandom::fill(&mut salt).map_err(|_| NativeError::Randomness)?;
            getrandom::fill(&mut nonce).map_err(|_| NativeError::Randomness)?;
            let key = derive_kit_key(self.protection_passphrase, &salt)?;

            let mut sealed = Zeroizing::new([0; V1_CONTAINER_LEN]);
            let (header, body) = sealed.split_at_mut(V1_HEADER_LEN);
            header.copy_from_slice(&RecoveryKitV1Header::encode(&salt, &nonce));
            body[..ACCOUNT_CANONICAL_LEN].copy_from_slice(account.as_bytes());
            body[ACCOUNT_CANONICAL_LEN..V1_CREDENTIAL_PAYLOAD_LEN]
                .copy_from_slice(recovery.as_bytes());
            seal_with_nonce(&key, &nonce, header, body)?;
            Ok(*sealed)
        })())
    }
}

fn derive_kit_key(passphrase: &str, salt: &[u8]) -> Result<Key, NativeError> {
    derive_key(
        profile(V1_WORK)?,
        KdfInput {
            password: passphrase.as_bytes(),
            salt,
            secret: &[],
            associated_data: KIT_CONTEXT.as_bytes(),
        },
    )
}
