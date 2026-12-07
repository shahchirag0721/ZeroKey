//! Versioned, provider-neutral entry points for ZeroKey clients.
//!
//! The SDK owns admission, cryptographic framing and operation lifetimes.
//! Platform providers own cryptographic execution and local key handles.

mod artifacts;
mod identity;
mod organization_grant;
mod vault;

/// SDK API version. Stored formats and wire ABIs have separate version fields.
pub mod v1 {
    pub const VERSION: u32 = 1;

    pub use super::{
        WorkflowError,
        artifacts::{
            ArtifactProvider, BackupV1Provider, BackupV1Writer, RecoveryKitProvider,
            RecoveryKitV1Writer, RecoveryKitWriteKeys, open_backup_v1, open_recovery_kit_v1,
            seal_backup_v1, seal_recovery_kit_v1,
        },
        identity::{AuthProofProvider, derive_password_proof},
        organization_grant::{OrganizationGrantProvider, open_organization_grant},
        vault::{
            PersonalField, PersonalFieldToSeal, PersonalVaultContentProvider,
            PersonalVaultProvider, PersonalVaultRootComparison, PersonalVaultRootWriter,
            RecoveryReadbackCredentials, RootCredentials, RootOpenRequest, RootSealRequest,
            SealedRootWrap, SealedVaultBootstrap, UnlockedPersonalVault, VaultBootstrap,
            create_personal_vault, unlock_personal_vault,
        },
    };
    pub use crate::{
        Argon2idProfile, Argon2idProvider, KdfError, KdfInput, ProviderCapabilities,
        backup::{BackupReadLimits, BackupV1Metadata},
        credentials::{
            format_account_key, is_generated_recovery_key, normalize_account_key,
            normalize_recovery_key,
        },
        envelope::{
            DecodedWrappedKey, PersonalItemEnvelope, RootWrapMetadata, WrapPurpose, WrappedKey,
        },
        migration::{
            PersonalProfileReadback, ReadbackPolicy, RootReadbackProvider, VaultProfileMetadata,
        },
        operation::{OperationTicket, VaultScope},
        organization::{
            DecodedEnvelope, EnvelopeSigningBudget, EnvelopeWireEncoding, GrantBinding,
            GrantMetadata, SignatureDomain, decode_envelope, decode_historical_envelope,
            write_envelope_signing_text,
        },
        policy::{ArgonWorkFactors, KIT_CONTEXT, MASTER_WRAP_CONTEXT, RECOVERY_WRAP_CONTEXT},
        readback_wire::{
            READBACK_ABI_VERSION, READBACK_FRAME_CAPACITY, ReadbackPhase, check_readback_frame,
            encode_readback_frame,
        },
        recovery_kit::RecoveryKitV1Frame,
        resource::ContractError,
    };
}

/// Owned status for the native app binding. Numeric values belong to this
/// bridge only. The WASM adapter retains its independently frozen ABI.
pub mod mobile_readback {
    use crate::{
        readback_wire::{READBACK_ABI_VERSION, ReadbackPhase, check_readback_frame},
        resource::ContractError,
    };

    #[derive(Clone, Copy, Debug, Eq, PartialEq)]
    #[repr(u8)]
    pub enum Status {
        Accepted = 0,
        Unsupported = 1,
        Invalid = 2,
        Retired = 3,
        OverLimit = 4,
    }

    pub fn check(abi_version: u32, phase: u8, frame: &[u8]) -> Status {
        if abi_version != READBACK_ABI_VERSION {
            return Status::Unsupported;
        }
        let Ok(phase) = ReadbackPhase::from_wire(u32::from(phase)) else {
            return Status::Unsupported;
        };
        match check_readback_frame(frame, phase) {
            Ok(()) => Status::Accepted,
            Err(ContractError::UnsupportedFormat) => Status::Unsupported,
            Err(
                ContractError::Cancelled
                | ContractError::ScopeMismatch
                | ContractError::RevisionConflict,
            ) => Status::Retired,
            Err(
                ContractError::InputLimit | ContractError::OutputLimit | ContractError::QueueFull,
            ) => Status::OverLimit,
            Err(ContractError::InvalidEncoding | ContractError::InvalidProfile) => Status::Invalid,
        }
    }
}

use crate::resource::ContractError;
use core::fmt;

/// Preserve the failure class across workflows. Provider diagnostics are
/// available to the local host and are omitted from default debug output.
pub enum WorkflowError<E> {
    Contract(ContractError),
    Provider(E),
}

impl<E> From<ContractError> for WorkflowError<E> {
    fn from(value: ContractError) -> Self {
        Self::Contract(value)
    }
}

impl<E> fmt::Debug for WorkflowError<E> {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Contract(error) => formatter.debug_tuple("Contract").field(error).finish(),
            Self::Provider(_) => formatter.write_str("Provider(<redacted>)"),
        }
    }
}

impl<E> fmt::Display for WorkflowError<E> {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Contract(error) => write!(formatter, "ZeroKey contract rejected: {error:?}"),
            Self::Provider(_) => formatter.write_str("ZeroKey provider operation failed"),
        }
    }
}

impl<E> core::error::Error for WorkflowError<E> {}
