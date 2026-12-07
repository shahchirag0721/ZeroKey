//! Isolated native provider for the existing ZeroKey Personal Vault formats.
#![forbid(unsafe_code)]

use std::{
    future::{Future, ready},
    sync::Mutex,
};

use aes_gcm::{
    Aes256Gcm, AesGcm, Nonce, Tag,
    aead::{AeadInOut, KeyInit, array::ArraySize, consts},
    aes::Aes256,
};
use base64ct::{Base64, Encoding};
use hkdf::Hkdf;
use sha2::Sha256;
use subtle::ConstantTimeEq;
use zeroize::Zeroizing;
use zerokey_crypto_core::{
    ARGON2ID_VERSION, Argon2idProfile, Argon2idProvider, KdfError, KdfInput,
    generated_policy_v1::{
        GCM_TAG_BYTES, ITEM_ENVELOPE_CURRENT, WRAP_NONCE_BYTES, WRAPPED_KEY_BYTES,
    },
    sdk::v1::{
        AuthProofProvider, ContractError, PersonalField, PersonalFieldToSeal, PersonalItemEnvelope,
        PersonalVaultContentProvider, PersonalVaultProvider, PersonalVaultRootComparison,
        RootOpenRequest,
    },
};

#[path = "../../providers/argon2_verus.rs"]
mod argon2_verus;
mod backup;
mod bootstrap;
#[cfg(feature = "organization")]
pub mod organization;
mod recovery_kit;

pub use backup::{NativeBackupCipher, RestoredBackup, SealedBackup};
pub use bootstrap::{NativeVaultBootstrap, VaultBootstrapCredentials, bootstrap_personal_vault};
pub use recovery_kit::{NativeKitCredentials, NativeKitReader, NativeKitWriter};

const KEY_BYTES: usize = 32;
const MAX_FIELD_BYTES: usize = 1024 * 1024;
const MAX_AAD_BYTES: usize = 4096;
const MAX_ITEM_FIELDS: usize = 32;
const VAULT_ITEM_HKDF_SALT: &[u8] = b"zerokey:v2:hkdf-salt";
const VAULT_ITEM_HKDF_INFO: &[u8] = b"zerokey:v2:domain:vault-item";
static KDF_SLOT: Mutex<()> = Mutex::new(());

#[derive(Debug, PartialEq, Eq)]
pub enum NativeError {
    Contract(ContractError),
    Kdf(KdfError),
    KdfBusy,
    Authentication,
    Allocation,
    Randomness,
}

impl From<ContractError> for NativeError {
    fn from(error: ContractError) -> Self {
        Self::Contract(error)
    }
}

/// Local, transient software key custody. The root and item types are
/// distinct, redact all contents and cannot be cloned or serialized.
pub struct RootHandle(Key);
pub struct ItemHandle(Key);
type Key = Zeroizing<[u8; KEY_BYTES]>;

pub struct PasswordProof(Key);
impl PasswordProof {
    /// The normal authentication client may borrow the derived proof for its
    /// existing authenticated transport. This is a password-equivalent value.
    pub fn as_bytes(&self) -> &[u8; KEY_BYTES] {
        &self.0
    }
}

pub struct OpenedField(Zeroizing<Vec<u8>>);
impl OpenedField {
    pub fn as_bytes(&self) -> &[u8] {
        &self.0
    }
}

pub struct SealedField {
    pub nonce: [u8; WRAP_NONCE_BYTES],
    pub ciphertext_and_tag: Vec<u8>,
}

pub struct SealedItem {
    wrapped_key: [u8; WRAPPED_KEY_BYTES],
    wrap_nonce: [u8; WRAP_NONCE_BYTES],
    pub fields: Vec<SealedField>,
}

impl SealedItem {
    /// Encode the current JSON envelope fields in their existing padded Base64.
    pub fn encoded_envelope(&self) -> (u32, String, String) {
        (
            ITEM_ENVELOPE_CURRENT,
            Base64::encode_string(&self.wrapped_key),
            Base64::encode_string(&self.wrap_nonce),
        )
    }
}

