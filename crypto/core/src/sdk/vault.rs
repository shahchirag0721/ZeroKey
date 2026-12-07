use super::WorkflowError;
use crate::{
    Argon2idProfile, KdfInput,
    base64::decode_canonical,
    credentials::{
        ACCOUNT_CANONICAL_LEN, RECOVERY_DISPLAY_LEN, is_generated_recovery_key,
        normalize_account_key, normalize_recovery_key,
    },
    envelope::{PersonalItemEnvelope, RootWrapMetadata, WrapPurpose},
    generated_policy_v1::{
        ARGON2ID_VERSION, DUAL_SECRET_KDF_ALGORITHM, ITEM_ENVELOPE_CURRENT, LEGACY_KDF_ALGORITHM,
        LEGACY_SALT_MAX_BYTES, MASTER_WRAP_CONTEXT, RECOVERY_WRAP_CONTEXT, ROOT_WRAP_CURRENT,
        ROOT_WRAP_LEGACY, WRAP_NONCE_BYTES, WRAP_SALT_BYTES, WRAPPED_KEY_BYTES,
    },
    migration::{PersonalProfileReadback, VaultProfileMetadata},
    operation::OperationTicket,
    organization::{SignatureValue as Json, write_json_array},
    policy::ArgonWorkFactors,
    resource::ContractError,
};
use core::future::Future;

const ROOT_BYTES: usize = 32;
const ROOT_AAD_CAPACITY: usize = 512;
const LEGACY_MASTER_SEPARATOR: &str = "\u{241f}";

pub enum RootCredentials<'a> {
    Master {
        passphrase: &'a str,
        account_key: Option<&'a str>,
    },
    Recovery {
        key: &'a str,
    },
}

/// Trusted local providers derive the exact specified key and authenticate
/// the AES-256-GCM envelope before returning a 32-byte root as an opaque handle.
pub struct RootOpenRequest<'a> {
    pub profile: Argon2idProfile,
    pub input: KdfInput<'a>,
    pub ciphertext_and_tag: &'a [u8; WRAPPED_KEY_BYTES],
    pub nonce: &'a [u8],
    pub aad: &'a [u8],
}

pub struct RootSealRequest<'a> {
    pub profile: Argon2idProfile,
    pub input: KdfInput<'a>,
    pub aad: &'a [u8],
}

pub struct SealedRootWrap {
    pub ciphertext_and_tag: [u8; WRAPPED_KEY_BYTES],
    pub nonce: [u8; WRAP_NONCE_BYTES],
}

pub trait PersonalVaultRootWriter: PersonalVaultProvider {
    /// Create a fresh provider-private root with the platform's CSPRNG.
    fn generate_root(&mut self) -> Result<Self::Root, Self::Error>;

    /// Seal using a fresh nonce. Check authenticated readback against the
    /// provider's root before returning the encrypted envelope.
    fn seal_root(
        &mut self,
        root: &Self::Root,
        request: RootSealRequest<'_>,
    ) -> impl Future<Output = Result<SealedRootWrap, Self::Error>>;
}

/// The native host fills independent random salts before starting bootstrap.
/// The SDK owns the v1 metadata, wrapping contexts and credential encoding.
pub struct VaultBootstrap<'a> {
    pub auth_salt: &'a str,
    pub master_salt: &'a str,
    pub recovery_salt: &'a str,
    pub work: ArgonWorkFactors,
    pub passphrase: &'a str,
    pub account_key: &'a str,
    pub recovery_key: &'a str,
}

pub struct SealedVaultBootstrap {
    pub master: SealedRootWrap,
    pub recovery: SealedRootWrap,
}

pub struct RecoveryReadbackCredentials<'a> {
    pub passphrase: &'a str,
    pub account_key: Option<&'a str>,
    pub recovery_key: &'a str,
}

pub trait PersonalVaultProvider {
    type Root;
    type ItemKey;
    type Error;

    fn open_root(
        &mut self,
        request: RootOpenRequest<'_>,
    ) -> impl Future<Output = Result<Self::Root, Self::Error>>;

    /// Derive the existing item wrapping key from the local root handle and
    /// authenticate the admitted item envelope before returning a local key.
    fn open_item_key(
        &mut self,
        root: &Self::Root,
        envelope: PersonalItemEnvelope<'_>,
    ) -> impl Future<Output = Result<Self::ItemKey, Self::Error>>;
}

