use std::future::{Future, ready};

use base64ct::{Base64, Encoding};
use subtle::ConstantTimeEq;
use zeroize::Zeroizing;
use zerokey_crypto_core::{
    generated_policy_v1::{
        DUAL_SECRET_KDF_ALGORITHM, LEGACY_KDF_ALGORITHM, ROOT_WRAP_CURRENT, WRAP_SALT_BYTES,
        WRAPPED_KEY_BYTES,
    },
    sdk::v1::{
        ArgonWorkFactors, OperationTicket, PersonalVaultRootWriter, RootSealRequest,
        RootWrapMetadata, SealedRootWrap, VaultBootstrap, VaultProfileMetadata, WorkflowError,
        WrapPurpose, WrappedKey, create_personal_vault,
    },
};

use super::{
    KEY_BYTES, Key, NativeError, NativePersonalVault, RootHandle, derive_key, open_wrapped_key,
    seal,
};

impl PersonalVaultRootWriter for NativePersonalVault {
    fn generate_root(&mut self) -> Result<Self::Root, Self::Error> {
        let mut key = Key::new([0; KEY_BYTES]);
        getrandom::fill(key.as_mut()).map_err(|_| NativeError::Randomness)?;
        Ok(RootHandle(key))
    }

    fn seal_root(
        &mut self,
        root: &Self::Root,
        request: RootSealRequest<'_>,
    ) -> impl Future<Output = Result<SealedRootWrap, Self::Error>> {
        ready((|| {
            let wrapping_key = derive_key(request.profile, request.input)?;
            let mut ciphertext = Zeroizing::new([0; WRAPPED_KEY_BYTES]);
            ciphertext[..KEY_BYTES].copy_from_slice(root.0.as_ref());
            let nonce = seal(&wrapping_key, request.aad, ciphertext.as_mut())?;
            let reopened = open_wrapped_key(&wrapping_key, &nonce, request.aad, &ciphertext)?;
            if !bool::from(root.0.as_ref().ct_eq(reopened.as_ref())) {
                return Err(NativeError::Authentication);
            }
            Ok(SealedRootWrap {
                ciphertext_and_tag: *ciphertext,
                nonce,
            })
        })())
    }
}

pub struct VaultBootstrapCredentials<'a> {
    pub passphrase: &'a str,
    pub account_key: &'a str,
    pub recovery_key: &'a str,
}

/// Owns the encrypted material and public metadata of a newly generated root.
pub struct NativeVaultBootstrap {
    auth_salt: String,
    master: OwnedRootWrap,
    recovery: OwnedRootWrap,
}

struct OwnedRootWrap {
    salt: String,
    ciphertext: String,
    nonce: String,
}

impl OwnedRootWrap {
    fn new(salt: String, envelope: SealedRootWrap) -> Self {
        Self {
            salt,
            ciphertext: Base64::encode_string(&envelope.ciphertext_and_tag),
            nonce: Base64::encode_string(&envelope.nonce),
        }
    }

    fn metadata(&self, purpose: WrapPurpose) -> RootWrapMetadata<'_> {
        RootWrapMetadata {
            version: ROOT_WRAP_CURRENT,
            purpose,
            algorithm: LEGACY_KDF_ALGORITHM,
            salt: &self.salt,
            work: ArgonWorkFactors::VAULT_WRAP,
            generation: 1,
        }
    }

    fn wrapped_key(&self) -> WrappedKey<'_> {
        WrappedKey {
            ciphertext: &self.ciphertext,
            nonce: &self.nonce,
        }
    }
}

impl NativeVaultBootstrap {
    pub fn metadata(&self) -> VaultProfileMetadata<'_> {
        VaultProfileMetadata {
            algorithm: DUAL_SECRET_KDF_ALGORITHM,
            salt: &self.auth_salt,
            work: ArgonWorkFactors::VAULT_WRAP,
            revision: 1,
            root_generation: Some(1),
            master: self.master.wrapped_key(),
            recovery: self.recovery.wrapped_key(),
            master_profile: Some(self.master.metadata(WrapPurpose::Master)),
            recovery_profile: Some(self.recovery.metadata(WrapPurpose::Recovery)),
        }
    }
}

pub async fn bootstrap_personal_vault<'current>(
    provider: &mut NativePersonalVault,
    ticket: OperationTicket<'_>,
    current_scope: impl FnMut() -> (OperationTicket<'current>, bool),
    credentials: VaultBootstrapCredentials<'_>,
) -> Result<NativeVaultBootstrap, WorkflowError<NativeError>> {
    let mut random_salts = [[0; WRAP_SALT_BYTES]; 3];
    for salt in &mut random_salts {
        getrandom::fill(salt).map_err(|_| WorkflowError::Provider(NativeError::Randomness))?;
    }
    let [auth_salt, master_salt, recovery_salt] =
        random_salts.map(|salt| Base64::encode_string(&salt));
    let request = VaultBootstrap {
        auth_salt: &auth_salt,
        master_salt: &master_salt,
        recovery_salt: &recovery_salt,
        work: ArgonWorkFactors::VAULT_WRAP,
        passphrase: credentials.passphrase,
        account_key: credentials.account_key,
        recovery_key: credentials.recovery_key,
    };
    let mut scratch = Zeroizing::new([0; zerokey_crypto_core::MAX_PASSWORD_BYTES]);
    let sealed =
        create_personal_vault(provider, ticket, current_scope, request, scratch.as_mut()).await?;
    Ok(NativeVaultBootstrap {
        auth_salt,
        master: OwnedRootWrap::new(master_salt, sealed.master),
        recovery: OwnedRootWrap::new(recovery_salt, sealed.recovery),
    })
}
