use crate::{migration::positive_revision, resource::ContractError};

/// Authenticated identifiers supplied by the host. Domain variants cannot
/// be substituted even when their account identifiers match.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum VaultScope<'a> {
    Personal {
        account: &'a str,
    },
    Organization {
        account: &'a str,
        tenant: &'a str,
        vault: &'a str,
    },
}

impl VaultScope<'_> {
    fn valid(self) -> bool {
        let present = |id: &str| !id.is_empty() && id.len() <= 128;
        match self {
            Self::Personal { account } => present(account),
            Self::Organization {
                account,
                tenant,
                vault,
            } => present(account) && present(tenant) && present(vault),
        }
    }
}

/// A caller retains the ticket only for one pending operation. The host owns
/// monotonic epochs and cancellation when the vault locks or the session ends.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct OperationTicket<'a> {
    scope: VaultScope<'a>,
    epoch: u64,
    operation: u64,
}

impl<'a> OperationTicket<'a> {
    pub fn capture(
        scope: VaultScope<'a>,
        epoch: u64,
        operation: u64,
    ) -> Result<Self, ContractError> {
        if !scope.valid() {
            return Err(ContractError::ScopeMismatch);
        }
        if !positive_revision(epoch) || !positive_revision(operation) {
            return Err(ContractError::RevisionConflict);
        }
        Ok(Self {
            scope,
            epoch,
            operation,
        })
    }

    pub(crate) const fn is_personal(self) -> bool {
        matches!(self.scope, VaultScope::Personal { .. })
    }

    pub(crate) const fn personal_parts(self) -> Option<(&'a str, u64, u64)> {
        match self.scope {
            VaultScope::Personal { account } => Some((account, self.epoch, self.operation)),
            VaultScope::Organization { .. } => None,
        }
    }

    pub(crate) fn matches_organization(self, account: &str, tenant: &str, vault: &str) -> bool {
        self.scope
            == (VaultScope::Organization {
                account,
                tenant,
                vault,
            })
    }

    /// A new operation can use an existing local handle only within the
    /// same authenticated vault lifetime.
    pub fn validate_vault_lifetime(
        self,
        current: OperationTicket<'_>,
    ) -> Result<(), ContractError> {
        if self.scope != current.scope {
            return Err(ContractError::ScopeMismatch);
        }
        if self.epoch != current.epoch {
            return Err(ContractError::RevisionConflict);
        }
        Ok(())
    }

    pub fn validate(
        self,
        current: OperationTicket<'_>,
        cancelled: bool,
    ) -> Result<(), ContractError> {
        if cancelled {
            return Err(ContractError::Cancelled);
        }
        self.validate_vault_lifetime(current)?;
        if self.operation != current.operation {
            return Err(ContractError::RevisionConflict);
        }
        Ok(())
    }

    /// Let a trusted platform provider authenticate input or operate on a
    /// local handle. A retired scope drops the result before it can be used.
    pub async fn run_guarded<'current, T, E, F>(
        self,
        mut current_scope: impl FnMut() -> (OperationTicket<'current>, bool),
        start: impl FnOnce() -> F,
    ) -> Result<T, E>
    where
        F: core::future::Future<Output = Result<T, E>>,
        E: From<ContractError>,
    {
        let (current, cancelled) = current_scope();
        self.validate(current, cancelled)?;
        let result = start().await;
        let (current, cancelled) = current_scope();
        self.validate(current, cancelled)?;
        result
    }
}