/// The host resolves field AAD from authorized item metadata. Store the
/// encrypted record separately from that expected binding.
pub struct PersonalField<'a> {
    pub ciphertext_and_tag: &'a [u8],
    pub nonce: &'a [u8],
    pub expected_aad: &'a [u8],
}

pub struct PersonalFieldToSeal<'a> {
    pub plaintext: &'a [u8],
    pub aad: &'a [u8],
}

pub trait PersonalVaultContentProvider: PersonalVaultProvider {
    type OpenedField;
    type SealedItem;

    fn open_field(
        &mut self,
        key: &Self::ItemKey,
        field: PersonalField<'_>,
    ) -> impl Future<Output = Result<Self::OpenedField, Self::Error>>;

    /// Generate a fresh item key and encrypt all supplied fields under it.
    /// Neither the root handle nor the item handle is returned.
    fn seal_item(
        &mut self,
        root: &Self::Root,
        fields: &[PersonalFieldToSeal<'_>],
    ) -> impl Future<Output = Result<Self::SealedItem, Self::Error>>;
}

pub trait PersonalVaultRootComparison: PersonalVaultProvider {
    /// Compare authenticated roots inside the same provider. Implementations
    /// with software key bytes use a constant-time comparison.
    fn roots_match(&self, live: &Self::Root, candidate: &Self::Root) -> Result<bool, Self::Error>;
}

pub(super) struct SecretScratch<'a>(pub(super) &'a mut [u8]);

impl Drop for SecretScratch<'_> {
    fn drop(&mut self) {
        self.0.fill(0);
        // Keep the clearing operation visible for stack buffers as well.
        core::hint::black_box(&mut *self.0);
    }
}

pub fn create_personal_vault<'current, P: PersonalVaultRootWriter>(
    provider: &mut P,
    ticket: OperationTicket<'_>,
    mut current_scope: impl FnMut() -> (OperationTicket<'current>, bool),
    request: VaultBootstrap<'_>,
    credential_scratch: &mut [u8],
) -> impl Future<Output = Result<SealedVaultBootstrap, WorkflowError<P::Error>>> {
    let length = credential_scratch.len().min(crate::MAX_PASSWORD_BYTES);
    let scratch = SecretScratch(&mut credential_scratch[..length]);
    async move {
        if !ticket.is_personal() {
            return Err(ContractError::ScopeMismatch.into());
        }
        let (current, cancelled) = current_scope();
        ticket.validate(current, cancelled)?;
        {
            let mut recovery_buffer = [0; RECOVERY_DISPLAY_LEN];
            let recovery_buffer = SecretScratch(&mut recovery_buffer);
            let recovery = normalize_recovery_key(
                request.recovery_key,
                recovery_buffer
                    .0
                    .try_into()
                    .map_err(|_| ContractError::InvalidEncoding)?,
                crate::MAX_PASSWORD_BYTES,
            )?;
            if request.passphrase.is_empty() || !is_generated_recovery_key(recovery) {
                return Err(ContractError::InvalidEncoding.into());
            }
        }
        crate::base64::canonical(request.auth_salt, WRAP_SALT_BYTES, WRAP_SALT_BYTES, false)?;
        let salts = [
            request.auth_salt,
            request.master_salt,
            request.recovery_salt,
        ];
        if salts[0] == salts[1] || salts[0] == salts[2] || salts[1] == salts[2] {
            return Err(ContractError::InvalidProfile.into());
        }
        let binding = RootBinding {
            algorithm: DUAL_SECRET_KDF_ALGORITHM,
            auth_salt: request.auth_salt,
            root_generation: 1,
        };
        let fresh = |purpose, salt| RootWrapMetadata {
            version: ROOT_WRAP_CURRENT,
            purpose,
            algorithm: LEGACY_KDF_ALGORITHM,
            salt,
            work: request.work,
            generation: 1,
        };
        let master_wrap =
            fresh(WrapPurpose::Master, request.master_salt).validate(WrapPurpose::Master, false)?;
        let recovery_wrap = fresh(WrapPurpose::Recovery, request.recovery_salt)
            .validate(WrapPurpose::Recovery, false)?;
        let root = provider.generate_root().map_err(WorkflowError::Provider)?;
        let master = ticket
            .run_guarded(&mut current_scope, || async {
                let wrap = PreparedWrap::new(binding, master_wrap)?;
                let request = wrap.request(
                    RootCredentials::Master {
                        passphrase: request.passphrase,
                        account_key: Some(request.account_key),
                    },
                    scratch.0,
                )?;
                provider
                    .seal_root(&root, request)
                    .await
                    .map_err(WorkflowError::Provider)
            })
            .await?;
        scratch.0.fill(0);
        let recovery = ticket
            .run_guarded(current_scope, || async {
                let wrap = PreparedWrap::new(binding, recovery_wrap)?;
                let request = wrap.request(
                    RootCredentials::Recovery {
                        key: request.recovery_key,
                    },
                    scratch.0,
                )?;
                provider
                    .seal_root(&root, request)
                    .await
                    .map_err(WorkflowError::Provider)
            })
            .await?;
        Ok(SealedVaultBootstrap { master, recovery })
    }
}