/// Synchronous crypto under SDK operation guards. Native clients dispatch
/// this provider on a bounded background lane. A running Argon2 operation
/// completes locally before its result is retired and its memory released.
pub struct NativePersonalVault;

fn profile(
    work: zerokey_crypto_core::policy::ArgonWorkFactors,
) -> Result<Argon2idProfile, NativeError> {
    Argon2idProfile::for_browser_candidate(
        ARGON2ID_VERSION,
        work.memory_kib,
        work.iterations,
        work.parallelism,
        KEY_BYTES,
    )
    .map_err(NativeError::Kdf)
}

fn derive_key(profile: Argon2idProfile, input: KdfInput<'_>) -> Result<Key, NativeError> {
    let _slot = KDF_SLOT.try_lock().map_err(|error| match error {
        std::sync::TryLockError::WouldBlock => NativeError::KdfBusy,
        std::sync::TryLockError::Poisoned(_) => NativeError::Kdf(KdfError::ProviderFailure),
    })?;
    let mut key = Key::new([0; KEY_BYTES]);
    argon2_verus::VerusScalar::derive(profile, input, key.as_mut()).map_err(NativeError::Kdf)?;
    Ok(key)
}

fn item_wrapping_key(root: &RootHandle) -> Result<Key, NativeError> {
    let mut key = Key::new([0; KEY_BYTES]);
    Hkdf::<Sha256>::new(Some(VAULT_ITEM_HKDF_SALT), root.0.as_ref())
        .expand(VAULT_ITEM_HKDF_INFO, key.as_mut())
        .map_err(|_| NativeError::Kdf(KdfError::ProviderFailure))?;
    Ok(key)
}

impl AuthProofProvider for NativePersonalVault {
    type Proof = PasswordProof;
    type Error = NativeError;

    fn derive_password_proof(
        &mut self,
        profile: Argon2idProfile,
        input: KdfInput<'_>,
    ) -> impl Future<Output = Result<Self::Proof, Self::Error>> {
        ready(derive_key(profile, input).map(PasswordProof))
    }
}

impl PersonalVaultProvider for NativePersonalVault {
    type Root = RootHandle;
    type ItemKey = ItemHandle;
    type Error = NativeError;

    fn open_root(
        &mut self,
        request: RootOpenRequest<'_>,
    ) -> impl Future<Output = Result<Self::Root, Self::Error>> {
        ready((|| {
            let wrapping_key = derive_key(request.profile, request.input)?;
            open_wrapped_key(
                &wrapping_key,
                request.nonce,
                request.aad,
                request.ciphertext_and_tag,
            )
            .map(RootHandle)
        })())
    }

    fn open_item_key(
        &mut self,
        root: &Self::Root,
        envelope: PersonalItemEnvelope<'_>,
    ) -> impl Future<Output = Result<Self::ItemKey, Self::Error>> {
        ready((|| {
            let envelope = envelope.decode()?;
            let wrapping_key = item_wrapping_key(root)?;
            open_wrapped_key(
                &wrapping_key,
                envelope.nonce(),
                &[],
                envelope.ciphertext_and_tag(),
            )
            .map(ItemHandle)
        })())
    }
}

impl PersonalVaultRootComparison for NativePersonalVault {
    fn roots_match(&self, live: &Self::Root, candidate: &Self::Root) -> Result<bool, Self::Error> {
        Ok(bool::from(live.0.as_ref().ct_eq(candidate.0.as_ref())))
    }
}

impl PersonalVaultContentProvider for NativePersonalVault {
    type OpenedField = OpenedField;
    type SealedItem = SealedItem;

    fn open_field(
        &mut self,
        key: &Self::ItemKey,
        field: PersonalField<'_>,
    ) -> impl Future<Output = Result<Self::OpenedField, Self::Error>> {
        ready((|| {
            let (body, tag) = split_tag(field.ciphertext_and_tag)?;
            check_field_size(body.len(), field.expected_aad.len())?;
            let mut plaintext = Zeroizing::new(Vec::new());
            plaintext
                .try_reserve_exact(body.len())
                .map_err(|_| NativeError::Allocation)?;
            plaintext.extend_from_slice(body);
            open(&key.0, field.nonce, field.expected_aad, &mut plaintext, tag)?;
            Ok(OpenedField(plaintext))
        })())
    }

