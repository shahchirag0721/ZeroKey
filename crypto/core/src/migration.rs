use crate::{
    base64,
    envelope::{RootWrapMetadata, WrapPurpose, WrappedKey},
    generated_policy_v1::{
        DUAL_SECRET_KDF_ALGORITHM, LEGACY_KDF_ALGORITHM, LEGACY_SALT_MAX_BYTES,
        LEGACY_SALT_MIN_BYTES, ROOT_WRAP_LEGACY,
    },
    operation::OperationTicket,
    policy::{ArgonWorkFactors, JS_SAFE_INTEGER},
    resource::ContractError,
};

/// Public and encrypted fields only. Readers retain the stored encoding.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct VaultProfileMetadata<'a> {
    pub algorithm: &'a str,
    pub salt: &'a str,
    pub work: ArgonWorkFactors,
    pub revision: u64,
    pub root_generation: Option<u64>,
    pub master: WrappedKey<'a>,
    pub recovery: WrappedKey<'a>,
    pub master_profile: Option<RootWrapMetadata<'a>>,
    pub recovery_profile: Option<RootWrapMetadata<'a>>,
}

impl VaultProfileMetadata<'_> {
    pub fn validate(self) -> Result<Self, ContractError> {
        if !matches!(
            self.algorithm,
            LEGACY_KDF_ALGORITHM | DUAL_SECRET_KDF_ALGORITHM
        ) {
            return Err(ContractError::UnsupportedFormat);
        }
        if !self.work.browser_supported()
            || !positive_revision(self.revision)
            || self
                .root_generation
                .is_some_and(|revision| !positive_revision(revision))
        {
            return Err(ContractError::InvalidProfile);
        }
        base64::canonical(
            self.salt,
            LEGACY_SALT_MIN_BYTES,
            LEGACY_SALT_MAX_BYTES,
            true,
        )?;
        self.master.validate(self.master_profile.is_none())?;
        self.recovery.validate(
            self.recovery_profile
                .is_none_or(|profile| profile.version == ROOT_WRAP_LEGACY),
        )?;
        match (self.master_profile, self.recovery_profile) {
            (None, None) => Ok(self),
            (Some(master), Some(recovery))
                if self.root_generation.is_some() && master.work == self.work =>
            {
                master.validate(WrapPurpose::Master, false)?;
                recovery.validate(WrapPurpose::Recovery, true)?;
                Ok(self)
            }
            _ => Err(ContractError::InvalidProfile),
        }
    }

    pub fn matches_readback(self, actual: Self, legacy_generation: bool) -> bool {
        let Ok(mut actual) = actual.validate() else {
            return false;
        };
        if legacy_generation && actual.root_generation.is_none() {
            actual.root_generation = Some(1);
        }
        self == actual
    }
}

pub fn positive_revision(revision: u64) -> bool {
    (1..=JS_SAFE_INTEGER).contains(&revision)
}

pub fn next_revision(revision: u64) -> Result<u64, ContractError> {
    if revision < JS_SAFE_INTEGER {
        Ok(revision + 1)
    } else {
        Err(ContractError::RevisionConflict)
    }
}

/// Readback is used after an uncertain delivery. A rejected mutation remains
/// rejected. A readback match still requires the existing local key checks.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Delivery {
    Committed,
    Uncertain,
    Rejected,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum MigrationDecision {
    ConfirmMetadata,
    ReadCommittedProfile,
}