/// The root remains with the provider instance that authenticated it.
pub struct UnlockedPersonalVault<'scope, 'provider, P: PersonalVaultProvider> {
    ticket: OperationTicket<'scope>,
    root_generation: u64,
    provider: &'provider mut P,
    root: P::Root,
}

impl<P: PersonalVaultProvider> UnlockedPersonalVault<'_, '_, P> {
    pub const fn root_generation(&self) -> u64 {
        self.root_generation
    }

    pub async fn open_item_key<'current>(
        &mut self,
        ticket: OperationTicket<'_>,
        current_scope: impl FnMut() -> (OperationTicket<'current>, bool),
        expected_root_generation: u64,
        envelope: PersonalItemEnvelope<'_>,
    ) -> Result<P::ItemKey, WorkflowError<P::Error>> {
        self.check_operation(ticket, expected_root_generation)?;
        ticket
            .run_guarded(current_scope, || async {
                let envelope = envelope.validate(false)?;
                self.provider
                    .open_item_key(&self.root, envelope)
                    .await
                    .map_err(WorkflowError::Provider)
            })
            .await
    }

    fn check_operation(
        &self,
        ticket: OperationTicket<'_>,
        expected_root_generation: u64,
    ) -> Result<(), ContractError> {
        self.ticket.validate_vault_lifetime(ticket)?;
        if expected_root_generation != self.root_generation {
            return Err(ContractError::RevisionConflict);
        }
        Ok(())
    }
}

impl<P: PersonalVaultContentProvider> UnlockedPersonalVault<'_, '_, P> {
    pub async fn open_item_field<'current>(
        &mut self,
        ticket: OperationTicket<'_>,
        mut current_scope: impl FnMut() -> (OperationTicket<'current>, bool),
        expected_root_generation: u64,
        envelope: PersonalItemEnvelope<'_>,
        field: PersonalField<'_>,
    ) -> Result<P::OpenedField, WorkflowError<P::Error>> {
        let requires_aad = envelope.version == ITEM_ENVELOPE_CURRENT;
        if requires_aad == field.expected_aad.is_empty() {
            return Err(ContractError::InvalidProfile.into());
        }
        let key = self
            .open_item_key(
                ticket,
                &mut current_scope,
                expected_root_generation,
                envelope,
            )
            .await?;
        ticket
            .run_guarded(current_scope, || async {
                self.provider
                    .open_field(&key, field)
                    .await
                    .map_err(WorkflowError::Provider)
            })
            .await
    }

    pub async fn seal_item_fields<'current>(
        &mut self,
        ticket: OperationTicket<'_>,
        current_scope: impl FnMut() -> (OperationTicket<'current>, bool),
        expected_root_generation: u64,
        fields: &[PersonalFieldToSeal<'_>],
    ) -> Result<P::SealedItem, WorkflowError<P::Error>> {
        self.check_operation(ticket, expected_root_generation)?;
        ticket
            .run_guarded(current_scope, || async {
                if fields.is_empty() || fields.iter().any(|field| field.aad.is_empty()) {
                    return Err(ContractError::InvalidProfile.into());
                }
                self.provider
                    .seal_item(&self.root, fields)
                    .await
                    .map_err(WorkflowError::Provider)
            })
            .await
    }
}

impl<P: PersonalVaultRootComparison> UnlockedPersonalVault<'_, '_, P> {
    /// Verify the exact committed metadata and prove the selected envelope
    /// still opens the local root. The caller owns delivery reconciliation,
    /// any second-envelope policy, and the transaction itself.
    pub async fn verify_unchanged_root_readback<'current>(
        &mut self,
        ticket: OperationTicket<'_>,
        current_scope: impl FnMut() -> (OperationTicket<'current>, bool),
        readback: PersonalProfileReadback<'_>,
        actual: VaultProfileMetadata<'_>,
        credentials: RootCredentials<'_>,
        credential_scratch: &mut [u8],
    ) -> Result<(), WorkflowError<P::Error>> {
        self.verify_roots_readback(
            ticket,
            current_scope,
            readback,
            actual,
            [credentials],
            credential_scratch,
        )
        .await
    }