    fn seal_item(
        &mut self,
        root: &Self::Root,
        fields: &[PersonalFieldToSeal<'_>],
    ) -> impl Future<Output = Result<Self::SealedItem, Self::Error>> {
        ready(seal_item(root, fields))
    }
}

fn check_field_size(bytes: usize, aad: usize) -> Result<(), NativeError> {
    if bytes > MAX_FIELD_BYTES || aad > MAX_AAD_BYTES {
        return Err(ContractError::InputLimit.into());
    }
    Ok(())
}

fn seal_item(
    root: &RootHandle,
    fields: &[PersonalFieldToSeal<'_>],
) -> Result<SealedItem, NativeError> {
    if fields.is_empty() || fields.len() > MAX_ITEM_FIELDS {
        return Err(ContractError::InputLimit.into());
    }
    let mut total = 0usize;
    for field in fields {
        if field.aad.is_empty() {
            return Err(ContractError::InvalidProfile.into());
        }
        total = total.saturating_add(field.plaintext.len());
        check_field_size(total, field.aad.len())?;
    }
    let mut item_key = Key::new([0; KEY_BYTES]);
    getrandom::fill(item_key.as_mut()).map_err(|_| NativeError::Randomness)?;
    let wrapping_key = item_wrapping_key(root)?;
    let mut wrapped_key = Zeroizing::new([0; WRAPPED_KEY_BYTES]);
    wrapped_key[..KEY_BYTES].copy_from_slice(item_key.as_ref());
    let wrap_nonce = seal(&wrapping_key, &[], wrapped_key.as_mut())?;
    let mut encrypted_fields = Vec::new();
    encrypted_fields
        .try_reserve_exact(fields.len())
        .map_err(|_| NativeError::Allocation)?;
    for field in fields {
        let length = field.plaintext.len() + GCM_TAG_BYTES;
        let mut ciphertext = Zeroizing::new(Vec::new());
        ciphertext
            .try_reserve_exact(length)
            .map_err(|_| NativeError::Allocation)?;
        ciphertext.extend_from_slice(field.plaintext);
        ciphertext.resize(length, 0);
        let nonce = seal(&item_key, field.aad, &mut ciphertext)?;
        encrypted_fields.push(SealedField {
            nonce,
            ciphertext_and_tag: std::mem::take(&mut *ciphertext),
        });
    }
    Ok(SealedItem {
        wrapped_key: *wrapped_key,
        wrap_nonce,
        fields: encrypted_fields,
    })
}

fn seal(key: &Key, aad: &[u8], data: &mut [u8]) -> Result<[u8; WRAP_NONCE_BYTES], NativeError> {
    let mut nonce = [0; WRAP_NONCE_BYTES];
    getrandom::fill(&mut nonce).map_err(|_| NativeError::Randomness)?;
    seal_with_nonce(key, &nonce, aad, data)?;
    Ok(nonce)
}

pub(crate) fn seal_with_nonce(
    key: &Key,
    nonce: &[u8; WRAP_NONCE_BYTES],
    aad: &[u8],
    data: &mut [u8],
) -> Result<(), NativeError> {
    let body_len = data
        .len()
        .checked_sub(GCM_TAG_BYTES)
        .ok_or(ContractError::InvalidEncoding)?;
    let (body, tag) = data.split_at_mut(body_len);
    let cipher = Aes256Gcm::new((&**key).into());
    let actual = cipher
        .encrypt_inout_detached(nonce.into(), aad, body.into())
        .map_err(|_| NativeError::Authentication)?;
    tag.copy_from_slice(&actual);
    Ok(())
}

fn split_tag(data: &[u8]) -> Result<(&[u8], &[u8; GCM_TAG_BYTES]), NativeError> {
    let body_len = data
        .len()
        .checked_sub(GCM_TAG_BYTES)
        .ok_or(ContractError::InvalidEncoding)?;
    let (body, tag) = data.split_at(body_len);
    Ok((
        body,
        tag.try_into().map_err(|_| ContractError::InvalidEncoding)?,
    ))
}

fn open_wrapped_key(
    key: &Key,
    nonce: &[u8],
    aad: &[u8],
    data: &[u8; WRAPPED_KEY_BYTES],
) -> Result<Key, NativeError> {
    let (body, tag) = split_tag(data)?;
    let mut result = Key::new([0; KEY_BYTES]);
    result.copy_from_slice(body);
    open(key, nonce, aad, result.as_mut(), tag)?;
    Ok(result)
}

fn open(
    key: &Key,
    nonce: &[u8],
    aad: &[u8],
    data: &mut [u8],
    tag: &[u8; GCM_TAG_BYTES],
) -> Result<(), NativeError> {
    fn authenticate<N: ArraySize>(
        key: &Key,
        nonce: &[u8],
        aad: &[u8],
        data: &mut [u8],
        tag: &Tag,
    ) -> Result<(), NativeError> {
        let nonce = Nonce::<N>::try_from(nonce).map_err(|_| ContractError::InvalidEncoding)?;
        AesGcm::<Aes256, N>::new((&**key).into())
            .decrypt_inout_detached(&nonce, aad, data.into(), tag)
            .map_err(|_| NativeError::Authentication)
    }
    macro_rules! supported_nonce_lengths {
        ($($length:literal => $nonce_type:ident),+ $(,)?) => {
            match nonce.len() {
                $($length => authenticate::<consts::$nonce_type>(key, nonce, aad, data, tag.into()),)+
                _ => Err(ContractError::InvalidEncoding.into()),
            }
        };
    }
    // The existing legacy reader admits every nonce length from 12 to 32.
    // All new seals emit exactly the current 12-byte nonce.
    supported_nonce_lengths!(12 => U12, 13 => U13, 14 => U14, 15 => U15, 16 => U16, 17 => U17,
        18 => U18, 19 => U19, 20 => U20, 21 => U21, 22 => U22, 23 => U23, 24 => U24, 25 => U25,
        26 => U26, 27 => U27, 28 => U28, 29 => U29, 30 => U30, 31 => U31, 32 => U32)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scalar_argon2id_matches_rfc_9106_and_retires_rejected_output() {
        let profile = profile(zerokey_crypto_core::policy::ArgonWorkFactors {
            memory_kib: 32,
            iterations: 3,
            parallelism: 4,
        })
        .unwrap();
        let input = || KdfInput {
            password: &[1; 32],
            salt: &[2; 16],
            secret: &[3; 8],
            associated_data: &[4; 12],
        };
        let key = derive_key(profile, input()).unwrap();
        assert_eq!(
            &*key,
            &[
                0x0d, 0x64, 0x0d, 0xf5, 0x8d, 0x78, 0x76, 0x6c, 0x08, 0xc0, 0x37, 0xa3, 0x4a, 0x8b,
                0x53, 0xc9, 0xd0, 0x1e, 0xf0, 0x45, 0x2d, 0x75, 0xb6, 0x5e, 0xb5, 0x25, 0x20, 0xe9,
                0x6b, 0x01, 0xe6, 0x59,
            ]
        );
        let _slot = KDF_SLOT.lock().unwrap();
        assert!(matches!(
            derive_key(profile, input()),
            Err(NativeError::KdfBusy)
        ));
        let mut rejected = [0x55; 31];
        assert_eq!(
            argon2_verus::VerusScalar::derive(profile, input(), &mut rejected),
            Err(KdfError::InvalidProfile)
        );
        assert_eq!(rejected, [0; 31]);
    }

    #[test]
    fn aead_requires_the_entire_tag() {
        let key = Key::new([0; 32]);
        let nonce = [0; 12];
        let tag = [
            0x53, 0x0f, 0x8a, 0xfb, 0xc7, 0x45, 0x36, 0xb9, 0xa9, 0x63, 0xb4, 0xf1, 0xc4, 0xcb,
            0x73, 0x8b,
        ];
        assert_eq!(open(&key, &nonce, &[], &mut [], &tag), Ok(()));
        for index in 0..tag.len() {
            let mut changed = tag;
            changed[index] ^= 1;
            assert_eq!(
                open(&key, &nonce, &[], &mut [], &changed),
                Err(NativeError::Authentication)
            );
        }
    }
}
