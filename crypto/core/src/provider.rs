use crate::policy::{ArgonWorkFactors, KIT_CONTEXT, MASTER_WRAP_CONTEXT, RECOVERY_WRAP_CONTEXT};

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum BrowserProviderState {
    VerifiedReady,
    Unavailable,
    FatalIntegrityFailure,
    DispatchedFailure,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum BrowserRoute {
    OpenPgp,
    NobleCompatibility,
    Stop,
}

#[derive(Clone, Copy, Debug)]
pub struct OpenPgpRequest<'a> {
    pub work: ArgonWorkFactors,
    pub password_bytes: usize,
    pub salt_bytes: usize,
    pub optional_secret_bytes: usize,
    pub output_bytes: usize,
    pub context: Option<&'a str>,
}

impl OpenPgpRequest<'_> {
    pub fn is_supported(self) -> bool {
        let eligible_profile = self.work == ArgonWorkFactors::VAULT_WRAP
            || (self.context == Some(MASTER_WRAP_CONTEXT)
                && self.work == ArgonWorkFactors::MASTER_UPGRADE)
            || (self.context.is_none()
                && [
                    ArgonWorkFactors::IDENTITY_PROOF,
                    ArgonWorkFactors::BACKUP_V1,
                ]
                .contains(&self.work));
        eligible_profile
            && matches!(
                self.context,
                None | Some(MASTER_WRAP_CONTEXT | RECOVERY_WRAP_CONTEXT | KIT_CONTEXT)
            )
            && (8..=crate::MAX_PASSWORD_BYTES).contains(&self.password_bytes)
            && (8..=crate::MAX_SALT_BYTES).contains(&self.salt_bytes)
            && self.optional_secret_bytes == 0
            && self.output_bytes == 32
    }

    /// Capability-only routing after the caller's purpose and input validation.
    /// Invalid work factors, integrity failure and dispatched failures stop.
    pub fn route(self, state: BrowserProviderState) -> BrowserRoute {
        if !self.work.browser_supported() {
            return BrowserRoute::Stop;
        }
        match state {
            BrowserProviderState::VerifiedReady if self.is_supported() => BrowserRoute::OpenPgp,
            BrowserProviderState::VerifiedReady | BrowserProviderState::Unavailable => {
                BrowserRoute::NobleCompatibility
            }
            BrowserProviderState::FatalIntegrityFailure
            | BrowserProviderState::DispatchedFailure => BrowserRoute::Stop,
        }
    }
}