    /// A recovery reset must authenticate both the replacement master and
    /// the confirmed recovery envelope against the same provider-local root.
    pub async fn verify_recovery_readback<'current>(
        &mut self,
        ticket: OperationTicket<'_>,
        current_scope: impl FnMut() -> (OperationTicket<'current>, bool),
        readback: PersonalProfileReadback<'_>,
        actual: VaultProfileMetadata<'_>,
        credentials: RecoveryReadbackCredentials<'_>,
        credential_scratch: &mut [u8],
    ) -> Result<(), WorkflowError<P::Error>> {
        let credentials = [
            RootCredentials::Master {
                passphrase: credentials.passphrase,
                account_key: credentials.account_key,
            },
            RootCredentials::Recovery {
                key: credentials.recovery_key,
            },
        ];
        self.verify_roots_readback(
            ticket,
            current_scope,
            readback,
            actual,
            credentials,
            credential_scratch,
        )
        .await
    }

    async fn verify_roots_readback<'current, const N: usize>(
        &mut self,
        ticket: OperationTicket<'_>,
        mut current_scope: impl FnMut() -> (OperationTicket<'current>, bool),
        readback: PersonalProfileReadback<'_>,
        actual: VaultProfileMetadata<'_>,
        credentials: [RootCredentials<'_>; N],
        credential_scratch: &mut [u8],
    ) -> Result<(), WorkflowError<P::Error>> {
        let length = credential_scratch.len().min(crate::MAX_PASSWORD_BYTES);
        let scratch = SecretScratch(&mut credential_scratch[..length]);
        self.check_operation(ticket, actual.root_generation.unwrap_or(1))?;
        let (current, cancelled) = current_scope();
        ticket.validate(current, cancelled)?;
        let pending = readback.check_metadata(current, cancelled, actual)?;
        for credential in credentials {
            let candidate = unlock_personal_vault(
                self.provider,
                ticket,
                &mut current_scope,
                *pending.profile(),
                credential,
                scratch.0,
            )
            .await?;
            let matches = candidate
                .provider
                .roots_match(&self.root, &candidate.root)
                .map_err(WorkflowError::Provider);
            let (current, cancelled) = current_scope();
            ticket.validate(current, cancelled)?;
            if !matches? {
                return Err(ContractError::InvalidProfile.into());
            }
        }
        let (current, cancelled) = current_scope();
        pending.complete(current, cancelled, true)?;
        Ok(())
    }
}

/// Authenticate a Personal Vault root using the historical or current
/// envelope. The caller supplies local scratch for the prepared credential.
/// The SDK clears it on success, failure and dropping an interrupted future.
pub fn unlock_personal_vault<'scope, 'provider, 'current, P: PersonalVaultProvider>(
    provider: &'provider mut P,
    ticket: OperationTicket<'scope>,
    current_scope: impl FnMut() -> (OperationTicket<'current>, bool),
    profile: VaultProfileMetadata<'_>,
    credentials: RootCredentials<'_>,
    credential_scratch: &mut [u8],
) -> impl Future<Output = Result<UnlockedPersonalVault<'scope, 'provider, P>, WorkflowError<P::Error>>>
{
    let length = credential_scratch.len().min(crate::MAX_PASSWORD_BYTES);
    let scratch = SecretScratch(&mut credential_scratch[..length]);
    open_personal_root(
        provider,
        ticket,
        current_scope,
        profile,
        credentials,
        scratch,
    )
}

async fn open_personal_root<'scope, 'provider, 'current, P: PersonalVaultProvider>(
    provider: &'provider mut P,
    ticket: OperationTicket<'scope>,
    current_scope: impl FnMut() -> (OperationTicket<'current>, bool),
    profile: VaultProfileMetadata<'_>,
    credentials: RootCredentials<'_>,
    scratch: SecretScratch<'_>,
) -> Result<UnlockedPersonalVault<'scope, 'provider, P>, WorkflowError<P::Error>> {
    if !ticket.is_personal() {
        return Err(ContractError::ScopeMismatch.into());
    }
    let root = ticket
        .run_guarded(current_scope, || async {
            let profile = profile.validate()?;
            let purpose = match &credentials {
                RootCredentials::Master { .. } => WrapPurpose::Master,
                RootCredentials::Recovery { .. } => WrapPurpose::Recovery,
            };
            let (wrap_profile, envelope) = match purpose {
                WrapPurpose::Master => (profile.master_profile, profile.master),
                WrapPurpose::Recovery => (profile.recovery_profile, profile.recovery),
            };
            let wrap_profile = wrap_profile.unwrap_or(RootWrapMetadata {
                version: ROOT_WRAP_LEGACY,
                purpose,
                algorithm: LEGACY_KDF_ALGORITHM,
                salt: profile.salt,
                work: profile.work,
                generation: 0,
            });
            let binding = RootBinding {
                algorithm: profile.algorithm,
                auth_salt: profile.salt,
                root_generation: profile.root_generation.unwrap_or(1),
            };
            let wrap = PreparedWrap::new(binding, wrap_profile)?;
            let envelope = envelope.decode(wrap.legacy)?;
            let request = wrap.request(credentials, scratch.0)?;
            provider
                .open_root(RootOpenRequest {
                    profile: request.profile,
                    input: request.input,
                    ciphertext_and_tag: envelope.ciphertext_and_tag(),
                    nonce: envelope.nonce(),
                    aad: request.aad,
                })
                .await
                .map_err(WorkflowError::Provider)
        })
        .await?;
    Ok(UnlockedPersonalVault {
        ticket,
        root_generation: profile.root_generation.unwrap_or(1),
        provider,
        root,
    })
}

#[derive(Clone, Copy)]
struct RootBinding<'a> {
    algorithm: &'a str,
    auth_salt: &'a str,
    root_generation: u64,
}

struct PreparedWrap {
    profile: Argon2idProfile,
    salt: [u8; LEGACY_SALT_MAX_BYTES],
    salt_length: usize,
    aad: [u8; ROOT_AAD_CAPACITY],
    aad_length: usize,
    context: &'static str,
    legacy: bool,
    requires_account_key: bool,
}

impl PreparedWrap {
    fn new(binding: RootBinding<'_>, wrap: RootWrapMetadata<'_>) -> Result<Self, ContractError> {
        let legacy = wrap.version == ROOT_WRAP_LEGACY;
        let mut salt = [0; LEGACY_SALT_MAX_BYTES];
        let salt_length = decode_canonical(wrap.salt, legacy, &mut salt)?;
        let mut aad = [0; ROOT_AAD_CAPACITY];
        let aad_length = if legacy {
            0
        } else {
            root_wrap_aad(binding, wrap, &mut aad)?.len()
        };
        let context = match (legacy, wrap.purpose) {
            (true, _) => "",
            (false, WrapPurpose::Master) => MASTER_WRAP_CONTEXT,
            (false, WrapPurpose::Recovery) => RECOVERY_WRAP_CONTEXT,
        };
        let profile = Argon2idProfile::for_browser_candidate(
            ARGON2ID_VERSION,
            wrap.work.memory_kib,
            wrap.work.iterations,
            wrap.work.parallelism,
            ROOT_BYTES,
        )
        .map_err(|_| ContractError::InvalidProfile)?;
        Ok(Self {
            profile,
            salt,
            salt_length,
            aad,
            aad_length,
            context,
            legacy,
            requires_account_key: binding.algorithm == DUAL_SECRET_KDF_ALGORITHM,
        })
    }

