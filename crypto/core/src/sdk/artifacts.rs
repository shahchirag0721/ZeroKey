use super::WorkflowError;
use crate::{
    backup::{BackupReadLimits, BackupV1Metadata},
    operation::OperationTicket,
    recovery_kit::{RecoveryKitFrameError, RecoveryKitV1Frame},
    resource::ContractError,
};
use core::future::Future;

/// Platform custody for authenticated offline artifacts. Returned values
/// belong to the host. It validates the decrypted schema and manages custody.
pub trait ArtifactProvider {
    type RestoredBackup;
    type RecoveryCredentials;
    type Error;

    /// Authenticate the existing V1 backup using its fixed work factors.
    /// The encoded fields preserve the historical forgiving Base64 rules.
    fn open_backup(
        &mut self,
        frame: BackupV1Metadata<'_>,
        ciphertext_bytes: usize,
    ) -> impl Future<Output = Result<Self::RestoredBackup, Self::Error>>;

    /// Authenticate the original header as AAD before decoding credentials.
    fn open_recovery_kit(
        &mut self,
        frame: RecoveryKitV1Frame<'_>,
    ) -> impl Future<Output = Result<Self::RecoveryCredentials, Self::Error>>;
}

/// A local reader can qualify Recovery Kit V1 independently of archives.
pub trait RecoveryKitProvider {
    type RecoveryCredentials;
    type Error;

    fn open_kit(
        &mut self,
        frame: RecoveryKitV1Frame<'_>,
    ) -> impl Future<Output = Result<Self::RecoveryCredentials, Self::Error>>;
}

impl<P: ArtifactProvider> RecoveryKitProvider for P {
    type RecoveryCredentials = P::RecoveryCredentials;
    type Error = P::Error;

    fn open_kit(
        &mut self,
        frame: RecoveryKitV1Frame<'_>,
    ) -> impl Future<Output = Result<Self::RecoveryCredentials, Self::Error>> {
        self.open_recovery_kit(frame)
    }
}

/// Borrow the two credentials that the existing V1 kit protects locally.
pub struct RecoveryKitWriteKeys<'a> {
    pub account_key: &'a str,
    pub recovery_key: &'a str,
}

pub trait RecoveryKitV1Writer {
    type SealedKit;
    type Error;

    /// Normalize the V1 credential pair and authenticate the generated header
    /// as AAD. Return a sealed container without publishing plaintext.
    fn seal_kit(
        &mut self,
        keys: RecoveryKitWriteKeys<'_>,
    ) -> impl Future<Output = Result<Self::SealedKit, Self::Error>>;
}

/// Create an encrypted kit inside the local Personal Vault operation scope.
pub async fn seal_recovery_kit_v1<'current, P: RecoveryKitV1Writer>(
    provider: &mut P,
    ticket: OperationTicket<'_>,
    current_scope: impl FnMut() -> (OperationTicket<'current>, bool),
    keys: RecoveryKitWriteKeys<'_>,
) -> Result<P::SealedKit, WorkflowError<P::Error>> {
    if !ticket.is_personal() {
        return Err(ContractError::ScopeMismatch.into());
    }
    ticket
        .run_guarded(current_scope, || async {
            provider
                .seal_kit(keys)
                .await
                .map_err(WorkflowError::Provider)
        })
        .await
}

pub trait BackupV1Provider {
    type RestoredBackup;
    type Error;

    /// Open the admitted archive and validate its authenticated payload using
    /// the application schema before returning it to the local caller.
    fn restore_backup(
        &mut self,
        frame: BackupV1Metadata<'_>,
        ciphertext_bytes: usize,
    ) -> impl Future<Output = Result<Self::RestoredBackup, Self::Error>>;
}

impl<P: ArtifactProvider> BackupV1Provider for P {
    type RestoredBackup = P::RestoredBackup;
    type Error = P::Error;

    fn restore_backup(
        &mut self,
        frame: BackupV1Metadata<'_>,
        ciphertext_bytes: usize,
    ) -> impl Future<Output = Result<Self::RestoredBackup, Self::Error>> {
        self.open_backup(frame, ciphertext_bytes)
    }
}

pub trait BackupV1Writer {
    type SealedBackup;
    type Error;

    fn seal_backup(
        &mut self,
        payload: &[u8],
    ) -> impl Future<Output = Result<Self::SealedBackup, Self::Error>>;
}

pub async fn seal_backup_v1<'current, P: BackupV1Writer>(
    provider: &mut P,
    ticket: OperationTicket<'_>,
    current_scope: impl FnMut() -> (OperationTicket<'current>, bool),
    payload: &[u8],
) -> Result<P::SealedBackup, WorkflowError<P::Error>> {
    if !ticket.is_personal() {
        return Err(ContractError::ScopeMismatch.into());
    }
    ticket
        .run_guarded(current_scope, || async {
            provider
                .seal_backup(payload)
                .await
                .map_err(WorkflowError::Provider)
        })
        .await
}

/// The host enforces the same file limit before reading and parsing. Supply
/// metadata borrowed from that immutable file and its original byte length.
pub async fn open_backup_v1<'current, P: BackupV1Provider>(
    provider: &mut P,
    ticket: OperationTicket<'_>,
    current_scope: impl FnMut() -> (OperationTicket<'current>, bool),
    file_bytes: usize,
    frame: BackupV1Metadata<'_>,
    limits: BackupReadLimits,
) -> Result<P::RestoredBackup, WorkflowError<P::Error>> {
    if !ticket.is_personal() {
        return Err(ContractError::ScopeMismatch.into());
    }
    ticket
        .run_guarded(current_scope, || async {
            limits.admit_file(file_bytes)?;
            let length = frame.validate_bounded(limits)?;
            provider
                .restore_backup(frame, length)
                .await
                .map_err(WorkflowError::Provider)
        })
        .await
}

/// A recovery tool can supply its own local Personal Vault operation scope.
/// The SDK performs no network or storage access.
pub async fn open_recovery_kit_v1<'current, P: RecoveryKitProvider>(
    provider: &mut P,
    ticket: OperationTicket<'_>,
    current_scope: impl FnMut() -> (OperationTicket<'current>, bool),
    container: &[u8],
) -> Result<P::RecoveryCredentials, WorkflowError<P::Error>> {
    if !ticket.is_personal() {
        return Err(ContractError::ScopeMismatch.into());
    }
    ticket
        .run_guarded(current_scope, || async {
            let frame = RecoveryKitV1Frame::parse(container).map_err(|error| match error {
                RecoveryKitFrameError::UnsupportedVersion
                | RecoveryKitFrameError::UnsupportedSuite => ContractError::UnsupportedFormat,
                _ => ContractError::InvalidEncoding,
            })?;
            provider
                .open_kit(frame)
                .await
                .map_err(WorkflowError::Provider)
        })
        .await
}
