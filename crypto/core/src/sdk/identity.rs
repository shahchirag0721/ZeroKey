use super::{
    WorkflowError,
    vault::{RootCredentials, SecretScratch, prepare_secret},
};
use crate::{
    ARGON2ID_VERSION, Argon2idProfile, KdfInput, MAX_PASSWORD_BYTES, MAX_SALT_BYTES,
    base64::decode_canonical, operation::OperationTicket, policy::ArgonWorkFactors,
    resource::ContractError,
};
use core::future::Future;

pub trait AuthProofProvider {
    /// A local proof value owned by the platform, with its own cleanup.
    type Proof;
    type Error;

    fn derive_password_proof(
        &mut self,
        profile: Argon2idProfile,
        input: KdfInput<'_>,
    ) -> impl Future<Output = Result<Self::Proof, Self::Error>>;
}

/// Prepare the current password proof for an already approved auth profile.
/// Server challenge, MFA, throttles and session issuance remain independent.
pub fn derive_password_proof<'current, 'input, P: AuthProofProvider>(
    provider: &mut P,
    ticket: OperationTicket<'_>,
    current_scope: impl FnMut() -> (OperationTicket<'current>, bool),
    work: ArgonWorkFactors,
    encoded_salt: &'input str,
    credentials: RootCredentials<'input>,
    credential_scratch: &'input mut [u8],
) -> impl Future<Output = Result<P::Proof, WorkflowError<P::Error>>> {
    let length = credential_scratch.len().min(MAX_PASSWORD_BYTES);
    let scratch = SecretScratch(&mut credential_scratch[..length]);
    async move {
        if !ticket.is_personal() {
            return Err(ContractError::ScopeMismatch.into());
        }
        let RootCredentials::Master { account_key, .. } = &credentials else {
            return Err(ContractError::ScopeMismatch.into());
        };
        let requires_account_key = account_key.is_some_and(|value| !value.is_empty());
        ticket
            .run_guarded(current_scope, || async {
                let profile = Argon2idProfile::for_browser_candidate(
                    ARGON2ID_VERSION,
                    work.memory_kib,
                    work.iterations,
                    work.parallelism,
                    32,
                )
                .map_err(|_| ContractError::InvalidProfile)?;
                if encoded_salt.len() > MAX_SALT_BYTES.div_ceil(3) * 4 {
                    return Err(ContractError::InputLimit.into());
                }
                let mut salt = [0; MAX_SALT_BYTES];
                let salt_len = decode_canonical(encoded_salt, true, &mut salt)?;
                if salt_len < 8 {
                    return Err(ContractError::InvalidEncoding.into());
                }
                let password = prepare_secret(credentials, true, requires_account_key, scratch.0)?;
                provider
                    .derive_password_proof(
                        profile,
                        KdfInput {
                            password,
                            salt: &salt[..salt_len],
                            secret: &[],
                            associated_data: &[],
                        },
                    )
                    .await
                    .map_err(WorkflowError::Provider)
            })
            .await
    }
}