    fn request<'a>(
        &'a self,
        credentials: RootCredentials<'_>,
        scratch: &'a mut [u8],
    ) -> Result<RootSealRequest<'a>, ContractError> {
        let password =
            prepare_secret(credentials, self.legacy, self.requires_account_key, scratch)?;
        Ok(RootSealRequest {
            profile: self.profile,
            input: KdfInput {
                password,
                salt: &self.salt[..self.salt_length],
                secret: &[],
                associated_data: self.context.as_bytes(),
            },
            aad: &self.aad[..self.aad_length],
        })
    }
}

fn root_wrap_aad<'a>(
    binding: RootBinding<'_>,
    wrap: RootWrapMetadata<'_>,
    output: &'a mut [u8],
) -> Result<&'a str, ContractError> {
    let purpose = match wrap.purpose {
        WrapPurpose::Master => "master",
        WrapPurpose::Recovery => "recovery",
    };
    // All revisions have already passed the JS-safe integer limit.
    write_json_array(
        &[
            Json::Text("zerokey:root-key-wrap"),
            Json::Integer(i64::from(ROOT_WRAP_CURRENT)),
            Json::Text(purpose),
            Json::Text(wrap.algorithm),
            Json::Integer(i64::from(ARGON2ID_VERSION)),
            Json::Integer(ROOT_BYTES as i64),
            Json::Text("aes-256-gcm"),
            Json::Text(wrap.salt),
            Json::Integer(i64::from(wrap.work.memory_kib)),
            Json::Integer(i64::from(wrap.work.iterations)),
            Json::Integer(i64::from(wrap.work.parallelism)),
            Json::Integer(wrap.generation as i64),
            Json::Integer(binding.root_generation as i64),
            Json::Text(binding.auth_salt),
            if wrap.purpose == WrapPurpose::Master {
                Json::Text(binding.algorithm)
            } else {
                Json::Null
            },
        ],
        output,
    )
}

