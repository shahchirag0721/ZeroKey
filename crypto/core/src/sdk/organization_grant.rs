use super::WorkflowError;
use crate::{
    operation::OperationTicket,
    organization::{
        DecodedEnvelope, EnvelopeWireEncoding, GrantBinding, SignatureDomain, decode_envelope,
    },
    resource::ContractError,
};
use core::future::Future;

/// A local provider opens the same decoded grant used to verify the issuer's
/// signature, recipient fingerprint, metadata binding and AEAD. Its local
/// trust store supplies the issuer and recipient keys. It returns a handle
/// only after all checks pass. The SDK never infers membership from the wire.
pub trait OrganizationGrantProvider {
    type VaultKey;
    type Error;

    fn verify_and_open_grant(
        &mut self,
        envelope: DecodedEnvelope<'_>,
        expected: GrantBinding<'_>,
    ) -> impl Future<Output = Result<Self::VaultKey, Self::Error>>;
}

/// Coordinate an existing grant read. Resolve the account-to-member binding
/// and expected versions through the authenticated host before calling this
/// function. A grant from the wire cannot supply its own expected binding.
pub async fn open_organization_grant<'current, P: OrganizationGrantProvider>(
    provider: &mut P,
    ticket: OperationTicket<'_>,
    current_scope: impl FnMut() -> (OperationTicket<'current>, bool),
    account: &str,
    expected: GrantBinding<'_>,
    wire: &str,
    public_scratch: &mut [u8],
) -> Result<P::VaultKey, WorkflowError<P::Error>> {
    if !ticket.matches_organization(account, expected.tenant, expected.vault) {
        return Err(ContractError::ScopeMismatch.into());
    }
    ticket
        .run_guarded(current_scope, || async {
            expected.validate()?;
            let envelope = decode_envelope(
                SignatureDomain::Grant,
                EnvelopeWireEncoding::BrowserCanonical,
                wire,
                public_scratch,
            )?;
            provider
                .verify_and_open_grant(envelope, expected)
                .await
                .map_err(WorkflowError::Provider)
        })
        .await
}