pub fn reconcile_transition(
    prepared: OperationTicket<'_>,
    current: OperationTicket<'_>,
    cancelled: bool,
    delivery: Delivery,
    profile_matches: bool,
) -> Result<MigrationDecision, ContractError> {
    prepared.validate(current, cancelled)?;
    match delivery {
        Delivery::Committed if profile_matches => Ok(MigrationDecision::ConfirmMetadata),
        Delivery::Uncertain => Ok(MigrationDecision::ReadCommittedProfile),
        Delivery::Committed | Delivery::Rejected => Err(ContractError::RevisionConflict),
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum ReadbackPolicy {
    Exact,
    RecoveryWithLegacyGeneration,
}

/// The host authenticates the envelopes for this exact profile with its local
/// keys. Successful verification reports equality after authenticated opening.
/// Keys and plaintext stay in the platform provider.
pub trait RootReadbackProvider {
    type Error: From<ContractError>;

    fn verify_root(
        &mut self,
        profile: &VaultProfileMetadata<'_>,
    ) -> impl core::future::Future<Output = Result<bool, Self::Error>>;
}

/// Prepared Personal Vault transition. Callers use their authenticated
/// commit response or scope-checked readback after an uncertain delivery.
#[derive(Debug)]
pub struct PersonalProfileReadback<'a> {
    ticket: OperationTicket<'a>,
    expected: VaultProfileMetadata<'a>,
    policy: ReadbackPolicy,
}

impl<'a> PersonalProfileReadback<'a> {
    pub fn prepare(
        ticket: OperationTicket<'a>,
        expected: VaultProfileMetadata<'a>,
        policy: ReadbackPolicy,
    ) -> Result<Self, ContractError> {
        if !ticket.is_personal() {
            return Err(ContractError::ScopeMismatch);
        }
        Ok(Self {
            ticket,
            expected: expected.validate()?,
            policy,
        })
    }

    pub fn check_metadata<'profile>(
        self,
        current: OperationTicket<'_>,
        cancelled: bool,
        actual: VaultProfileMetadata<'profile>,
    ) -> Result<PendingRootVerification<'a, 'profile>, ContractError> {
        self.ticket.validate(current, cancelled)?;
        let allow_legacy = self.policy == ReadbackPolicy::RecoveryWithLegacyGeneration;
        if !self.expected.matches_readback(actual, allow_legacy) {
            return Err(ContractError::RevisionConflict);
        }
        Ok(PendingRootVerification {
            ticket: self.ticket,
            actual,
        })
    }

    /// Entries use the same ticket semantics as the browser binding. The
    /// host reads the active operation anew on each side of the provider await.
    pub async fn verify_with<'profile, 'current, P: RootReadbackProvider>(
        self,
        actual: VaultProfileMetadata<'profile>,
        mut current_scope: impl FnMut() -> (OperationTicket<'current>, bool),
        provider: &mut P,
    ) -> Result<VaultProfileMetadata<'profile>, P::Error> {
        let (current, cancelled) = current_scope();
        let pending = self.check_metadata(current, cancelled, actual)?;
        let verified = provider.verify_root(pending.profile()).await;
        let (current, cancelled) = current_scope();
        pending.ticket.validate(current, cancelled)?;
        Ok(pending.confirm_authenticated_root(verified?)?)
    }
}

/// Metadata agreed. The host must finish its authenticated root check and
/// read the current operation ticket again before publishing the result.
#[derive(Debug)]
pub struct PendingRootVerification<'ticket, 'profile> {
    ticket: OperationTicket<'ticket>,
    actual: VaultProfileMetadata<'profile>,
}

impl<'profile> PendingRootVerification<'_, 'profile> {
    pub fn profile(&self) -> &VaultProfileMetadata<'profile> {
        &self.actual
    }

    pub fn complete(
        self,
        current: OperationTicket<'_>,
        cancelled: bool,
        authenticated_root_matches: bool,
    ) -> Result<VaultProfileMetadata<'profile>, ContractError> {
        self.ticket.validate(current, cancelled)?;
        self.confirm_authenticated_root(authenticated_root_matches)
    }

    fn confirm_authenticated_root(
        self,
        authenticated_root_matches: bool,
    ) -> Result<VaultProfileMetadata<'profile>, ContractError> {
        if !authenticated_root_matches {
            return Err(ContractError::InvalidProfile);
        }
        Ok(self.actual)
    }
}