pub(super) fn prepare_secret<'output>(
    credentials: RootCredentials<'_>,
    legacy: bool,
    requires_account_key: bool,
    output: &'output mut [u8],
) -> Result<&'output [u8], ContractError> {
    match credentials {
        RootCredentials::Master {
            passphrase,
            account_key,
        } => {
            if !legacy && !requires_account_key {
                return write_json_array(&[Json::Text(passphrase), Json::Null], output)
                    .map(str::as_bytes);
            }
            let mut key_bytes = [0; ACCOUNT_CANONICAL_LEN];
            let key = SecretScratch(&mut key_bytes);
            let normalized = normalize_account_key(
                account_key.unwrap_or_default(),
                key.0
                    .try_into()
                    .map_err(|_| ContractError::InvalidEncoding)?,
                crate::MAX_PASSWORD_BYTES,
            );
            let account = match normalized {
                Ok(value) => Some(value),
                Err(ContractError::InvalidEncoding) if legacy && !requires_account_key => None,
                Err(error) => return Err(error),
            };
            if legacy {
                let length = passphrase
                    .len()
                    .checked_add(
                        account.map_or(0, |value| LEGACY_MASTER_SEPARATOR.len() + value.len()),
                    )
                    .ok_or(ContractError::InputLimit)?;
                let bytes = output.get_mut(..length).ok_or(ContractError::OutputLimit)?;
                bytes[..passphrase.len()].copy_from_slice(passphrase.as_bytes());
                if let Some(value) = account {
                    let (separator, key) =
                        bytes[passphrase.len()..].split_at_mut(LEGACY_MASTER_SEPARATOR.len());
                    separator.copy_from_slice(LEGACY_MASTER_SEPARATOR.as_bytes());
                    key.copy_from_slice(value.as_bytes());
                }
                Ok(bytes)
            } else {
                write_json_array(
                    &[
                        Json::Text(passphrase),
                        Json::Text(account.ok_or(ContractError::InvalidEncoding)?),
                    ],
                    output,
                )
                .map(str::as_bytes)
            }
        }
        RootCredentials::Recovery { key } => {
            let mut recovery_bytes = [0; RECOVERY_DISPLAY_LEN];
            let local = SecretScratch(&mut recovery_bytes);
            let normalized = normalize_recovery_key(
                key,
                local
                    .0
                    .try_into()
                    .map_err(|_| ContractError::InvalidEncoding)?,
                crate::MAX_PASSWORD_BYTES,
            )?;
            let bytes = output
                .get_mut(..normalized.len())
                .ok_or(ContractError::OutputLimit)?;
            bytes.copy_from_slice(normalized.as_bytes());
            Ok(bytes)
        }
    }
}
